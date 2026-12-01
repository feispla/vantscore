import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_ID_BY_DOMAIN,
  ALL_AGENT_IDS,
  buildActionId,
  buildIdempotencyKey,
  type AgentContext,
} from './contracts';
import { canTransition, assertMissionTransition, missionProgress } from './state-machine';
import { checkToolPermission, permissionsForRole, TOOL_CATALOG } from './permissions';
import { ToolExecutor } from './tool-executor';
import { normalizeAgentList, normalizeProposedAction, validatePlan } from './validator';
import { aggregateMission } from './aggregator';
import { LocalMissionRepository } from './repository';
import { MockModelGateway } from './model-gateway';
import { planDeterministic } from './planner';
import { VantsOrchestrator } from './orchestrator';
import { createDefaultRegistry } from './agent-registry';

const ORG = 'vants_global_hq';
const USER = 'user_test';

function buildContext(overrides: Partial<AgentContext> = {}): AgentContext {
  return {
    organizationId: ORG,
    userId: USER,
    taskId: 'task_test',
    language: 'es',
    permissions: permissionsForRole('community_manager'),
    input: {},
    ...overrides,
  };
}

/* ── 1. Planificador ────────────────────────────────────────────────────────── */

test('Planificador: orden sencilla selecciona un solo agente correcto', () => {
  const plan = planDeterministic('Evalúa a ViperX#LATAM en Valorant y dime si merece fichaje');
  assert.equal(plan.mode, 'single');
  assert.equal(plan.steps[0].agentId, 'scout');
});

test('Planificador: orden compleja coordina varios agentes (torneo + patrocinadores + anuncio)', () => {
  const plan = planDeterministic(
    'Analizar torneo VANTS Masters LATAM, conseguir patrocinadores y publicar anuncio en Discord'
  );
  assert.equal(plan.mode, 'hybrid');
  const agents = plan.steps.map((s) => s.agentId);
  assert.ok(agents.includes('scout'));
  assert.ok(agents.includes('intel'));
  assert.ok(agents.includes('sponsor'));
  assert.ok(agents.includes('community'));
  assert.ok(agents.length <= 4, 'el plan determinístico limita el coste a 4 agentes');
});

/* ── 2. Máquina de estados ──────────────────────────────────────────────────── */

test('Máquina de estados: el ciclo legal completo es válido', () => {
  const path = ['created', 'planning', 'running', 'aggregating', 'validating', 'pending_approval', 'approved', 'completed'] as const;
  for (let i = 0; i < path.length - 1; i++) {
    assert.ok(canTransition(path[i], path[i + 1]), `${path[i]} → ${path[i + 1]} debe ser legal`);
    assert.doesNotThrow(() => assertMissionTransition(path[i], path[i + 1]));
  }
});

test('Máquina de estados: una transición ilegal se rechaza', () => {
  assert.equal(canTransition('pending_approval', 'running'), false);
  assert.throws(() => assertMissionTransition('pending_approval', 'running'));
  assert.equal(canTransition('completed', 'planning'), false);
});

test('La misión pendiente HITL nunca avanza a ejecución antes de la decisión', () => {
  assert.equal(canTransition('pending_approval', 'aggregating'), false);
  assert.equal(canTransition('pending_approval', 'completed'), false);
});

/* ── 3. Permisos y ToolExecutor ─────────────────────────────────────────────── */

test('Permisos: ScoutAgent puede consultar telemetría', () => {
  const context = buildContext();
  const outcome = checkToolPermission('scout', 'fetchPlayerTelemetry', context);
  assert.equal(outcome.allowed, true);
});

test('Permisos: agente no autorizado para la herramienta queda bloqueado', () => {
  const context = buildContext();
  const outcome = checkToolPermission('scout', 'publishDiscordAlert', context);
  assert.equal(outcome.allowed, false);
  assert.match(outcome.reason, /no tiene privilegio/);
});

test('Permisos: usuario sin org:publish no puede publicar aunque sea CommunityAgent', () => {
  const context = buildContext({ permissions: ['org:read'] });
  const outcome = checkToolPermission('community', 'publishDiscordAlert', context);
  assert.equal(outcome.allowed, false);
  assert.match(outcome.reason, /org:publish/);
});

test('ToolExecutor: acción sensible sin aprobación previa se bloquea y queda auditada', () => {
  const tools = new ToolExecutor();
  const context = buildContext();
  const outcome = tools.run('community', 'publishDiscordAlert', { channel: 'anuncios', message: 'Hola' }, context);
  assert.equal(outcome.blocked, true);
  assert.match(outcome.blockedReason ?? '', /aprobación HITL/);
});

test('ToolExecutor: con la acción concreta aprobada, la herramienta autorizada se ejecuta', () => {
  const tools = new ToolExecutor();
  const args = { channel: 'anuncios', message: 'Inscripciones abiertas' };
  const actionId = buildActionId('publishDiscordAlert', JSON.stringify(args));
  const context = buildContext({ approvedActionIds: [actionId] });
  const outcome = tools.run('community', 'publishDiscordAlert', args, context);
  assert.equal(outcome.blocked, false);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.result?.status, 'simulated', 'sin servidor, la publicación queda simulada y trazada');
});

/* ── 4. Validadores ─────────────────────────────────────────────────────────── */

test('Validador: lista de agentes se deduplica y ordena canónicamente', () => {
  const normalized = normalizeAgentList(['intel', 'scout', 'intel', 'no-existe', 'sponsor']);
  assert.deepEqual(normalized, ['scout', 'sponsor', 'intel']);
});

test('Validador: plan vacío cae a scout por defecto', () => {
  const result = validatePlan({});
  assert.ok(result.value);
  assert.deepEqual(result.value!.steps.map((s) => s.agentId), ['scout']);
});

test('Validador: acción propuesta con campos basura se normaliza o descarta', () => {
  const action = normalizeProposedAction({ tool: 'publishDiscordAlert', risk: 'high', arguments: { channel: 'x' } });
  assert.ok(action);
  assert.equal(action!.requiresApproval, true);
  assert.equal(normalizeProposedAction({ tool: 'mal nombre con espacios' }), null);
});

/* ── 5. Agregador ───────────────────────────────────────────────────────────── */

test('Agregador: acciones duplicadas (misma herramienta y argumentos) se deduplican', () => {
  const args = { channel: 'anuncios', message: 'Inscripciones abiertas' };
  const sharedAction = {
    actionId: buildActionId('publishDiscordAlert', JSON.stringify(args)),
    tool: 'publishDiscordAlert',
    label: 'Publicar',
    argumentsJson: JSON.stringify(args),
    risk: 'high' as const,
    requiresApproval: true,
  };
  const results = [
    { agentId: 'community', status: 'completed', confidence: 0.8, proposedActions: [sharedAction] },
    { agentId: 'scout', status: 'completed', confidence: 0.9, proposedActions: [{ ...sharedAction, actionId: '' }] },
  ];
  const outcome = aggregateMission('task_x', results as never, ['community', 'scout'], []);
  assert.equal(outcome.status, 'pending_approval', 'con acciones sensibles la misión queda pendiente HITL');
  assert.equal(outcome.proposedActions.length, 1, 'la misma acción propuesta por dos agentes se deduplica');
  assert.equal(outcome.proposedActions[0].actionId, sharedAction.actionId);
});

test('Agregador: la confianza de la misión es la mínima de los agentes completados', () => {
  const results = [
    { agentId: 'scout', status: 'completed', confidence: 0.9 },
    { agentId: 'intel', status: 'completed', confidence: 0.6 },
  ];
  const outcome = aggregateMission('task_x', results as never, ['scout', 'intel'], []);
  assert.equal(outcome.confidence, 0.6);
});

/* ── 6. Repositorio local: idempotencia de decisiones HITL ──────────────────── */

test('Repositorio: dos decisiones simultáneas no consumen la misma solicitud dos veces', async () => {
  const repo = new LocalMissionRepository();
  const created = await repo.createApprovalRequest({
    taskId: 'task_1',
    actionId: 'action_a',
    tool: 'publishDiscordAlert',
    label: 'Publicar',
    argumentsJson: '{}',
    risk: 'high',
  });
  assert.ok(created.ok);
  const first = await repo.decideApprovalRequest(created.id!, 'approved', USER);
  assert.equal(first.ok, true);
  const second = await repo.decideApprovalRequest(created.id!, 'rejected', USER);
  assert.equal(second.ok, false);
  assert.equal(second.error, 'ALREADY_DECIDED');
});

test('Repositorio: la misma acción no crea solicitudes de aprobación duplicadas', async () => {
  const repo = new LocalMissionRepository();
  const entry = { taskId: 'task_1', actionId: 'action_a', tool: 'publishDiscordAlert', label: 'Publicar', argumentsJson: '{}', risk: 'high' as const };
  const first = await repo.createApprovalRequest(entry);
  const second = await repo.createApprovalRequest(entry);
  assert.equal(first.id, second.id);
  assert.equal(repo.approvals.length, 1);
});

/* ── 7. Orquestador end-to-end con modelo simulado ───────────────────────────── */

function buildMockResponder() {
  return (request: { systemPrompt: string; input: unknown }) => {
    if (request.systemPrompt.includes('VantsOrchestrator')) {
      return {
        mode: 'hybrid',
        agents: ['scout', 'intel', 'community'],
        priority: 4,
        reasoning: 'Orden compleja: talento, mercado y anuncio comunitario.',
      };
    }
    if (request.systemPrompt.includes('ScoutAgent')) {
      return {
        summary: 'Informe de scouting con telemetría verificada.',
        confidence: 0.88,
        playerTag: 'ViperX#LATAM',
        gameTitle: 'Valorant',
        region: 'LATAM',
        performanceScore: 88.5,
        strengths: ['Aim consistente'],
        riskFactors: ['Poca experiencia LAN'],
        recommendation: 'academy',
      };
    }
    if (request.systemPrompt.includes('IntelAgent')) {
      return { summary: 'Benchmark frente a competidores con palancas de ventaja.', confidence: 0.72 };
    }
    if (request.systemPrompt.includes('CommunityAgent')) {
      return {
        summary: 'Anuncio bilingüe preparado.',
        confidence: 0.8,
        announcementEs: 'VANTS Masters LATAM — inscripciones abiertas.',
        announcementEn: 'VANTS Masters LATAM — registration open.',
        suggestedChannel: 'anuncios-oficiales',
      };
    }
    return { summary: 'Resumen genérico.', confidence: 0.5 };
  };
}

test('Orquestador: orden compleja ejecuta varios agentes, audita y pide HITL para publicar', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  const orchestrator = new VantsOrchestrator(repo, model);

  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters, evaluar el mercado y anunciarlo en Discord',
  });

  assert.equal(outcome.mission.mode, 'hybrid');
  // Orden canónico determinístico (scout < community < intel)
  assert.deepEqual(outcome.mission.selectedAgents, ['scout', 'community', 'intel']);
  assert.equal(outcome.mission.completedAgents.length, 3);
  assert.equal(outcome.mission.status, 'pending_approval');

  const publishAction = outcome.mission.proposedActions.find((a) => a.tool === 'publishDiscordAlert');
  assert.ok(publishAction, 'CommunityAgent debe proponer la publicación como acción HITL');
  assert.equal(publishAction!.requiresApproval, true);
  assert.equal(outcome.approvalRequests.length, 1);

  // Registros de auditoría y consumo
  assert.equal(outcome.logs.runs.length, 3);
  assert.equal(outcome.logs.usage.length, 3);
  assert.ok(outcome.logs.usage.every((u) => u.inputTokens === 120 && u.outputTokens === 220));
  assert.ok(outcome.logs.runs.every((r) => r.status === 'completed'));

  // La herramienta sensible NO se ejecutó sola: no hay alerta enviada, la acción está pendiente
  assert.equal(outcome.mission.results.find((r) => r.agentId === 'community')!.toolTrace.length, 0);
});

test('Orquestador: tras aprobar la acción HITL, la herramienta concreta puede ejecutarse', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  const orchestrator = new VantsOrchestrator(repo, model);
  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters, evaluar el mercado y anunciarlo en Discord',
  });

  const publishAction = outcome.mission.proposedActions.find((a) => a.tool === 'publishDiscordAlert')!;
  const decision = await repo.decideApprovalRequest(outcome.approvalRequests[0].id, 'approved', USER);
  assert.equal(decision.ok, true);

  const tools = new ToolExecutor();
  const args = JSON.parse(publishAction.argumentsJson) as Record<string, unknown>;
  const run = tools.run('community', 'publishDiscordAlert', args, buildContext({ approvedActionIds: [publishAction.actionId] }));
  assert.equal(run.ok, true);
  assert.equal(run.result?.status, 'simulated');
});

/* ── 8. Resiliencia: modelo no disponible ───────────────────────────────────── */

test('Orquestador: si el modelo falla, la misión sobrevive con síntesis determinística', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  model.failNext = 99; // falla el planificador y todas las llamadas de agentes
  const orchestrator = new VantsOrchestrator(repo, model);

  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'head_coach',
    prompt: 'Evalúa a ViperX#LATAM en Valorant',
  });

  assert.equal(outcome.mission.mode, 'single');
  assert.equal(outcome.mission.selectedAgents[0], 'scout');
  assert.equal(outcome.mission.completedAgents.length, 1);
  assert.equal(outcome.mission.fellBackToDeterministic, true);
  assert.ok(outcome.mission.results[0].fellBackToDeterministic);
  assert.ok(outcome.mission.consolidatedSummary.length > 0);
  assert.equal(outcome.mission.status, 'completed', 'sin acciones sensibles la misión se completa');
});

/* ── 9. Idempotencia de la orden ────────────────────────────────────────────── */

test('Orquestador: la misma orden no se ejecuta dos veces (idempotencia en sesión)', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  const orchestrator = new VantsOrchestrator(repo, model);
  const request = {
    organizationId: ORG,
    userId: USER,
    userRole: 'head_coach',
    prompt: 'Evalúa a ViperX#LATAM en Valorant',
  };

  const first = await orchestrator.executeMission(request);
  const callsAfterFirst = model.calls;
  const second = await orchestrator.executeMission(request);

  assert.equal(second.taskId, first.taskId);
  assert.equal(model.calls, callsAfterFirst, 'no se invocó al modelo de nuevo');
  assert.equal(repo.runs.length, 3, 'no se duplicaron registros de ejecución (el plan del mock tiene 3 agentes)');
  assert.equal(buildIdempotencyKey(ORG, USER, ' EVALÚA A VIPERX#LATAM en Valorant '), buildIdempotencyKey(ORG, USER, 'Evalúa a ViperX#LATAM en Valorant'));
});

/* ── 10. Registro de agentes ────────────────────────────────────────────────── */

test('Registro: los seis agentes están disponibles y no se permiten duplicados', () => {
  const model = new MockModelGateway(buildMockResponder());
  const registry = createDefaultRegistry(model, new ToolExecutor());
  assert.deepEqual(registry.getAvailable().sort(), [...ALL_AGENT_IDS].sort());
  assert.throws(() => {
    const duplicate = createDefaultRegistry(model, new ToolExecutor());
    registry.register(duplicate.get('scout'));
  }, /Agente duplicado/);
  assert.equal(AGENT_ID_BY_DOMAIN.competitive_intel, 'intel');
});

test('Progreso de misión por estado es monótono', () => {
  const statuses = ['created', 'planning', 'running', 'aggregating', 'validating', 'pending_approval', 'completed'] as const;
  let previous = -1;
  for (const status of statuses) {
    const progress = missionProgress(status);
    assert.ok(progress >= previous, `${status} debe tener progreso >= anterior`);
    previous = progress;
  }
});
