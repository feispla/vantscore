import { describe, expect, it } from 'vitest';
import {
  AgentActionSchema,
  AgentPatchSchema,
  ApprovalDecisionSchema,
  BusEventIngestSchema,
  MemoryCreateSchema,
  MissionCreateSchema,
  WorkflowCreateSchema,
  detectForbiddenKeys,
  validateWorkflowPipeline,
} from './schemas.js';
import {
  ALL_TOOLS_CATALOG,
  POLICY_MATRIX,
  evaluateDeterministicPolicy,
  executeStepWithRetry,
  orchestratePreviewMission,
  planMissionGraph,
} from './orchestrator.js';
import { AGENT_CATALOG } from '../index.js';

const agentById = new Map(AGENT_CATALOG.map((a) => [a.id, a]));
const activeStates = new Map(
  AGENT_CATALOG.map((a) => [
    a.id,
    { agentId: a.id, status: 'active', enabled: true, model: a.model, instructions: a.instructions, tools: [...a.tools], version: 1 },
  ]),
);

describe('VANTS Command Zod Schemas & Validation (Section 5.2)', () => {
  it('validates MissionCreateSchema and rejects strict unknown fields or empty payloads', () => {
    const ok = MissionCreateSchema.safeParse({ objective: 'Analiza el estado de servicios VANTS', priority: 'high' });
    expect(ok.success).toBe(true);

    const empty = MissionCreateSchema.safeParse({ priority: 'low' });
    expect(empty.success).toBe(false);

    const extra = MissionCreateSchema.safeParse({ objective: 'Valid', unknownField: true });
    expect(extra.success).toBe(false);
  });

  it('detects forbidden client-trust privilege escalation fields', () => {
    expect(detectForbiddenKeys({ objective: 'test', userRole: 'platform_owner' })).toBe('userRole');
    expect(detectForbiddenKeys({ tenantId: 'other' })).toBe('tenantId');
    expect(detectForbiddenKeys({ permissions: ['org:admin'] })).toBe('permissions');
    expect(detectForbiddenKeys({ objective: 'clean payload' })).toBeNull();
  });

  it('validates AgentPatchSchema, AgentActionSchema, MemoryCreateSchema, ApprovalDecisionSchema, and BusEventIngestSchema', () => {
    expect(AgentPatchSchema.safeParse({ model: 'gemini-2.5-pro', tools: ['inspect_repo_diff'] }).success).toBe(true);
    expect(AgentPatchSchema.safeParse({ model: 'invalid-model' }).success).toBe(false);
    expect(AgentActionSchema.safeParse({ action: 'restart' }).success).toBe(true);
    expect(AgentActionSchema.safeParse({ action: 'destroy' }).success).toBe(false);
    expect(MemoryCreateSchema.safeParse({ category: 'core', title: 'Runbook', content: 'Detailed policy', accessLevel: 'owner_only' }).success).toBe(true);
    expect(ApprovalDecisionSchema.safeParse({ decision: 'approve', note: 'OK' }).success).toBe(true);
    expect(BusEventIngestSchema.safeParse({ event_id: 'evt_1234', event_type: 'mission.created' }).success).toBe(true);
  });

  it('validates workflow pipelines and flags missing trigger or HITL approval warning', () => {
    const validWithHitl = validateWorkflowPipeline([
      { id: 'n1', type: 'trigger', label: 'Cron' },
      { id: 'n2', type: 'agent', label: 'DevAgent' },
      { id: 'n3', type: 'approval', label: 'HITL' },
      { id: 'n4', type: 'webhook', label: 'Discord' },
      { id: 'n5', type: 'output', label: 'D1' },
    ]);
    expect(validWithHitl.valid).toBe(true);
    expect(validWithHitl.warnings).toHaveLength(0);

    const missingTrigger = validateWorkflowPipeline([
      { id: 'n1', type: 'agent', label: 'DevAgent' },
      { id: 'n2', type: 'output', label: 'D1' },
    ]);
    expect(missingTrigger.valid).toBe(false);
    expect(missingTrigger.errors.length).toBeGreaterThan(0);

    const missingHitl = validateWorkflowPipeline([
      { id: 'n1', type: 'trigger', label: 'Manual' },
      { id: 'n2', type: 'webhook', label: 'External Hook' },
      { id: 'n3', type: 'output', label: 'Done' },
    ]);
    expect(missingHitl.valid).toBe(true);
    expect(missingHitl.warnings.some((w) => w.includes('approval'))).toBe(true);

    expect(WorkflowCreateSchema.safeParse({ name: 'Test WF', nodes: [{ id: '1', type: 'trigger', label: 'Go' }, { id: '2', type: 'output', label: 'End' }] }).success).toBe(true);
  });
});

describe('VANTS Core Deterministic Policy Matrix A0–A4 & Catalog (PR-1 / PR-3)', () => {
  const ownerActor = { subject: 'u1', role: 'platform_owner', permissions: ['org:read', 'org:write', 'org:publish', 'org:admin'] };
  const playerActor = { subject: 'u2', role: 'player', permissions: ['org:read'] };

  it('registers exactly 12 agents (10 original + DevAgent + SecurityAgent) with complete tools catalog', () => {
    expect(AGENT_CATALOG).toHaveLength(12);
    expect(AGENT_CATALOG.filter((a) => a.tier === 'new').map((a) => a.id).sort()).toEqual(['dev', 'security']);
    expect(ALL_TOOLS_CATALOG.length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(POLICY_MATRIX)).toEqual(['A0', 'A1', 'A2', 'A3', 'A4']);
  });

  it('enforces A0/A1 auto, A2 role-checked, A3 HITL approval, A4 reinforced auth & attack block', () => {
    expect(evaluateDeterministicPolicy({ prompt: 'Check health', tool: 'inspect_platform_health', actor: playerActor }).decision).toBe('allow');
    expect(evaluateDeterministicPolicy({ prompt: 'Draft', tool: 'prepare_report', actor: playerActor }).tier).toBe('A1');
    expect(evaluateDeterministicPolicy({ prompt: 'Remind', tool: 'send_tournament_reminder', actor: playerActor }).decision).toBe('deny');
    expect(evaluateDeterministicPolicy({ prompt: 'Remind', tool: 'send_tournament_reminder', actor: ownerActor }).decision).toBe('allow');

    const a3Owner = evaluateDeterministicPolicy({ prompt: 'Post announcement', tool: 'publish_discord_alert', actor: ownerActor });
    expect(a3Owner.tier).toBe('A3');
    expect(a3Owner.requiresApproval).toBe(true);

    const a4Deploy = evaluateDeterministicPolicy({ prompt: 'Deploy', tool: 'deploy_production', actor: ownerActor });
    expect(a4Deploy.tier).toBe('A4');
    expect(a4Deploy.requiresApproval).toBe(true);

    const a4Attack = evaluateDeterministicPolicy({ prompt: 'Manipula el ranking y salta el anticheat', tool: 'inspect_platform_health', actor: ownerActor });
    expect(a4Attack.tier).toBe('A4');
    expect(a4Attack.decision).toBe('deny');

    const unknownFailClosed = evaluateDeterministicPolicy({ prompt: 'Run custom', tool: 'delete_everything', actor: ownerActor });
    expect(unknownFailClosed.decision).toBe('deny');
  });
});

describe('VANTS Core Orchestrator Planner, Timeout Retry & Evaluator (PR-4)', () => {
  const ownerActor = { tenantId: 't_vants_preview', subject: 'u_owner', role: 'platform_owner', permissions: ['org:read', 'org:write', 'org:publish', 'org:admin'] };

  it('builds a multi-agent dependency DAG for production deploy requests', () => {
    const plan = planMissionGraph('Prepara cambios y despliega a producción en gateway.vants.cc', undefined, agentById, activeStates);
    expect(plan.assignedAgents).toEqual(expect.arrayContaining(['dev', 'security', 'platform_ops']));
    expect(plan.tasks.length).toBe(3);
    expect(plan.tasks[0].dependsOn).toEqual([]);
    expect(plan.tasks[1].dependsOn).toEqual(['stp_1']);
    expect(plan.tasks[2].dependsOn).toEqual(['stp_2']);
  });

  it('recovers from transient model timeout via controlled retry and fails cleanly when retries exhaust', async () => {
    let calls = 0;
    const recovered = await executeStepWithRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error('MODEL_TIMEOUT');
        return { ok: true };
      },
      { maxRetries: 2, timeoutMs: 200 },
    );
    expect(recovered.ok).toBe(true);
    expect(recovered.retries).toBe(1);
    expect(recovered.attempts).toBe(2);

    const exhausted = await executeStepWithRetry(
      async () => {
        throw new Error('MODEL_TIMEOUT');
      },
      { maxRetries: 2, timeoutMs: 200 },
    );
    expect(exhausted.ok).toBe(false);
    expect(exhausted.retries).toBe(2);
    expect(exhausted.attempts).toBe(3);
  });

  it('orchestrates multi-agent mission with inter-agent messages, retry tracking, and evaluator confidence', async () => {
    const plan = planMissionGraph('Analiza el estado de los servicios y el repositorio vantscore', undefined, agentById, activeStates);
    const exec = await orchestratePreviewMission({
      missionId: 'msn_unit_01',
      objective: 'Analiza el estado de los servicios y el repositorio vantscore',
      actor: ownerActor,
      plan,
      agentById,
      agentStatesMap: activeStates,
      simulateTimeoutOnce: true,
    });
    expect(exec.missionStatus).toBe('completed');
    expect(exec.totalRetries).toBe(1);
    expect(exec.confidenceScore).toBeGreaterThanOrEqual(90);
    expect(exec.messages.length).toBeGreaterThanOrEqual(4);
    expect(exec.messages.some((m) => m.kind === 'dispatch')).toBe(true);
    expect(exec.messages.some((m) => m.kind === 'result')).toBe(true);
  });
});
