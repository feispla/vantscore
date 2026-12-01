import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_ID_BY_DOMAIN,
  type AgentId,
  type AgentResult,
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
import { MockModelGateway, type ModelGateway } from './model-gateway';
import { planDeterministic } from './planner';
import { VantsOrchestrator } from './orchestrator';
import { AgentRegistry, createDefaultRegistry } from './agent-registry';
import { instantiateAgents } from './agents';
import { BaseAgent } from './base-agent';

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


/* ── 11. Endurecimiento: timeout, reintento, presupuesto, cancelación ───────── */

class StubAgent extends BaseAgent {
  readonly id: AgentId = 'scout';
  readonly description = 'stub de prueba';
  readonly toolPlan: [] = [];

  override execute(): Promise<AgentResult> {
    return Promise.resolve({
      agentId: this.id,
      status: 'completed',
      summary: `Resumen del stub ${this.id}.`,
      data: {},
      evidence: [],
      proposedActions: [],
      confidence: 0.7,
      elapsedMs: 1,
      modelUsed: 'stub',
      toolTrace: [],
    });
  }

  protected fallbackSummary(): string {
    return `Stub ${this.id}.`;
  }
}

class HangingAgent extends StubAgent {
  override execute(): Promise<AgentResult> {
    return new Promise(() => {});
  }
}

class FlakyAgent extends StubAgent {
  public calls = 0;

  override execute(): Promise<AgentResult> {
    this.calls += 1;
    if (this.calls === 1) {
      return Promise.reject(new Error('503 transitorio'));
    }
    return super.execute();
  }
}

function buildCustomRegistry(
  model: ModelGateway,
  replace: { agentId: AgentId; agent: BaseAgent }
): AgentRegistry {
  const registry = new AgentRegistry();
  for (const agent of instantiateAgents(model, new ToolExecutor())) {
    if (agent.id !== replace.agentId) {
      registry.register(agent);
    }
  }
  registry.register(replace.agent);
  return registry;
}

test('Timeout por agente: un agente bloqueado falla a tiempo y la misión se recupera', { timeout: 20000 }, async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  const registry = buildCustomRegistry(model, {
    agentId: 'scout',
    agent: new HangingAgent(model, new ToolExecutor()),
  });
  const orchestrator = new VantsOrchestrator(repo, model, registry, { agentTimeoutMs: 300 });

  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters, evaluar el mercado y anunciarlo en Discord',
  });

  assert.ok(outcome.mission.failedAgents.includes('scout'), 'el agente colgado debe fallar por timeout');
  assert.equal(outcome.mission.completedAgents.length, 2, 'los demás agentes se recuperan');
  assert.equal(outcome.mission.status, 'pending_approval', 'community propone publicación HITL');
  const failedRun = repo.runs.find((r) => r.agentId === 'scout');
  assert.match(failedRun?.summary ?? '', /Timeout del agente scout/);
});

test('Reintento limitado: un agente que falla una vez se reintenta y completa', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  const flaky = new FlakyAgent(model, new ToolExecutor());
  const registry = buildCustomRegistry(model, { agentId: 'scout', agent: flaky });
  const orchestrator = new VantsOrchestrator(repo, model, registry, { agentTimeoutMs: 5000 });

  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'head_coach',
    prompt: 'Evalúa a ViperX#LATAM en Valorant y dime si merece fichaje',
  });

  assert.equal(flaky.calls, 2, 'se reintentó exactamente una vez');
  assert.ok(outcome.mission.completedAgents.includes('scout'));
  assert.equal(outcome.mission.failedAgents.length, 0);
  assert.equal(outcome.mission.status, 'pending_approval', 'community propone publicación HITL');
});

test('Presupuesto de tokens: los pasos siguientes se saltan sin gastar de más', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder(), { inputTokens: 40000, outputTokens: 40000 });
  const orchestrator = new VantsOrchestrator(repo, model, undefined, { tokenBudget: 50000 });

  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters, evaluar el mercado y anunciarlo en Discord',
  });

  assert.equal(outcome.mission.results.length, 1, 'solo el primer agente consumió presupuesto');
  assert.equal(outcome.mission.skippedAgents.length, 2, 'los pasos siguientes quedaron saltados');
  assert.equal(outcome.mission.tokenUsage.inputTokens, 40000);
  assert.equal(outcome.mission.tokenUsage.outputTokens, 40000);
  assert.equal(outcome.mission.status, 'completed');
});

test('Cancelación: un AbortSignal detiene la misión entre pasos y la marca como cancelada', async () => {
  const repo = new LocalMissionRepository();
  const model = new MockModelGateway(buildMockResponder());
  const controller = new AbortController();

  class AborterAgent extends StubAgent {
    override async execute(): Promise<AgentResult> {
      controller.abort();
      return super.execute();
    }
  }

  const registry = buildCustomRegistry(model, {
    agentId: 'scout',
    agent: new AborterAgent(model, new ToolExecutor()),
  });
  const orchestrator = new VantsOrchestrator(repo, model, registry);

  const outcome = await orchestrator.executeMission(
    {
      organizationId: ORG,
      userId: USER,
      userRole: 'community_manager',
      prompt: 'Analizar torneo VANTS Masters, evaluar el mercado y anunciarlo en Discord',
    },
    { signal: controller.signal }
  );

  assert.equal(outcome.mission.cancelled, true);
  assert.deepEqual(outcome.mission.completedAgents, ['scout']);
  assert.equal(outcome.mission.skippedAgents.length, 2);
  assert.match(outcome.mission.consolidatedSummary, /cancelada/i);
});

/* ── 12. Colaboración (agent_messages) y memoria (agent_memory) ─────────────── */

test('Colaboración: los agentes reciben hallazgos previos y las entregas se registran', async () => {
  const repo = new LocalMissionRepository();
  const capturedInputs: Array<Record<string, unknown>> = [];
  const responder = (request: { systemPrompt: string; input: unknown }) => {
    if (typeof request.input === 'object' && request.input !== null) {
      capturedInputs.push(request.input as Record<string, unknown>);
    }
    return buildMockResponder()(request);
  };
  const model = new MockModelGateway(responder);
  const orchestrator = new VantsOrchestrator(repo, model);

  const outcome = await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters, evaluar el mercado y anunciarlo en Discord',
  });

  // 3 agentes → 2 entregas colaborativas (el repositorio guarda newest-first)
  assert.equal(repo.messages.length, 2);
  assert.deepEqual(
    repo.messages.map((m) => `${m.fromAgentId}->${m.toAgentId}`).sort(),
    ['community->intel', 'scout->community']
  );

  // Los agentes posteriores reciben hallazgos previos
  const lateAgentInputs = capturedInputs.filter((i) => Array.isArray(i.hallazgosPrevios) && (i.hallazgosPrevios as unknown[]).length > 0);
  assert.ok(lateAgentInputs.length >= 2, 'community e intel recibieron hallazgos previos');
  const scoutInputs = capturedInputs.filter((i) => Array.isArray(i.hallazgosPrevios) && (i.hallazgosPrevios as unknown[]).length === 0);
  assert.ok(scoutInputs.length >= 1, 'el primer agente no recibe hallazgos');
});

test('Memoria: las ejecuciones guardan memoria individual que se inyecta en futuras misiones', async () => {
  const repo = new LocalMissionRepository();
  const capturedInputs: Array<Record<string, unknown>> = [];
  const responder = (request: { systemPrompt: string; input: unknown }) => {
    if (typeof request.input === 'object' && request.input !== null) {
      capturedInputs.push(request.input as Record<string, unknown>);
    }
    return buildMockResponder()(request);
  };
  const model = new MockModelGateway(responder);
  const orchestrator = new VantsOrchestrator(repo, model);

  await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters primera jornada',
  });

  assert.equal(repo.memories.length, 3, 'un registro de memoria por agente completado');

  const memoriesBeforeSecond = capturedInputs.filter((i) => Array.isArray(i.memoriaPropia) && (i.memoriaPropia as unknown[]).length > 0);
  assert.equal(memoriesBeforeSecond.length, 0, 'la primera misión aún no tenía memoria');

  await orchestrator.executeMission({
    organizationId: ORG,
    userId: USER,
    userRole: 'community_manager',
    prompt: 'Analizar torneo VANTS Masters segunda jornada',
  });

  const memoriesSecond = capturedInputs.filter((i) => Array.isArray(i.memoriaPropia) && (i.memoriaPropia as unknown[]).length > 0);
  assert.ok(memoriesSecond.length > 0, 'la segunda misión inyecta la memoria del primer análisis');

  // Idempotencia de memoria: la misma tarea no duplica entradas
  const memoriesForScout = await repo.getAgentMemories('scout', 10);
  assert.ok(memoriesForScout.length >= 2, 'la memoria de scout acumula misión 1 y 2');
});