/**
 * VantsOrchestrator — motor de orquestación híbrida.
 *
 * Flujo: planning → running (agentes en secuencia, tolerante a fallos por agente)
 * → aggregating → validating → pending_approval | completed | failed.
 *
 * Garantías del motor:
 * - Idempotencia en sesión: la misma orden (org + usuario + prompt) devuelve la
 *   misma misión sin re-ejecutar (o se une a la ejecución en curso).
 * - Un agente que falla no pierde la misión; queda en failedAgents.
 * - Timeout por agente (por defecto 45 s) con recuperación: el paso falla y la
 *   misión continúa con el resto.
 * - Reintentos limitados: un reintento por agente ante fallo (no abort).
 * - Presupuesto de tokens por misión (por defecto 60k): los pasos siguientes se
 *   marcan como skipped en lugar de gastar más.
 * - Cancelación: AbortSignal detiene la misión entre pasos (misión cancelada).
 * - Colaboración (hybrid): cada agente recibe los hallazgos de los anteriores
 *   (previousFindings) y la entrega queda registrada en agent_messages.
 * - Memoria individual por agente: las últimas ejecuciones se guardan en
 *   agent_memory y se inyectan como contexto en ejecuciones futuras.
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

export interface MissionOptions {
  /** AbortSignal para cancelar la misión entre pasos. */
  signal?: AbortSignal;
}

export interface OrchestratorOptions {
  /** Timeout por agente en ms (defecto 45000). */
  agentTimeoutMs?: number;
  /** Presupuesto de tokens por misión (defecto 60000). */
  tokenBudget?: number;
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

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export class VantsOrchestrator {
  private readonly planner: TaskPlanner;
  private readonly registry: AgentRegistry;
  private readonly repo: MissionRepository;
  private readonly agentTimeoutMs: number;
  private readonly tokenBudget: number;
  private readonly completedByKey = new Map<string, MissionOutcome>();
  private readonly inFlight = new Map<string, Promise<MissionOutcome>>();

  constructor(
    repo: MissionRepository,
    model: ModelGateway,
    registry?: AgentRegistry,
    options?: OrchestratorOptions
  ) {
    this.repo = repo;
    this.planner = new TaskPlanner(model);
    this.registry = registry ?? createDefaultRegistry(model, sharedToolExecutor);
    this.agentTimeoutMs = Math.max(250, options?.agentTimeoutMs ?? 45000);
    this.tokenBudget = Math.max(1000, options?.tokenBudget ?? 60000);
  }

  getAvailableAgents(): AgentId[] {
    return this.registry.getAvailable();
  }

  async executeMission(request: MissionRequest, options?: MissionOptions): Promise<MissionOutcome> {
    const key = buildIdempotencyKey(request.organizationId, request.userId, request.prompt);

    const existing = this.completedByKey.get(key);
    if (existing) {
      return existing;
    }
    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const promise = this.runMission(request, options?.signal)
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

  private async runMission(request: MissionRequest, signal?: AbortSignal): Promise<MissionOutcome> {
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
    const skippedAgents: string[] = [];
    const previousFindings: { agentId: AgentId; summary: string; confidence: number }[] = [];
    let tokenUsage = { inputTokens: 0, outputTokens: 0 };
    let cancelled = false;

    for (let stepIndex = 0; stepIndex < plan.steps.length; stepIndex++) {
      const step = plan.steps[stepIndex];
      const nextAgentId = plan.steps[stepIndex + 1]?.agentId;

      // Cancelación: no se inicia ningún paso nuevo tras el abort.
      if (signal?.aborted) {
        cancelled = true;
        skippedAgents.push(step.agentId);
        for (const remaining of plan.steps.slice(stepIndex + 1)) {
          skippedAgents.push(remaining.agentId);
        }
        break;
      }

      // Presupuesto de tokens: se detiene antes de gastar más de lo autorizado.
      if (tokenUsage.inputTokens + tokenUsage.outputTokens >= this.tokenBudget) {
        skippedAgents.push(step.agentId);
        for (const remaining of plan.steps.slice(stepIndex + 1)) {
          skippedAgents.push(remaining.agentId);
        }
        break;
      }

      // Memoria individual del agente (últimas ejecuciones históricas).
      let agentMemories: string[] = [];
      try {
        const memories = await this.repo.getAgentMemories(step.agentId, 3);
        agentMemories = memories
          .map((m) => m.summary)
          .filter((s) => s.length > 0)
          .slice(0, 3);
      } catch {
        agentMemories = [];
      }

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
        previousFindings: [...previousFindings],
        agentMemories,
        signal,
      };

      // Timeout por agente + reintento limitado (1 reintento, sin abort).
      let result: AgentResult | null = null;
      let lastError: unknown = null;
      for (let attempt = 0; attempt <= 1 && !result; attempt++) {
        if (signal?.aborted) break;
        try {
          result = await withTimeout(
            this.registry.get(step.agentId).execute(context, step.input),
            this.agentTimeoutMs,
            `Timeout del agente ${step.agentId} tras ${this.agentTimeoutMs} ms`
          );
        } catch (error) {
          lastError = error;
        }
      }

      if (result) {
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

        // Memoria del agente: las evaluaciones históricas alimentan futuras misiones.
        try {
          await this.repo.logAgentMemory({
            taskId,
            agentId: result.agentId,
            summary: result.summary.slice(0, 2000),
            confidence: result.confidence,
          });
        } catch {
          // La memoria es best-effort; nunca bloquea la misión.
        }

        previousFindings.push({
          agentId: result.agentId,
          summary: result.summary,
          confidence: result.confidence,
        });

        // Entrega colaborativa al siguiente agente (agent_messages).
        if (nextAgentId && !signal?.aborted) {
          try {
            await this.repo.logAgentMessage({
              taskId,
              fromAgentId: result.agentId,
              toAgentId: nextAgentId,
              content: result.summary.slice(0, 4000),
            });
          } catch {
            // Best-effort; la colaboración continúa aunque el log falle.
          }
        }

        tokenUsage = {
          inputTokens: tokenUsage.inputTokens + (result.inputTokens ?? 0),
          outputTokens: tokenUsage.outputTokens + (result.outputTokens ?? 0),
        };
      } else {
        const message =
          lastError instanceof Error ? lastError.message : String(lastError ?? 'fallo desconocido');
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

    if (signal?.aborted && skippedAgents.length > 0) {
      cancelled = true;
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

    let consolidatedSummary = aggregate.consolidatedSummary;
    if (cancelled) {
      consolidatedSummary = `⚠️ Misión cancelada: agentes pendientes (${skippedAgents.join(', ') || 'ninguno'}) no ejecutados por decisión del usuario.\n\n${consolidatedSummary}`;
    }

    const mission: MissionResult = {
      taskId,
      status,
      mode: plan.mode,
      selectedAgents,
      completedAgents,
      failedAgents,
      skippedAgents,
      results,
      consolidatedSummary,
      proposedActions,
      confidence: aggregate.confidence,
      elapsedMs: Date.now() - start,
      reasoning: plan.reasoning,
      priority: plan.priority,
      fellBackToDeterministic: plan.fellBackToDeterministic || results.some((r) => r.fellBackToDeterministic),
      cancelled,
      tokenUsage,
    };

    return { taskId, mission, logs, approvalRequests };
  }
}
