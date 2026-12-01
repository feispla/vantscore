/**
 * VantsOrchestrator — motor de orquestación híbrida.
 *
 * Flujo: planning → running (agentes en secuencia, tolerante a fallos por agente)
 * → aggregating → validating → pending_approval | completed | failed.
 *
 * Garantías del MVP:
 * - Idempotencia en sesión: la misma orden (org + usuario + prompt) devuelve la
 *   misma misión sin re-ejecutar (o se une a la ejecución en curso).
 * - Un agente que falla no pierde la misión; queda en failedAgents.
 * - Las acciones sensibles se convierten en solicitudes HITL pendientes; jamás
 *   se ejecutan antes de una decisión humana válida.
 * - Toda ejecución deja registros: agent_runs, ai_usage, agent_tool_logs.
 */
import {
  buildIdempotencyKey,
  type AgentContext,
  type AgentId,
  type AgentResult,
  type MissionResult,
  type MissionStatus,
} from './contracts';
import { assertMissionTransition } from './state-machine';
import { permissionsForRole } from './permissions';
import { TaskPlanner, type PlannerRequest } from './planner';
import { aggregateMission } from './aggregator';
import { AgentRegistry, createDefaultRegistry } from './agent-registry';
import { sharedToolExecutor } from './tool-executor';
import type { ModelGateway } from './model-gateway';
import {
  type AgentRunLog,
  type ApprovalRequestRecord,
  type MissionRepository,
  type ToolAuditLog,
  type UsageLog,
} from './repository';
import { buildFirestoreSafeId } from '../utils/vantsCoreEngine';

export interface MissionRequest {
  organizationId: string;
  userId: string;
  userRole: string;
  prompt: string;
  targetPlatform?: string;
  contextData?: Record<string, unknown>;
}

export interface MissionLogs {
  runs: (AgentRunLog & { id: string })[];
  usage: (UsageLog & { id: string })[];
  tools: (ToolAuditLog & { id: string })[];
}

export interface MissionOutcome {
  taskId: string;
  mission: MissionResult;
  logs: MissionLogs;
  approvalRequests: ApprovalRequestRecord[];
}

export class VantsOrchestrator {
  private readonly planner: TaskPlanner;
  private readonly registry: AgentRegistry;
  private readonly repo: MissionRepository;
  private readonly completedByKey = new Map<string, MissionOutcome>();
  private readonly inFlight = new Map<string, Promise<MissionOutcome>>();

  constructor(repo: MissionRepository, model: ModelGateway, registry?: AgentRegistry) {
    this.repo = repo;
    this.planner = new TaskPlanner(model);
    this.registry = registry ?? createDefaultRegistry(model, sharedToolExecutor);
  }

  getAvailableAgents(): AgentId[] {
    return this.registry.getAvailable();
  }

  async executeMission(request: MissionRequest): Promise<MissionOutcome> {
    const key = buildIdempotencyKey(request.organizationId, request.userId, request.prompt);

    const existing = this.completedByKey.get(key);
    if (existing) {
      return existing;
    }
    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const promise = this.runMission(request)
      .then((outcome) => {
        this.completedByKey.set(key, outcome);
        return outcome;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  private async runMission(request: MissionRequest): Promise<MissionOutcome> {
    const taskId = buildFirestoreSafeId('task');
    const start = Date.now();
    const logs: MissionLogs = { runs: [], usage: [], tools: [] };
    const approvalRequests: ApprovalRequestRecord[] = [];

    let status: MissionStatus = 'created';

    // ── Planning ──────────────────────────────────────────────────────────
    status = 'planning';
    const plannerRequest: PlannerRequest = {
      prompt: request.prompt,
      organizationId: request.organizationId,
      userRole: request.userRole,
      targetPlatform: request.targetPlatform,
    };
    const { plan } = await this.planner.createPlan(plannerRequest);

    // ── Running (secuencial; un fallo por agente no aborta la misión) ─────
    status = 'running';
    const permissions = permissionsForRole(request.userRole);
    const results: AgentResult[] = [];
    const completedAgents: AgentId[] = [];
    const failedAgents: string[] = [];

    for (const step of plan.steps) {
      const context: AgentContext = {
        organizationId: request.organizationId,
        userId: request.userId,
        taskId,
        game:
          typeof request.contextData?.gameTitle === 'string'
            ? request.contextData.gameTitle
            : undefined,
        language: 'es',
        permissions,
        input: { ...(request.contextData ?? {}), prompt: request.prompt },
      };

      try {
        const agent = this.registry.get(step.agentId);
        const result = await agent.execute(context, step.input);
        results.push(result);
        if (result.status === 'completed') {
          completedAgents.push(result.agentId);
        }

        const runLog: Omit<AgentRunLog, 'id'> = {
          taskId,
          agentId: result.agentId,
          status: result.status,
          summary: result.summary.slice(0, 4000),
          elapsedMs: result.elapsedMs,
          modelUsed: result.modelUsed,
          confidence: result.confidence,
        };
        const runWrite = await this.repo.logAgentRun(runLog);
        if (runWrite.ok && runWrite.id) logs.runs.push({ ...runLog, id: runWrite.id });

        const usageLog: Omit<UsageLog, 'id'> = {
          taskId,
          agentId: result.agentId,
          model: result.modelUsed,
          elapsedMs: result.elapsedMs,
          inputTokens: result.inputTokens ?? null,
          outputTokens: result.outputTokens ?? null,
          fellBackToDeterministic: Boolean(result.fellBackToDeterministic),
        };
        const usageWrite = await this.repo.logUsage(usageLog);
        if (usageWrite.ok && usageWrite.id) logs.usage.push({ ...usageLog, id: usageWrite.id });

        for (const entry of result.toolTrace) {
          const toolLog: Omit<ToolAuditLog, 'id'> = {
            taskId,
            agentId: result.agentId,
            toolName: entry.name,
            blocked: Boolean(entry.blocked),
            blockedReason: entry.blockedReason,
            argsJson: JSON.stringify(entry.args ?? {}).slice(0, 1500),
          };
          const toolWrite = await this.repo.logTool(toolLog);
          if (toolWrite.ok && toolWrite.id) logs.tools.push({ ...toolLog, id: toolWrite.id });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failedAgents.push(step.agentId);
        const runLog: Omit<AgentRunLog, 'id'> = {
          taskId,
          agentId: step.agentId,
          status: 'failed',
          summary: `Fallo controlado del agente: ${message}`.slice(0, 4000),
          elapsedMs: 0,
          modelUsed: 'desconocido',
          confidence: 0,
        };
        const runWrite = await this.repo.logAgentRun(runLog);
        if (runWrite.ok && runWrite.id) logs.runs.push({ ...runLog, id: runWrite.id });
      }
    }

    // ── Aggregating ───────────────────────────────────────────────────────
    status = 'aggregating';
    const selectedAgents = plan.steps.map((s) => s.agentId);
    const aggregate = aggregateMission(taskId, results, selectedAgents, failedAgents);

    // ── Validating ────────────────────────────────────────────────────────
    status = 'validating';
    const proposedActions = aggregate.proposedActions;
    const requiresApproval = proposedActions.some((a) => a.requiresApproval);

    // ── Estado final ──────────────────────────────────────────────────────
    let finalStatus: MissionStatus;
    if (aggregate.status === 'failed') {
      finalStatus = 'failed';
    } else if (requiresApproval) {
      finalStatus = 'pending_approval';
      assertMissionTransition(status, finalStatus);
    } else {
      finalStatus = 'completed';
      assertMissionTransition(status, finalStatus);
    }
    status = finalStatus;

    // Solicitudes HITL pendientes (una por acción; idempotente por actionId).
    const createdAtLabel = new Date().toLocaleTimeString('es-419', {
      hour: '2-digit',
      minute: '2-digit',
    });
    for (const action of proposedActions.filter((a) => a.requiresApproval)) {
      const write = await this.repo.createApprovalRequest({
        taskId,
        actionId: action.actionId,
        tool: action.tool,
        label: action.label,
        argumentsJson: action.argumentsJson,
        risk: action.risk,
      });
      if (write.ok && write.id) {
        approvalRequests.push({
          id: write.id,
          taskId,
          actionId: action.actionId,
          tool: action.tool,
          label: action.label,
          argumentsJson: action.argumentsJson,
          risk: action.risk,
          status: 'pending',
          createdAtLabel,
        });
      }
    }

    const mission: MissionResult = {
      taskId,
      status,
      mode: plan.mode,
      selectedAgents,
      completedAgents,
      failedAgents,
      results,
      consolidatedSummary: aggregate.consolidatedSummary,
      proposedActions,
      confidence: aggregate.confidence,
      elapsedMs: Date.now() - start,
      reasoning: plan.reasoning,
      priority: plan.priority,
      fellBackToDeterministic: plan.fellBackToDeterministic || results.some((r) => r.fellBackToDeterministic),
    };

    return { taskId, mission, logs, approvalRequests };
  }
}
