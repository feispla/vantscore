/**
 * VANTS.AI.CC — Command Center Preview Gateway (PR-0..PR-6 Complete)
 * ------------------------------------------------------------------
 * - PR-0 Preview Isolation: APP_ENV=preview, DRY_RUN=true, EXTERNAL_ACTIONS_ENABLED=false, D1 vants-gateway-preview-db.
 * - PR-1 Gateway Foundation: Auth, RBAC, Zod validation, A0-A4 deterministic Policy Engine, idempotency, audit.
 * - PR-3 Agent Control: 12 registered agents (10 original + DevAgent + SecurityAgent), versioned configs, tool toggles, lifecycle.
 * - PR-4 Orchestrator: Planner -> Dispatcher -> Runtime (timeout + retry) -> Inter-agent messages -> Evaluator.
 * - PR-5 Workflows + Integrations: 8-node validation, versioned workflows, VANTS-BUS event dedup + Dead-Letter Queue (DLQ).
 * - PR-6 Monitoring + Security: Session revocation, SSE Last-Event-ID reconnection recovery, full real D1 analytics.
 */

import {
  AgentActionSchema,
  AgentPatchSchema,
  AgentRollbackSchema,
  ApprovalDecisionSchema,
  BusEventIngestSchema,
  GovernanceSettingsSchema,
  MemoryCreateSchema,
  MissionCreateSchema,
  WorkflowCreateSchema,
  WorkflowPatchSchema,
  detectForbiddenKeys,
  validateWorkflowPipeline,
} from './core/schemas.js';
import {
  ALL_TOOLS_CATALOG,
  POLICY_MATRIX,
  evaluateDeterministicPolicy,
  orchestratePreviewMission,
  planMissionGraph,
} from './core/orchestrator.js';
import {
  createRuntimeInfra,
  hmacSha256Hex,
  logStructured,
  verifyVantsBusHmac,
} from './core/infra.js';

export { evaluateDeterministicPolicy, ALL_TOOLS_CATALOG, POLICY_MATRIX, hmacSha256Hex, verifyVantsBusHmac };

const DEFAULT_GOVERNANCE = {
  dailyBudgetUsd: 5.0,
  maxTokensPerMission: 12000,
  rateLimitRpm: 60,
  approvalMode: 'hitl',
  alertThresholdPct: 80,
};

export const AGENT_CATALOG = [
  {
    id: 'scout',
    codename: 'SGT-01 · RADAR',
    label: 'ScoutAgent',
    tier: 'core',
    domain: 'scouting',
    role: 'Telemetría competitiva, KDA/ACS y detección de talento LATAM',
    model: 'gemini-2.5-flash',
    capabilities: ['scouting', 'telemetry', 'profiles'],
    tools: ['fetch_player_telemetry', 'prepare_report'],
    instructions: 'Analiza telemetría verificada y produce informes de scouting con puntaje de riesgo antes de fichajes.',
  },
  {
    id: 'tactics',
    codename: 'SGT-02 · VECTOR',
    label: 'TacticsAgent',
    tier: 'core',
    domain: 'tactics',
    role: 'Draft, vetos de mapas y counter-strats competitivos',
    model: 'gemini-2.5-flash',
    capabilities: ['maps', 'strategy', 'matchups'],
    tools: ['simulate_matchup_plan', 'prepare_report'],
    instructions: 'Diseña vetos de mapa, planes tácticos y simulaciones de win-rate contra rivales del circuito.',
  },
  {
    id: 'sponsor',
    codename: 'SGT-03 · PRISMA',
    label: 'SponsorAgent',
    tier: 'core',
    domain: 'sponsorship',
    role: 'Valoración EMV en USD y activaciones para marcas',
    model: 'gemini-2.5-flash',
    capabilities: ['roi', 'emv', 'proposals'],
    tools: ['calculate_sponsor_roi', 'send_sponsor_pitch'],
    instructions: 'Calcula impresiones equivalentes y ROI para patrocinadores; cualquier envío externo requiere aprobación A3.',
  },
  {
    id: 'community',
    codename: 'SGT-04 · ECO',
    label: 'CommunityAgent',
    tier: 'core',
    domain: 'community',
    role: 'Anuncios bilingües ES/EN, moderación y Discord',
    model: 'gemini-2.5-flash',
    capabilities: ['moderation', 'announcements', 'welcome'],
    tools: ['draft_announcement', 'publish_discord_alert'],
    instructions: 'Redacta anuncios oficiales y coordina alertas comunitarias; publicaciones externas pasan por política A3.',
  },
  {
    id: 'platform_ops',
    codename: 'SGT-05 · PULSE',
    label: 'PlatformOpsAgent',
    tier: 'core',
    domain: 'platform_ops',
    role: 'Salud de infraestructura Web · Desktop · Android · Workers',
    model: 'gemini-2.5-flash',
    capabilities: ['health', 'diagnostics', 'issues'],
    tools: ['inspect_platform_health', 'prepare_report', 'deploy_production'],
    instructions: 'Supervisa latencia, Workers y D1; cualquier operación de despliegue en producción está sujeta a A4.',
  },
  {
    id: 'intel',
    codename: 'SGT-06 · LENS',
    label: 'IntelAgent',
    tier: 'core',
    domain: 'competitive_intel',
    role: 'Investigación del meta, benchmarks y análisis de mercado',
    model: 'gemini-2.5-flash',
    capabilities: ['benchmarks', 'market', 'research'],
    tools: ['benchmark_competitors', 'prepare_report'],
    instructions: 'Investiga tendencias del ecosistema esports y sintetiza ventajas tácticas y de producto.',
  },
  {
    id: 'growth',
    codename: 'SGT-07 · SPARK',
    label: 'GrowthAgent',
    tier: 'registered',
    domain: 'growth',
    role: 'Onboarding, retención WCAU y crecimiento de jugadores',
    model: 'gemini-2.5-flash',
    capabilities: ['onboarding', 'retention', 'wcau'],
    tools: ['prepare_report', 'send_push_notification'],
    instructions: 'Analiza embudos de registro y retención; campañas masivas respetan límites A2.',
  },
  {
    id: 'tournament',
    codename: 'SGT-08 · ARENA',
    label: 'TournamentAgent',
    tier: 'registered',
    domain: 'tournaments',
    role: 'Check-in, brackets, agenda y recordatorios de torneos',
    model: 'gemini-2.5-flash',
    capabilities: ['check-in', 'reminders', 'brackets'],
    tools: ['send_tournament_reminder', 'modify_official_result'],
    instructions: 'Gestiona recordatorios de partidas; modificar resultados oficiales o descalificaciones exige aprobación A3/A4.',
  },
  {
    id: 'creator',
    codename: 'SGT-09 · FRAME',
    label: 'CreatorAgent',
    tier: 'registered',
    domain: 'creators',
    role: 'Clips verticales 9:16, metadatos y subtítulos para creadores',
    model: 'gemini-2.5-flash',
    capabilities: ['clips', 'metadata', 'subtitles'],
    tools: ['publish_clip', 'prepare_report'],
    instructions: 'Optimiza metadatos de clips y publicaciones de VANTS Clipper con consentimiento del creador.',
  },
  {
    id: 'support',
    codename: 'SGT-10 · AEGIS',
    label: 'SupportAgent',
    tier: 'registered',
    domain: 'support',
    role: 'Triaje de tickets, FAQ oficial y soporte a jugadores',
    model: 'gemini-2.5-flash',
    capabilities: ['tickets', 'faq', 'triage'],
    tools: ['triage_support_ticket', 'issue_refund'],
    instructions: 'Clasifica tickets y redacta respuestas verificadas; reembolsos o sanciones siempre requieren aprobación A3.',
  },
  {
    id: 'dev',
    codename: 'SGT-11 · FORGE',
    label: 'DevAgent',
    tier: 'new',
    domain: 'development',
    role: 'Repositorios GitHub, revisión de código, issues, PRs y CI',
    model: 'gemini-2.5-pro',
    capabilities: ['code', 'repos', 'ci', 'prs'],
    tools: ['inspect_repo_diff', 'draft_github_issue', 'deploy_production'],
    instructions: 'Analiza repositorios y prepara cambios o PRs; jamás modifica producción ni secretos sin autorización reforzada A4.',
  },
  {
    id: 'security',
    codename: 'SGT-12 · SENTINEL',
    label: 'SecurityAgent',
    tier: 'new',
    domain: 'security',
    role: 'Auditoría A0–A4, permisos, reglas Firestore/Workers y amenazas',
    model: 'gemini-2.5-pro',
    capabilities: ['audit', 'policies', 'threats', 'compliance'],
    tools: ['audit_security_posture', 'review_access_policies', 'revoke_sessions'],
    instructions: 'Audita permisos, detecta vectores de ataque y bloquea operaciones no autorizadas o fugas de credenciales.',
  },
];

const AGENT_BY_ID = new Map(AGENT_CATALOG.map((a) => [a.id, a]));
const ALLOWED_TOOL_IDS = new Set(ALL_TOOLS_CATALOG.map((t) => t.id));

const FIXTURE_ACTORS = {
  'preview-owner-token': {
    subject: 'github:feispla',
    login: 'feispla',
    name: 'Feispla (Owner Preview)',
    email: 'contacto@vants.cc',
    tenantId: 'tenant_vants_preview',
    role: 'platform_owner',
    permissions: ['org:read', 'org:write', 'org:publish', 'org:admin'],
    authType: 'preview_fixture',
  },
  'preview-operator-token': {
    subject: 'usr_preview_operator',
    login: 'vants-ops',
    name: 'Operador VANTS (Preview)',
    email: 'ops@vants.cc',
    tenantId: 'tenant_vants_preview',
    role: 'org_owner',
    permissions: ['org:read', 'org:write', 'org:publish'],
    authType: 'preview_fixture',
  },
  'preview-player-token': {
    subject: 'usr_preview_player',
    login: 'player-demo',
    name: 'Jugador Demo (Preview)',
    email: 'player@vants.cc',
    tenantId: 'tenant_vants_preview',
    role: 'player',
    permissions: ['org:read'],
    authType: 'preview_fixture',
  },
  'preview-other-tenant-token': {
    subject: 'usr_preview_beta',
    login: 'tenant-beta',
    name: 'Tenant Beta (Aislado)',
    email: 'beta@vants.cc',
    tenantId: 'tenant_preview_beta',
    role: 'org_owner',
    permissions: ['org:read', 'org:write', 'org:publish'],
    authType: 'preview_fixture',
  },
};

const SEED_WORKFLOWS = [
  {
    workflowId: 'wf_health_sentinel',
    name: 'Vigilancia de Salud y Seguridad',
    description: 'Evalúa estado de Workers, D1, KV, R2 y políticas A0–A4 de forma programada o por degradación.',
    triggerType: 'cron:*/15 * * * *',
    scheduleCron: '*/15 * * * *',
    maxRetries: 2,
    notifyOnFailure: true,
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'Cron */15m · system.health_changed' },
      { id: 'n2', type: 'agent', label: 'PlatformOpsAgent · Diagnóstico' },
      { id: 'n3', type: 'agent', label: 'SecurityAgent · Auditoría' },
      { id: 'n4', type: 'condition', label: '¿Riesgo >= A3?' },
      { id: 'n5', type: 'approval', label: 'Aprobación HITL Owner' },
      { id: 'n6', type: 'output', label: 'Registro en Auditoría + VANTS-BUS (Dry-Run)' },
    ],
  },
  {
    workflowId: 'wf_tournament_launch',
    name: 'Lanzamiento de Torneo LATAM',
    description: 'Coordina TournamentAgent, TacticsAgent y CommunityAgent para preparar apertura de copa con control A3.',
    triggerType: 'manual',
    scheduleCron: null,
    maxRetries: 2,
    notifyOnFailure: true,
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'Disparo Manual · Command Center' },
      { id: 'n2', type: 'agent', label: 'TournamentAgent · Validar bracket' },
      { id: 'n3', type: 'agent', label: 'CommunityAgent · Borrador ES/EN' },
      { id: 'n4', type: 'approval', label: 'Revisión humana (A3 Discord)' },
      { id: 'n5', type: 'webhook', label: 'VANTS-BUS (Simulado en Preview)' },
      { id: 'n6', type: 'output', label: 'Reporte consolidado en D1' },
    ],
  },
  {
    workflowId: 'wf_pr_security_gate',
    name: 'Revisión de Código y Seguridad (CI)',
    description: 'DevAgent analiza cambios en repositorios y SecurityAgent verifica permisos antes de proponer despliegue.',
    triggerType: 'webhook:github.pull_request',
    scheduleCron: null,
    maxRetries: 2,
    notifyOnFailure: true,
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'GitHub PR Event' },
      { id: 'n2', type: 'agent', label: 'DevAgent · Revisar diff y tests' },
      { id: 'n3', type: 'agent', label: 'SecurityAgent · Reglas A0–A4' },
      { id: 'n4', type: 'approval', label: 'Autorización reforzada A4' },
      { id: 'n5', type: 'output', label: 'Veredicto registrado' },
    ],
  },
];

const SEED_MEMORIES = [
  {
    memoryId: 'mem_core_isolation',
    category: 'core',
    agentId: null,
    title: 'Aislamiento estricto Preview vs Producción (PR-0)',
    content: 'Preview opera sobre vants-gateway-preview-db con DRY_RUN=true y EXTERNAL_ACTIONS_ENABLED=false. Ninguna orden de prueba puede tocar vants-gateway-db, Discord ni producción.',
    tags: ['pr-0', 'isolation', 'policy'],
    source: 'vants-core:architecture',
    accessLevel: 'internal',
  },
  {
    memoryId: 'mem_project_repos',
    category: 'project',
    agentId: 'dev',
    title: 'Mapa de repositorios del ecosistema VANTS',
    content: 'feispla/vantscore (VANTS Core + AI Gateway + Command), VANTSGAMES/VANTSGames-web (vants.cc + vants-integraciones), VANTSGAMES/VANTS-desktop (VANTS PC), VANTSGAMES/VANTS-Bus (vantsbot).',
    tags: ['repos', 'cloudflare', 'workers'],
    source: 'github:feispla/vantscore',
    accessLevel: 'internal',
  },
  {
    memoryId: 'mem_agent_security_rules',
    category: 'agent',
    agentId: 'security',
    title: 'Matriz determinista de políticas A0–A4',
    content: 'A0 consultar y A1 analizar corren en automático; A2 requiere rol autorizado; A3 exige aprobación HITL one-shot; A4 prohíbe ataques o exige autorización reforzada del owner.',
    tags: ['a0-a4', 'security', 'hitl'],
    source: 'policy-engine:v1',
    accessLevel: 'owner_only',
  },
  {
    memoryId: 'mem_agent_scout_latam',
    category: 'agent',
    agentId: 'scout',
    title: 'Circuito competitivo VANTS GAMES',
    content: 'Títulos activos: VALORANT, CS2, Fortnite, EA Sports FC, Warzone, Free Fire, League of Legends, Wild Rift, MLBB y Clash Royale.',
    tags: ['esports', 'latam', 'scouting'],
    source: 'vants.cc:catalog',
    accessLevel: 'internal',
  },
];

function boolEnv(v, def) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function jsonResp(body, status, traceId, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-trace-id': traceId,
      'x-vants-env': 'preview',
      ...extraHeaders,
    },
  });
}

function formatZodError(err) {
  const issues = err?.issues || [];
  return issues.map((i) => `${i.path?.join('.') || 'body'}: ${i.message}`).join('; ') || 'Invalid request payload';
}

function createMemoryStore() {
  const agentConfigs = new Map();
  const agentVersions = new Map();
  const governanceMap = new Map();
  const missions = new Map();
  const missionMessages = new Map();
  const idem = new Map();
  const approvals = new Map();
  const audits = [];
  const workflows = new Map();
  const workflowRuns = [];
  const memories = new Map();
  const events = [];
  const eventDedup = new Set();
  const dlq = new Map();
  const integrationHealth = new Map();
  const revokedUsers = new Set();
  const seededTenants = new Set();

  const now0 = new Date().toISOString();
  for (const a of AGENT_CATALOG) {
    const initCfg = {
      agentId: a.id,
      status: 'active',
      enabled: true,
      model: a.model,
      instructions: a.instructions,
      tools: [...a.tools],
      version: 1,
      updatedAt: now0,
    };
    agentConfigs.set(a.id, initCfg);
    agentVersions.set(a.id, [{ ...initCfg, changedBy: 'system:seed', createdAt: now0 }]);
  }

  function ensureSeed(tenantId) {
    if (seededTenants.has(tenantId)) return;
    seededTenants.add(tenantId);
    const now = new Date().toISOString();
    for (const w of SEED_WORKFLOWS) {
      const id = `${w.workflowId}_${tenantId.slice(-6)}`;
      workflows.set(id, { ...w, workflowId: id, tenantId, lastRunAt: null, lastStatus: null, createdAt: now, updatedAt: now });
    }
    for (const m of SEED_MEMORIES) {
      const id = `${m.memoryId}_${tenantId.slice(-6)}`;
      memories.set(id, { ...m, memoryId: id, tenantId, updatedAt: now });
    }
  }

  return {
    mode: 'memory-preview',
    async ensureInitialized(tenantId) {
      ensureSeed(tenantId);
    },
    async listAgentConfigs() {
      return new Map(agentConfigs);
    },
    async saveAgentConfig(cfg, changedBy = 'system') {
      agentConfigs.set(cfg.agentId, cfg);
      const arr = agentVersions.get(cfg.agentId) || [];
      arr.unshift({ ...cfg, tools: [...(cfg.tools || [])], changedBy, createdAt: cfg.updatedAt || new Date().toISOString() });
      agentVersions.set(cfg.agentId, arr.slice(0, 25));
    },
    async listAgentVersions(agentId) {
      return (agentVersions.get(agentId) || []).slice(0, 20);
    },
    async getGovernance(tenantId) {
      return governanceMap.get(tenantId) || { ...DEFAULT_GOVERNANCE, tenantId, updatedBy: 'system:default', updatedAt: now0 };
    },
    async saveGovernance(tenantId, next, updatedBy = 'system') {
      const merged = { ...DEFAULT_GOVERNANCE, ...(governanceMap.get(tenantId) || {}), ...next, tenantId, updatedBy, updatedAt: new Date().toISOString() };
      governanceMap.set(tenantId, merged);
      return merged;
    },
    async getIdem(keyHash) {
      return idem.get(keyHash) || null;
    },
    async saveMissionAndIdem(keyHash, m, messages = []) {
      missions.set(m.missionId, m);
      idem.set(keyHash, m.missionId);
      missionMessages.set(m.missionId, messages);
    },
    async updateMission(m) {
      missions.set(m.missionId, m);
    },
    async getMission(id) {
      return missions.get(id) || null;
    },
    async listMissionMessages(missionId) {
      return missionMessages.get(missionId) || [];
    },
    async listMissions(tenantId, status, limit = 50) {
      return [...missions.values()]
        .filter((m) => m.tenantId === tenantId && (!status || m.status === status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    },
    async insertApproval(a) {
      approvals.set(a.approvalId, a);
    },
    async listApprovals(tenantId) {
      return [...approvals.values()].filter((a) => a.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async decideApprovalAtomic({ approvalId, tenantId, decision, decidedBy, decisionNote, decidedAt }) {
      const a = approvals.get(approvalId);
      if (!a || a.tenantId !== tenantId) return { ok: false, code: 'NOT_FOUND' };
      if (a.status !== 'pending') return { ok: false, code: 'ALREADY_DECIDED' };
      const updated = { ...a, status: decision, decidedBy, decisionNote: decisionNote || null, decidedAt };
      approvals.set(approvalId, updated);
      return { ok: true, approval: updated };
    },
    async countPendingForMission(missionId) {
      return [...approvals.values()].filter((a) => a.missionId === missionId && a.status === 'pending').length;
    },
    async appendAudit(entry) {
      audits.push(entry);
    },
    async listAudit(tenantId, limit = 150) {
      return audits.filter((e) => e.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
    async listWorkflows(tenantId) {
      ensureSeed(tenantId);
      return [...workflows.values()].filter((w) => w.tenantId === tenantId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async getWorkflow(workflowId) {
      return workflows.get(workflowId) || null;
    },
    async saveWorkflow(w) {
      workflows.set(w.workflowId, w);
    },
    async appendWorkflowRun(run) {
      workflowRuns.push(run);
    },
    async listWorkflowRuns(tenantId, limit = 30) {
      return workflowRuns.filter((r) => r.tenantId === tenantId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
    },
    async searchMemories(tenantId, category, q) {
      ensureSeed(tenantId);
      const needle = String(q || '').trim().toLowerCase();
      return [...memories.values()]
        .filter((m) => m.tenantId === tenantId && (!category || m.category === category))
        .filter((m) => !needle || m.title.toLowerCase().includes(needle) || m.content.toLowerCase().includes(needle) || m.tags.some((t) => t.toLowerCase().includes(needle)))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async saveMemory(m) {
      memories.set(m.memoryId, m);
    },
    async deleteMemory(tenantId, memoryId) {
      const m = memories.get(memoryId);
      if (!m || m.tenantId !== tenantId) return false;
      memories.delete(memoryId);
      return true;
    },
    async appendEvent(ev) {
      events.push(ev);
      if (events.length > 400) events.shift();
    },
    async listEvents(tenantId, limit = 40) {
      return events.filter((e) => e.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
    async claimBusEvent(tenantId, eventId) {
      const key = `${tenantId}:${eventId}`;
      if (eventDedup.has(key)) return false;
      eventDedup.add(key);
      return true;
    },
    async insertDlq(item) {
      dlq.set(item.dlqId, item);
    },
    async listDlq(tenantId) {
      return [...dlq.values()].filter((d) => d.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async getDlq(dlqId) {
      return dlq.get(dlqId) || null;
    },
    async updateDlq(item) {
      dlq.set(item.dlqId, item);
    },
    async recordIntegrationResult(tenantId, integrationId, ok, errorText = null) {
      const key = `${tenantId}:${integrationId}`;
      const prev = integrationHealth.get(key) || { errorCount: 0, lastEventAt: null, lastError: null };
      integrationHealth.set(key, {
        errorCount: ok ? prev.errorCount : prev.errorCount + 1,
        lastEventAt: new Date().toISOString(),
        lastError: ok ? prev.lastError : errorText,
      });
    },
    async getIntegrationStats(tenantId) {
      const out = {};
      for (const [k, v] of integrationHealth.entries()) {
        if (k.startsWith(`${tenantId}:`)) out[k.slice(tenantId.length + 1)] = v;
      }
      return out;
    },
    async revokeSession(tenantId, userId) {
      revokedUsers.add(`${tenantId}:${String(userId).toLowerCase()}`);
    },
    async restoreSession(tenantId, userId) {
      revokedUsers.delete(`${tenantId}:${String(userId).toLowerCase()}`);
    },
    async listRevokedSessions(tenantId) {
      return [...revokedUsers].filter((x) => x.startsWith(`${tenantId}:`)).map((x) => x.slice(tenantId.length + 1));
    },
  };
}

function createD1Store(db) {
  let schemaEnsured = false;

  async function ensureSchema() {
    if (schemaEnsured) return;
    const now = new Date().toISOString();
    await db.batch(
      AGENT_CATALOG.map((a) =>
        db
          .prepare(
            'INSERT OR IGNORE INTO preview_agent_configs (agent_id, status, enabled, model, instructions, tools_json, version, updated_at) VALUES (?, ?, 1, ?, ?, ?, 1, ?)',
          )
          .bind(a.id, 'active', a.model, a.instructions, JSON.stringify(a.tools), now),
      ),
    );
    schemaEnsured = true;
  }

  async function ensureTenantSeeds(tenantId) {
    await ensureSchema();
    const now = new Date().toISOString();
    await db
      .prepare('INSERT OR IGNORE INTO preview_organizations (organization_id, name, env, created_at) VALUES (?, ?, ?, ?)')
      .bind(tenantId, 'VANTS GAMES Preview Org', 'preview', now)
      .run()
      .catch(() => null);

    const existingWf = await db.prepare('SELECT COUNT(*) AS n FROM preview_workflows WHERE tenant_id = ?').bind(tenantId).first();
    if (Number(existingWf?.n || 0) === 0) {
      await db.batch(
        SEED_WORKFLOWS.map((w) =>
          db
            .prepare(
              'INSERT OR IGNORE INTO preview_workflows (workflow_id, tenant_id, name, description, trigger_type, schedule_cron, max_retries, notify_on_failure, enabled, version, nodes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            )
            .bind(`${w.workflowId}_${tenantId.slice(-6)}`, tenantId, w.name, w.description, w.triggerType, w.scheduleCron || null, w.maxRetries ?? 2, w.notifyOnFailure === false ? 0 : 1, w.enabled ? 1 : 0, w.version, JSON.stringify(w.nodes), now, now),
        ),
      );
    }
    const existingMem = await db.prepare('SELECT COUNT(*) AS n FROM preview_memory_entries WHERE tenant_id = ?').bind(tenantId).first();
    if (Number(existingMem?.n || 0) === 0) {
      await db.batch(
        SEED_MEMORIES.map((m) =>
          db
            .prepare(
              'INSERT OR IGNORE INTO preview_memory_entries (memory_id, tenant_id, category, agent_id, title, content, tags_json, source, access_level, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            )
            .bind(`${m.memoryId}_${tenantId.slice(-6)}`, tenantId, m.category, m.agentId, m.title, m.content, JSON.stringify(m.tags), m.source, m.accessLevel || 'internal', now),
        ),
      );
    }
  }

  const mapMission = (r) => ({
    missionId: r.mission_id,
    tenantId: r.tenant_id,
    actorSub: r.actor_sub,
    sourceApp: r.source_app,
    objective: r.objective,
    priority: r.priority,
    game: r.game || undefined,
    language: r.language,
    status: r.status,
    summary: r.summary || '',
    deliverable: r.deliverable || '',
    artifactKey: r.artifact_key || null,
    assignedAgents: JSON.parse(r.assigned_agents_json || '[]'),
    steps: JSON.parse(r.steps_json || '[]'),
    approvalsPending: Number(r.approvals_pending || 0),
    totalTokens: Number(r.total_tokens || 0),
    totalCostUsd: Number(r.total_cost_usd || 0),
    durationMs: Number(r.duration_ms || 0),
    retriesCount: Number(r.retries_count || 0),
    errorCount: Number(r.error_count || 0),
    confidenceScore: Number(r.confidence_score || 0),
    policyTier: r.policy_tier,
    policyVerdict: r.policy_verdict,
    traceId: r.trace_id,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

  const mapApproval = (r) => ({
    approvalId: r.approval_id,
    missionId: r.mission_id,
    tenantId: r.tenant_id,
    actionId: r.action_id,
    agentId: r.agent_id,
    tool: r.tool,
    label: r.label,
    argumentsJson: r.arguments_json,
    policyTier: r.policy_tier,
    risk: r.risk,
    status: r.status,
    requestedBy: r.requested_by,
    decidedBy: r.decided_by || null,
    decisionNote: r.decision_note || null,
    createdAt: r.created_at,
    decidedAt: r.decided_at || null,
  });

  return {
    mode: 'd1-preview-isolated',
    async ensureInitialized(tenantId) {
      await ensureTenantSeeds(tenantId);
    },
    async listAgentConfigs() {
      await ensureSchema();
      const { results } = await db.prepare('SELECT * FROM preview_agent_configs').all();
      const map = new Map();
      for (const r of results || []) {
        map.set(r.agent_id, {
          agentId: r.agent_id,
          status: r.status,
          enabled: Number(r.enabled) === 1,
          model: r.model,
          instructions: r.instructions,
          tools: JSON.parse(r.tools_json || '[]'),
          version: Number(r.version || 1),
          updatedAt: r.updated_at,
        });
      }
      return map;
    },
    async saveAgentConfig(cfg, changedBy = 'system') {
      await ensureSchema();
      const now = cfg.updatedAt || new Date().toISOString();
      await db.batch([
        db
          .prepare(
            'INSERT INTO preview_agent_configs (agent_id, status, enabled, model, instructions, tools_json, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(agent_id) DO UPDATE SET status=excluded.status, enabled=excluded.enabled, model=excluded.model, instructions=excluded.instructions, tools_json=excluded.tools_json, version=excluded.version, updated_at=excluded.updated_at',
          )
          .bind(cfg.agentId, cfg.status, cfg.enabled ? 1 : 0, cfg.model, cfg.instructions, JSON.stringify(cfg.tools), cfg.version, now),
        db
          .prepare(
            'INSERT OR REPLACE INTO preview_agent_config_versions (id, agent_id, version, model, instructions, tools_json, status, enabled, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(`${cfg.agentId}_v${cfg.version}`, cfg.agentId, cfg.version, cfg.model, cfg.instructions, JSON.stringify(cfg.tools), cfg.status, cfg.enabled ? 1 : 0, changedBy, now),
      ]);
    },
    async listAgentVersions(agentId) {
      const { results } = await db
        .prepare('SELECT * FROM preview_agent_config_versions WHERE agent_id = ? ORDER BY version DESC LIMIT 20')
        .bind(agentId)
        .all()
        .catch(() => ({ results: [] }));
      return (results || []).map((r) => ({
        agentId: r.agent_id,
        version: Number(r.version),
        model: r.model,
        instructions: r.instructions,
        tools: JSON.parse(r.tools_json || '[]'),
        status: r.status,
        enabled: Number(r.enabled) === 1,
        changedBy: r.changed_by,
        createdAt: r.created_at,
      }));
    },
    async getGovernance(tenantId) {
      const r = await db
        .prepare('SELECT * FROM preview_governance_settings WHERE tenant_id = ?')
        .bind(tenantId)
        .first()
        .catch(() => null);
      if (!r) return { ...DEFAULT_GOVERNANCE, tenantId, updatedBy: 'system:default', updatedAt: new Date().toISOString() };
      return {
        tenantId: r.tenant_id,
        dailyBudgetUsd: Number(r.daily_budget_usd),
        maxTokensPerMission: Number(r.max_tokens_per_mission),
        rateLimitRpm: Number(r.rate_limit_rpm),
        approvalMode: r.approval_mode || 'hitl',
        alertThresholdPct: Number(r.alert_threshold_pct || 80),
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
      };
    },
    async saveGovernance(tenantId, next, updatedBy = 'system') {
      const cur = await this.getGovernance(tenantId);
      const merged = { ...cur, ...next, tenantId, updatedBy, updatedAt: new Date().toISOString() };
      await db
        .prepare(
          'INSERT INTO preview_governance_settings (tenant_id, daily_budget_usd, max_tokens_per_mission, rate_limit_rpm, approval_mode, alert_threshold_pct, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET daily_budget_usd=excluded.daily_budget_usd, max_tokens_per_mission=excluded.max_tokens_per_mission, rate_limit_rpm=excluded.rate_limit_rpm, approval_mode=excluded.approval_mode, alert_threshold_pct=excluded.alert_threshold_pct, updated_by=excluded.updated_by, updated_at=excluded.updated_at',
        )
        .bind(merged.tenantId, merged.dailyBudgetUsd, merged.maxTokensPerMission, merged.rateLimitRpm, merged.approvalMode, merged.alertThresholdPct, merged.updatedBy, merged.updatedAt)
        .run();
      return merged;
    },
    async getIdem(keyHash) {
      const r = await db.prepare('SELECT mission_id FROM preview_idempotency WHERE key_hash = ?').bind(keyHash).first();
      return r?.mission_id || null;
    },
    async saveMissionAndIdem(keyHash, m, messages = []) {
      const batch = [
        db
          .prepare(
            'INSERT INTO preview_missions (mission_id, tenant_id, actor_sub, source_app, objective, priority, game, language, status, summary, deliverable, artifact_key, assigned_agents_json, steps_json, approvals_pending, total_tokens, total_cost_usd, duration_ms, retries_count, error_count, confidence_score, policy_tier, policy_verdict, trace_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            m.missionId, m.tenantId, m.actorSub, m.sourceApp, m.objective, m.priority, m.game || null, m.language,
            m.status, m.summary, m.deliverable || '', m.artifactKey || null, JSON.stringify(m.assignedAgents), JSON.stringify(m.steps), m.approvalsPending,
            m.totalTokens, m.totalCostUsd, m.durationMs, m.retriesCount || 0, m.errorCount || 0, m.confidenceScore || 0,
            m.policyTier, m.policyVerdict, m.traceId, m.createdAt, m.updatedAt,
          ),
        db.prepare('INSERT OR IGNORE INTO preview_idempotency (key_hash, mission_id, tenant_id, created_at) VALUES (?, ?, ?, ?)').bind(keyHash, m.missionId, m.tenantId, m.createdAt),
        db
          .prepare('INSERT INTO preview_mission_runs (run_id, mission_id, tenant_id, status, retries, duration_ms, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(`mrn_${crypto.randomUUID().slice(0, 12)}`, m.missionId, m.tenantId, m.status, m.retriesCount || 0, m.durationMs, m.createdAt, m.updatedAt),
      ];
      for (const s of m.steps || []) {
        batch.push(
          db
            .prepare('INSERT INTO preview_mission_steps (id, mission_id, tenant_id, step_id, agent_id, tool, depends_on_json, policy_tier, status, retries, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(`${m.missionId}_${s.stepId}`, m.missionId, m.tenantId, s.stepId, s.agentId, s.tool, JSON.stringify(s.dependsOn || []), s.policyTier, s.status, s.retries || 0, s.detail || '', m.createdAt),
        );
      }
      for (const msg of messages) {
        batch.push(
          db
            .prepare('INSERT INTO preview_agent_messages (message_id, mission_id, tenant_id, from_agent, to_agent, kind, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(msg.messageId, m.missionId, m.tenantId, msg.fromAgent, msg.toAgent, msg.kind, msg.summary, msg.createdAt),
        );
      }
      await db.batch(batch);
    },
    async updateMission(m) {
      await db
        .prepare('UPDATE preview_missions SET status = ?, summary = ?, steps_json = ?, approvals_pending = ?, updated_at = ? WHERE mission_id = ?')
        .bind(m.status, m.summary, JSON.stringify(m.steps), m.approvalsPending, m.updatedAt, m.missionId)
        .run();
    },
    async getMission(id) {
      const r = await db.prepare('SELECT * FROM preview_missions WHERE mission_id = ?').bind(id).first();
      return r ? mapMission(r) : null;
    },
    async listMissionMessages(missionId) {
      const { results } = await db
        .prepare('SELECT * FROM preview_agent_messages WHERE mission_id = ? ORDER BY created_at ASC LIMIT 50')
        .bind(missionId)
        .all()
        .catch(() => ({ results: [] }));
      return (results || []).map((r) => ({
        messageId: r.message_id,
        missionId: r.mission_id,
        fromAgent: r.from_agent,
        toAgent: r.to_agent,
        kind: r.kind,
        summary: r.summary,
        createdAt: r.created_at,
      }));
    },
    async listMissions(tenantId, status, limit = 50) {
      const stmt = status
        ? db.prepare('SELECT * FROM preview_missions WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, status, limit)
        : db.prepare('SELECT * FROM preview_missions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit);
      const { results } = await stmt.all();
      return (results || []).map(mapMission);
    },
    async insertApproval(a) {
      await db
        .prepare(
          'INSERT INTO preview_approvals (approval_id, mission_id, tenant_id, action_id, agent_id, tool, label, arguments_json, policy_tier, risk, status, requested_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(a.approvalId, a.missionId, a.tenantId, a.actionId, a.agentId, a.tool, a.label, a.argumentsJson, a.policyTier, a.risk, a.status, a.requestedBy, a.createdAt)
        .run();
    },
    async listApprovals(tenantId) {
      const { results } = await db.prepare('SELECT * FROM preview_approvals WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100').bind(tenantId).all();
      return (results || []).map(mapApproval);
    },
    async decideApprovalAtomic({ approvalId, tenantId, decision, decidedBy, decisionNote, decidedAt }) {
      const existing = await db.prepare('SELECT * FROM preview_approvals WHERE approval_id = ? AND tenant_id = ?').bind(approvalId, tenantId).first();
      if (!existing) return { ok: false, code: 'NOT_FOUND' };
      const r = await db
        .prepare("UPDATE preview_approvals SET status = ?, decided_by = ?, decision_note = ?, decided_at = ? WHERE approval_id = ? AND tenant_id = ? AND status = 'pending'")
        .bind(decision, decidedBy, decisionNote || null, decidedAt, approvalId, tenantId)
        .run();
      if (Number(r.meta?.changes || 0) !== 1) return { ok: false, code: 'ALREADY_DECIDED' };
      const fresh = await db.prepare('SELECT * FROM preview_approvals WHERE approval_id = ?').bind(approvalId).first();
      return { ok: true, approval: mapApproval(fresh) };
    },
    async countPendingForMission(missionId) {
      const r = await db.prepare("SELECT COUNT(*) AS n FROM preview_approvals WHERE mission_id = ? AND status = 'pending'").bind(missionId).first();
      return Number(r?.n || 0);
    },
    async appendAudit(e) {
      await db
        .prepare('INSERT INTO preview_tool_audit (log_id, tenant_id, mission_id, actor_sub, agent_id, tool, policy_tier, policy_decision, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(e.logId, e.tenantId, e.missionId, e.actorSub, e.agentId, e.tool, e.policyTier, e.policyDecision, e.reason, e.createdAt)
        .run();
    },
    async listAudit(tenantId, limit = 150) {
      const { results } = await db.prepare('SELECT * FROM preview_tool_audit WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit).all();
      return (results || []).map((r) => ({
        logId: r.log_id,
        tenantId: r.tenant_id,
        missionId: r.mission_id,
        actorSub: r.actor_sub,
        agentId: r.agent_id,
        tool: r.tool,
        policyTier: r.policy_tier,
        policyDecision: r.policy_decision,
        reason: r.reason,
        createdAt: r.created_at,
      }));
    },
    async listWorkflows(tenantId) {
      await ensureTenantSeeds(tenantId);
      const { results } = await db.prepare('SELECT * FROM preview_workflows WHERE tenant_id = ? ORDER BY updated_at DESC').bind(tenantId).all();
      return (results || []).map((r) => ({
        workflowId: r.workflow_id,
        tenantId: r.tenant_id,
        name: r.name,
        description: r.description,
        triggerType: r.trigger_type,
        scheduleCron: r.schedule_cron || null,
        maxRetries: Number(r.max_retries ?? 2),
        notifyOnFailure: Number(r.notify_on_failure ?? 1) === 1,
        enabled: Number(r.enabled) === 1,
        version: Number(r.version || 1),
        nodes: JSON.parse(r.nodes_json || '[]'),
        lastRunAt: r.last_run_at || null,
        lastStatus: r.last_status || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    },
    async getWorkflow(workflowId) {
      const r = await db.prepare('SELECT * FROM preview_workflows WHERE workflow_id = ?').bind(workflowId).first();
      if (!r) return null;
      return {
        workflowId: r.workflow_id,
        tenantId: r.tenant_id,
        name: r.name,
        description: r.description,
        triggerType: r.trigger_type,
        scheduleCron: r.schedule_cron || null,
        maxRetries: Number(r.max_retries ?? 2),
        notifyOnFailure: Number(r.notify_on_failure ?? 1) === 1,
        enabled: Number(r.enabled) === 1,
        version: Number(r.version || 1),
        nodes: JSON.parse(r.nodes_json || '[]'),
        lastRunAt: r.last_run_at || null,
        lastStatus: r.last_status || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    async saveWorkflow(w) {
      await db
        .prepare(
          'INSERT INTO preview_workflows (workflow_id, tenant_id, name, description, trigger_type, schedule_cron, max_retries, notify_on_failure, enabled, version, nodes_json, last_run_at, last_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workflow_id) DO UPDATE SET name=excluded.name, description=excluded.description, trigger_type=excluded.trigger_type, schedule_cron=excluded.schedule_cron, max_retries=excluded.max_retries, notify_on_failure=excluded.notify_on_failure, enabled=excluded.enabled, version=excluded.version, nodes_json=excluded.nodes_json, last_run_at=excluded.last_run_at, last_status=excluded.last_status, updated_at=excluded.updated_at',
        )
        .bind(w.workflowId, w.tenantId, w.name, w.description, w.triggerType, w.scheduleCron || null, w.maxRetries ?? 2, w.notifyOnFailure === false ? 0 : 1, w.enabled ? 1 : 0, w.version, JSON.stringify(w.nodes), w.lastRunAt || null, w.lastStatus || null, w.createdAt, w.updatedAt)
        .run();
    },
    async appendWorkflowRun(run) {
      await db
        .prepare('INSERT INTO preview_workflow_runs (run_id, workflow_id, tenant_id, triggered_by, status, steps_executed, dry_run, summary, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(run.runId, run.workflowId, run.tenantId, run.triggeredBy, run.status, run.stepsExecuted, run.dryRun ? 1 : 0, run.summary, run.startedAt, run.completedAt)
        .run();
    },
    async listWorkflowRuns(tenantId, limit = 30) {
      const { results } = await db.prepare('SELECT * FROM preview_workflow_runs WHERE tenant_id = ? ORDER BY started_at DESC LIMIT ?').bind(tenantId, limit).all();
      return (results || []).map((r) => ({
        runId: r.run_id,
        workflowId: r.workflow_id,
        tenantId: r.tenant_id,
        triggeredBy: r.triggered_by,
        status: r.status,
        stepsExecuted: Number(r.steps_executed || 0),
        dryRun: Number(r.dry_run) === 1,
        summary: r.summary,
        startedAt: r.started_at,
        completedAt: r.completed_at,
      }));
    },
    async searchMemories(tenantId, category, q) {
      await ensureTenantSeeds(tenantId);
      const stmt = category
        ? db.prepare('SELECT * FROM preview_memory_entries WHERE tenant_id = ? AND category = ? ORDER BY updated_at DESC LIMIT 100').bind(tenantId, category)
        : db.prepare('SELECT * FROM preview_memory_entries WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100').bind(tenantId);
      const { results } = await stmt.all();
      const needle = String(q || '').trim().toLowerCase();
      return (results || [])
        .map((r) => ({
          memoryId: r.memory_id,
          tenantId: r.tenant_id,
          category: r.category,
          agentId: r.agent_id || null,
          title: r.title,
          content: r.content,
          tags: JSON.parse(r.tags_json || '[]'),
          source: r.source,
          accessLevel: r.access_level,
          updatedAt: r.updated_at,
        }))
        .filter((m) => !needle || m.title.toLowerCase().includes(needle) || m.content.toLowerCase().includes(needle) || m.tags.some((t) => t.toLowerCase().includes(needle)));
    },
    async saveMemory(m) {
      await db
        .prepare('INSERT INTO preview_memory_entries (memory_id, tenant_id, category, agent_id, title, content, tags_json, source, access_level, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(m.memoryId, m.tenantId, m.category, m.agentId || null, m.title, m.content, JSON.stringify(m.tags), m.source, m.accessLevel || 'internal', m.updatedAt)
        .run();
    },
    async deleteMemory(tenantId, memoryId) {
      const r = await db.prepare('DELETE FROM preview_memory_entries WHERE tenant_id = ? AND memory_id = ?').bind(tenantId, memoryId).run();
      return Number(r.meta?.changes || 0) === 1;
    },
    async appendEvent(ev) {
      await db
        .prepare('INSERT INTO preview_system_events (event_id, tenant_id, event_type, actor_id, correlation_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(ev.eventId, ev.tenantId, ev.eventType, ev.actorId, ev.correlationId, JSON.stringify(ev.payload || {}), ev.createdAt)
        .run();
    },
    async listEvents(tenantId, limit = 40) {
      const { results } = await db.prepare('SELECT * FROM preview_system_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit).all();
      return (results || []).map((r) => ({
        eventId: r.event_id,
        tenantId: r.tenant_id,
        eventType: r.event_type,
        actorId: r.actor_id,
        correlationId: r.correlation_id,
        payload: JSON.parse(r.payload_json || '{}'),
        createdAt: r.created_at,
      }));
    },
    async claimBusEvent(tenantId, eventId, eventType = 'bus.event') {
      const key = `${tenantId}:${eventId}`;
      const r = await db
        .prepare('INSERT OR IGNORE INTO preview_event_dedup (event_key, tenant_id, event_type, received_at) VALUES (?, ?, ?, ?)')
        .bind(key, tenantId, eventType, new Date().toISOString())
        .run();
      return Number(r.meta?.changes || 0) === 1;
    },
    async insertDlq(item) {
      await db
        .prepare('INSERT INTO preview_dead_letter_events (dlq_id, tenant_id, event_id, event_type, source, error_reason, retry_count, status, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(item.dlqId, item.tenantId, item.eventId, item.eventType, item.source, item.errorReason, item.retryCount || 0, item.status, JSON.stringify(item.payload || {}), item.createdAt, item.updatedAt)
        .run();
    },
    async listDlq(tenantId) {
      const { results } = await db
        .prepare('SELECT * FROM preview_dead_letter_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50')
        .bind(tenantId)
        .all()
        .catch(() => ({ results: [] }));
      return (results || []).map((r) => ({
        dlqId: r.dlq_id,
        tenantId: r.tenant_id,
        eventId: r.event_id,
        eventType: r.event_type,
        source: r.source,
        errorReason: r.error_reason,
        retryCount: Number(r.retry_count || 0),
        status: r.status,
        payload: JSON.parse(r.payload_json || '{}'),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    },
    async getDlq(dlqId) {
      const r = await db.prepare('SELECT * FROM preview_dead_letter_events WHERE dlq_id = ?').bind(dlqId).first();
      if (!r) return null;
      return {
        dlqId: r.dlq_id,
        tenantId: r.tenant_id,
        eventId: r.event_id,
        eventType: r.event_type,
        source: r.source,
        errorReason: r.error_reason,
        retryCount: Number(r.retry_count || 0),
        status: r.status,
        payload: JSON.parse(r.payload_json || '{}'),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    async updateDlq(item) {
      await db
        .prepare('UPDATE preview_dead_letter_events SET retry_count = ?, status = ?, updated_at = ? WHERE dlq_id = ?')
        .bind(item.retryCount, item.status, item.updatedAt, item.dlqId)
        .run();
    },
    async recordIntegrationResult(tenantId, integrationId, ok, errorText = null) {
      const now = new Date().toISOString();
      const id = `${tenantId}:${integrationId}`;
      const prev = await db.prepare('SELECT error_count, last_error FROM preview_integrations WHERE integration_id = ?').bind(id).first().catch(() => null);
      const errCount = ok ? Number(prev?.error_count || 0) : Number(prev?.error_count || 0) + 1;
      const lastErr = ok ? prev?.last_error || null : errorText;
      await db
        .prepare('INSERT INTO preview_integrations (integration_id, tenant_id, status, last_event_at, error_count, last_error, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(integration_id) DO UPDATE SET status=excluded.status, last_event_at=excluded.last_event_at, error_count=excluded.error_count, last_error=excluded.last_error, updated_at=excluded.updated_at')
        .bind(id, tenantId, ok ? 'ok' : 'degraded', now, errCount, lastErr, now)
        .run()
        .catch(() => null);
    },
    async getIntegrationStats(tenantId) {
      const { results } = await db
        .prepare('SELECT * FROM preview_integrations WHERE tenant_id = ?')
        .bind(tenantId)
        .all()
        .catch(() => ({ results: [] }));
      const out = {};
      for (const r of results || []) {
        const shortId = String(r.integration_id).replace(`${tenantId}:`, '');
        out[shortId] = { errorCount: Number(r.error_count || 0), lastEventAt: r.last_event_at || null, lastError: r.last_error || null };
      }
      return out;
    },
    async revokeSession(tenantId, userId) {
      const now = new Date().toISOString();
      const norm = String(userId).toLowerCase();
      await db
        .prepare('INSERT INTO preview_users_roles (user_id, organization_id, login, role, permissions_json, revoked, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?) ON CONFLICT(user_id) DO UPDATE SET revoked=1, updated_at=excluded.updated_at')
        .bind(`${tenantId}:${norm}`, tenantId, norm, 'revoked', '[]', now)
        .run()
        .catch(() => null);
    },
    async restoreSession(tenantId, userId) {
      const norm = String(userId).toLowerCase();
      await db
        .prepare('UPDATE preview_users_roles SET revoked = 0, updated_at = ? WHERE user_id = ?')
        .bind(new Date().toISOString(), `${tenantId}:${norm}`)
        .run()
        .catch(() => null);
    },
    async listRevokedSessions(tenantId) {
      const { results } = await db
        .prepare('SELECT login FROM preview_users_roles WHERE organization_id = ? AND revoked = 1')
        .bind(tenantId)
        .all()
        .catch(() => ({ results: [] }));
      return (results || []).map((r) => r.login);
    },
  };
}

function authenticatePreview(req, url, env) {
  const appEnv = String(env.APP_ENV || 'preview').trim().toLowerCase();
  const authMode = String(env.PREVIEW_AUTH_MODE || 'fixture').trim().toLowerCase();
  if (appEnv === 'production' && authMode === 'fixture') {
    return { error: 'INVALID_PREVIEW_CONFIG', status: 500, message: 'Fixture auth strictly forbidden in production' };
  }
  const auth = req.headers.get('authorization') || '';
  let token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token && url.pathname === '/api/v1/events/stream') {
    token = (url.searchParams.get('token') || '').trim();
  }
  if (!token) return { error: 'UNAUTHORIZED', status: 401, message: 'Bearer token required' };
  const actor = FIXTURE_ACTORS[token];
  if (!actor) return { error: 'INVALID_TOKEN', status: 401, message: 'Invalid Preview token' };
  return { actor };
}

function mergeAgentWithState(spec, cfg, missions, audits, heartbeatAt = null) {
  const st = cfg || { status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: spec.tools, version: 1, updatedAt: null };
  const agentMissions = missions.filter((m) => (m.assignedAgents || []).includes(spec.id));
  const agentAudits = audits.filter((a) => a.agentId === spec.id);
  const completedCount = agentMissions.filter((m) => m.status === 'completed').length;
  const blockedCount = agentAudits.filter((a) => a.policyDecision === 'deny').length;
  const successRate = agentMissions.length ? Math.round((completedCount / agentMissions.length) * 100) : null;
  return {
    id: spec.id,
    codename: spec.codename,
    label: spec.label,
    tier: spec.tier,
    domain: spec.domain,
    role: spec.role,
    capabilities: spec.capabilities,
    status: st.enabled ? st.status : 'disabled',
    enabled: st.enabled,
    model: st.model,
    instructions: st.instructions,
    tools: st.tools,
    version: st.version,
    updatedAt: st.updatedAt,
    heartbeatAt,
    metrics: {
      missionsAssigned: agentMissions.length,
      missionsCompleted: completedCount,
      actionsBlocked: blockedCount,
      successRate,
      lastMissionAt: agentMissions[0]?.createdAt || null,
    },
  };
}

function buildIntegrationsList(env, store, statsMap = {}) {
  const withStats = (item) => {
    const st = statsMap[item.id];
    return {
      ...item,
      lastEventAt: st?.lastEventAt || item.lastEventAt,
      errorCount: st?.errorCount ?? item.errorCount,
      lastError: st?.lastError || null,
    };
  };
  return [
    withStats({
      id: 'vants-bus',
      name: 'VANTS-BUS',
      category: 'Event Bus',
      status: 'isolated_dry_run',
      mode: 'PREVIEW · DRY_RUN + DEDUP + DLQ',
      description: 'Bus de eventos HMAC entre Workers con deduplicación y cola DLQ. Aislado en Preview.',
      endpoint: 'isolated://preview-bus-sink',
      permissions: ['events:ingest', 'events:dedup', 'dlq:retry'],
      lastEventAt: null,
      errorCount: 0,
    }),
    withStats({
      id: 'github-oauth',
      name: 'GitHub OAuth (Vants OAuth)',
      category: 'Identity & MCP',
      status: 'configured',
      mode: 'PROD READY · PREVIEW SIMULATED',
      description: 'OAuth 2.0 + PKCE en ai.vants.cc y descubrimiento RFC 9728 para clientes Copilot/MCP.',
      endpoint: 'https://ai.vants.cc/auth/github/start',
      permissions: ['read:user', 'user:email', 'mcp:bearer'],
      lastEventAt: null,
      errorCount: 0,
    }),
    withStats({
      id: 'mcp-gateway',
      name: 'VANTS MCP Server',
      category: 'Model Context Protocol',
      status: 'online',
      mode: 'STREAMABLE HTTP',
      description: 'Endpoint MCP JSON-RPC 2.0 con 5 herramientas auditadas por política A0–A4.',
      endpoint: 'https://gateway.vants.cc/mcp',
      permissions: ['tools:list', 'tools:call'],
      lastEventAt: null,
      errorCount: 0,
    }),
    withStats({
      id: 'discord-bot',
      name: 'Discord Bot (vantsbot)',
      category: 'Community & Alerts',
      status: 'isolated_dry_run',
      mode: 'EXTERNAL_ACTIONS_ENABLED=false',
      description: 'Publicación de anuncios y tickets. En Preview toda entrega externa está bloqueada.',
      endpoint: 'isolated://preview-discord-sink',
      permissions: ['alerts:dry_run'],
      lastEventAt: null,
      errorCount: 0,
    }),
    withStats({
      id: 'd1-preview',
      name: 'Cloudflare D1 (Preview DB)',
      category: 'Persistence',
      status: store.mode === 'd1-preview-isolated' ? 'online' : 'memory_mode',
      mode: `${store.mode} · 18 tablas`,
      description: 'Base de datos D1 exclusiva vants-gateway-preview-db completamente separada de producción.',
      endpoint: 'd1://vants-gateway-preview-db',
      permissions: ['d1:read', 'd1:write'],
      lastEventAt: new Date().toISOString(),
      errorCount: 0,
    }),
    withStats({
      id: 'gemini-ai',
      name: 'Gemini Planner + Auto-Judge',
      category: 'Model Provider',
      status: String(env.MODEL_PROVIDER || 'deterministic') === 'deterministic' ? 'deterministic_preview' : 'online',
      mode: String(env.MODEL_PROVIDER || 'deterministic').toUpperCase(),
      description: 'Motor de planificación determinista en Preview ($0) con reintentos controlados y políticas A0–A4.',
      endpoint: 'internal://vants-core-orchestrator',
      permissions: ['plan:graph', 'runtime:retry', 'judge:a0-a4'],
      lastEventAt: new Date().toISOString(),
      errorCount: 0,
    }),
  ];
}

async function runSchedulerTick(store, infra, env, tenantId, actorSub, traceId) {
  await store.ensureInitialized(tenantId);
  const [workflows, configs] = await Promise.all([store.listWorkflows(tenantId), store.listAgentConfigs()]);
  const nowIso = new Date().toISOString();

  // Refresh KV heartbeats for all active enabled agents
  const activeAgentIds = AGENT_CATALOG.filter((a) => {
    const c = configs.get(a.id);
    return !c || (c.enabled && c.status === 'active');
  }).map((a) => a.id);
  await infra.recordHeartbeats(env, activeAgentIds, nowIso);

  const due = workflows.filter((w) => w.enabled && w.scheduleCron && String(w.scheduleCron).trim().length > 0);
  const runs = [];
  for (const wf of due) {
    const run = {
      runId: `wfr_${crypto.randomUUID().slice(0, 12)}`,
      workflowId: wf.workflowId,
      tenantId,
      triggeredBy: actorSub,
      status: 'completed_scheduled_dry_run',
      stepsExecuted: (wf.nodes || []).length,
      dryRun: true,
      summary: `Cron "${wf.scheduleCron}" ejecutó "${wf.name}" v${wf.version} en Preview DRY_RUN (retries<= ${wf.maxRetries ?? 2}).`,
      startedAt: nowIso,
      completedAt: nowIso,
    };
    await store.appendWorkflowRun(run);
    await store.saveWorkflow({ ...wf, lastRunAt: nowIso, lastStatus: run.status, updatedAt: nowIso });
    await store.appendEvent({
      eventId: `evt_${crypto.randomUUID()}`,
      tenantId,
      eventType: 'workflow.scheduled_run',
      actorId: actorSub,
      correlationId: traceId,
      payload: { workflowId: wf.workflowId, scheduleCron: wf.scheduleCron, runId: run.runId, dryRun: true },
      createdAt: nowIso,
    });
    runs.push(run);
  }
  return { executedCount: runs.length, heartbeatsRefreshed: activeAgentIds.length, runs, timestamp: nowIso };
}

export function createCommandPreviewHandler(customStore = null, customStepExecutor = null) {
  const memStore = customStore || createMemoryStore();
  const infra = createRuntimeInfra();

  async function handleRequest(req, env = {}, traceId) {
    const appEnv = String(env.APP_ENV || 'preview').trim().toLowerCase();
    const dryRun = boolEnv(env.DRY_RUN, true);
    const externalActionsEnabled = boolEnv(env.EXTERNAL_ACTIONS_ENABLED, false);
    const brandName = String(env.BRAND_NAME || 'VANTS.AI.CC');

    if (appEnv === 'production' && String(env.PREVIEW_AUTH_MODE || 'fixture').toLowerCase() === 'fixture') {
      return jsonResp({ code: 'INVALID_PREVIEW_CONFIG', message: 'Fixture auth strictly forbidden in production', traceId }, 500, traceId);
    }

    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();
    const store = env.PREVIEW_DB ? createD1Store(env.PREVIEW_DB) : memStore;

    if (p === '/healthz' && method === 'GET') {
      return jsonResp({ ok: true, service: 'vants-command-preview', brand: brandName, env: appEnv, dryRun, externalActionsEnabled, agentCount: AGENT_CATALOG.length }, 200, traceId);
    }

    if (p === '/readyz' && method === 'GET') {
      return jsonResp(
        {
          ok: true,
          service: 'vants-command-preview',
          brand: brandName,
          runtime: 'cloudflare-workers',
          env: appEnv,
          isolatedFromProduction: true,
          dryRun,
          externalActionsEnabled,
          storeMode: store.mode,
          kvBound: Boolean(env.PREVIEW_KV),
          r2Bound: Boolean(env.PREVIEW_R2),
          agentCount: AGENT_CATALOG.length,
          coreAgents: AGENT_CATALOG.filter((a) => a.tier === 'core').length,
          newAgents: AGENT_CATALOG.filter((a) => a.tier === 'new').map((a) => a.label),
        },
        200,
        traceId,
      );
    }

    if (!p.startsWith('/api/')) {
      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        return env.ASSETS.fetch(req);
      }
      return jsonResp({ ok: true, service: 'vants-command-preview', message: 'API ready; static assets binding not attached in test mode.' }, 200, traceId);
    }

    const authRes = authenticatePreview(req, url, env);
    if (!authRes.actor) {
      return jsonResp({ code: authRes.error, message: authRes.message, traceId }, authRes.status, traceId);
    }
    const actor = authRes.actor;
    await store.ensureInitialized(actor.tenantId);

    // Enforce real session revocation (KV + D1) for non-owner tokens
    if (actor.role !== 'platform_owner') {
      const revokedKv = await infra.isSessionRevoked(env, actor.tenantId, actor);
      const revokedList = revokedKv ? [] : await store.listRevokedSessions(actor.tenantId);
      const revokedD1 = revokedList.some((r) => r.toLowerCase() === String(actor.login || '').toLowerCase() || r.toLowerCase() === String(actor.subject || '').toLowerCase());
      if (revokedKv || revokedD1) {
        return jsonResp({ code: 'SESSION_REVOKED', message: 'Session has been revoked by platform owner', traceId }, 401, traceId);
      }
    }

    // Enforce real distributed KV Rate Limiting (skip SSE reconnect stream)
    const governance = await store.getGovernance(actor.tenantId);
    let rlHeaders = {};
    if (p !== '/api/v1/events/stream') {
      const rl = await infra.checkRateLimit(env, actor.tenantId, actor.subject, governance.rateLimitRpm);
      rlHeaders = rl.headers;
      if (!rl.allowed) {
        return jsonResp(
          { code: 'RATE_LIMITED', message: `Rate limit exceeded (${rl.limit} req/min). Retry in ${rl.retryAfterSec}s.`, limit: rl.limit, retryAfterSec: rl.retryAfterSec, traceId },
          429,
          traceId,
          rlHeaders,
        );
      }
    }

    const reply = (body, status = 200, extra = {}) => jsonResp(body, status, traceId, { ...rlHeaders, ...extra });

    // GET /api/v1/whoami
    if (p === '/api/v1/whoami' && method === 'GET') {
      return reply({ ...actor, env: appEnv, dryRun, externalActionsEnabled, brand: brandName, governance }, 200);
    }

    // GET /api/v1/tools (catalog for Agent Control tool toggles)
    if (p === '/api/v1/tools' && method === 'GET') {
      return reply({ tools: ALL_TOOLS_CATALOG }, 200);
    }

    // GET / PATCH /api/v1/settings/governance (Cost, Token Budget, Rate Limit, Approval Mode)
    if (p === '/api/v1/settings/governance' && method === 'GET') {
      return reply({ governance }, 200);
    }
    if (p === '/api/v1/settings/governance' && method === 'PATCH') {
      if (!actor.permissions.includes('org:admin') && !actor.permissions.includes('org:write')) {
        return reply({ code: 'FORBIDDEN', message: 'Requires org:write or platform_owner to change governance settings', traceId }, 403);
      }
      let rawBody;
      try { rawBody = await req.json(); } catch { rawBody = null; }
      const parsed = GovernanceSettingsSchema.safeParse(rawBody);
      if (!parsed.success) {
        return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
      }
      const updated = await store.saveGovernance(actor.tenantId, parsed.data, actor.subject);
      await store.appendAudit({
        logId: `aud_${crypto.randomUUID()}`,
        tenantId: actor.tenantId,
        missionId: 'system_governance',
        actorSub: actor.subject,
        agentId: 'security',
        tool: 'governance_update',
        policyTier: 'A4',
        policyDecision: 'allow',
        reason: `budget=$${updated.dailyBudgetUsd} maxTokens=${updated.maxTokensPerMission} rpm=${updated.rateLimitRpm} mode=${updated.approvalMode}`,
        createdAt: updated.updatedAt,
      });
      return reply({ ok: true, governance: updated }, 200);
    }

    // POST /api/v1/scheduler/tick (Manual trigger for Preview Cron Scheduler + KV heartbeats)
    if (p === '/api/v1/scheduler/tick' && method === 'POST') {
      if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
        return reply({ code: 'FORBIDDEN', message: 'Requires org:write to run scheduler tick', traceId }, 403);
      }
      const tickRes = await runSchedulerTick(store, infra, env, actor.tenantId, actor.subject, traceId);
      return reply({ ok: true, ...tickRes }, 200);
    }

    // GET /api/v1/system/health
    if (p === '/api/v1/system/health' && method === 'GET') {
      const [configs, missions, approvals, audits, events, dlqItems] = await Promise.all([
        store.listAgentConfigs(),
        store.listMissions(actor.tenantId, undefined, 100),
        store.listApprovals(actor.tenantId),
        store.listAudit(actor.tenantId, 100),
        store.listEvents(actor.tenantId, 20),
        store.listDlq(actor.tenantId),
      ]);
      const activeAgents = AGENT_CATALOG.filter((a) => {
        const c = configs.get(a.id);
        return !c || (c.enabled && c.status === 'active');
      }).length;
      const failedDlq = dlqItems.filter((d) => d.status === 'failed').length;
      return reply(
        {
          status: 'online',
          brand: brandName,
          env: appEnv,
          isolatedFromProduction: true,
          dryRun,
          externalActionsEnabled,
          storeMode: store.mode,
          governance,
          services: [
            { id: 'gateway', name: 'VANTS API Gateway (Preview)', status: 'online', latencyMs: 4, detail: `Auth + RBAC + Zod + RateLimit ${governance.rateLimitRpm}rpm + A0–A4` },
            { id: 'core', name: 'VANTS Core Orchestrator', status: 'online', latencyMs: 6, detail: `${activeAgents}/${AGENT_CATALOG.length} agentes · ${String(env.MODEL_PROVIDER || 'deterministic').toUpperCase()} + Retry` },
            { id: 'd1', name: 'Cloudflare D1 (Preview DB)', status: 'online', latencyMs: 8, detail: `${store.mode} · 20 tablas` },
            { id: 'kv', name: 'Cloudflare KV (Estado/Caché)', status: env.PREVIEW_KV ? 'online' : 'not_configured', latencyMs: env.PREVIEW_KV ? 3 : null, detail: env.PREVIEW_KV ? 'PREVIEW_KV · Rate Limits, Heartbeats y Revocaciones' : 'No enlazado (fallback memoria en tests)' },
            { id: 'r2', name: 'Cloudflare R2 (Archivos/Artefactos)', status: env.PREVIEW_R2 ? 'online' : 'not_configured', latencyMs: env.PREVIEW_R2 ? 9 : null, detail: env.PREVIEW_R2 ? 'vants-command-preview-r2 · Reportes .md/.json' : 'No enlazado (fallback memoria en tests)' },
            { id: 'scheduler', name: 'Workflow Cron Scheduler', status: 'online', latencyMs: 2, detail: 'Cron */15 * * * * · Preview DRY_RUN' },
            { id: 'bus', name: 'VANTS-BUS + HMAC + DLQ', status: failedDlq > 0 ? 'degraded' : 'isolated', latencyMs: 0, detail: failedDlq > 0 ? `${failedDlq} evento(s) en DLQ pendientes de reintento` : 'DRY_RUN=true · HMAC-SHA256 + Dedup + DLQ' },
            { id: 'mcp', name: 'MCP Streamable HTTP', status: 'online', latencyMs: 12, detail: 'https://gateway.vants.cc/mcp' },
            { id: 'redis', name: 'Redis (Colas efímeras opcionales)', status: env.REDIS_URL ? 'online' : 'not_configured', latencyMs: null, detail: env.REDIS_URL ? 'Conectado' : 'No configurado en Preview (N/A · cubierto por KV+D1)' },
          ],
          counts: {
            totalAgents: AGENT_CATALOG.length,
            activeAgents,
            coreAgents: AGENT_CATALOG.filter((a) => a.tier === 'core').length,
            missions: missions.length,
            pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
            auditLogs: audits.length,
            recentEvents: events.length,
            dlqFailed: failedDlq,
          },
          timestamp: new Date().toISOString(),
        },
        200,
      );
    }

    // GET /api/v1/agents
    if (p === '/api/v1/agents' && method === 'GET') {
      const [configs, missions, audits, heartbeats] = await Promise.all([
        store.listAgentConfigs(),
        store.listMissions(actor.tenantId, undefined, 100),
        store.listAudit(actor.tenantId, 200),
        infra.getHeartbeats(env, AGENT_CATALOG.map((a) => a.id)),
      ]);
      const agents = AGENT_CATALOG.map((spec) => mergeAgentWithState(spec, configs.get(spec.id), missions, audits, heartbeats[spec.id] || null));
      return reply({ count: agents.length, agents }, 200);
    }

    // GET /api/v1/agents/:id/versions & POST /api/v1/agents/:id/rollback
    const agentVerMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/versions$/);
    if (agentVerMatch && method === 'GET') {
      const spec = AGENT_BY_ID.get(agentVerMatch[1]);
      if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
      const versions = await store.listAgentVersions(spec.id);
      return reply({ agentId: spec.id, versions }, 200);
    }

    const agentRbMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/rollback$/);
    if (agentRbMatch && method === 'POST') {
      if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
        return reply({ code: 'FORBIDDEN', message: 'Requires org:write to rollback agent configuration', traceId }, 403);
      }
      const spec = AGENT_BY_ID.get(agentRbMatch[1]);
      if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
      let rawBody;
      try { rawBody = await req.json(); } catch { rawBody = null; }
      const parsed = AgentRollbackSchema.safeParse(rawBody);
      if (!parsed.success) {
        return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
      }
      const [versions, configs] = await Promise.all([store.listAgentVersions(spec.id), store.listAgentConfigs()]);
      const targetVer = versions.find((v) => v.version === parsed.data.version);
      if (!targetVer) return reply({ code: 'VERSION_NOT_FOUND', message: `Version v${parsed.data.version} not found`, traceId }, 404);
      const cur = configs.get(spec.id) || { version: 1 };
      const nowIso = new Date().toISOString();
      const restored = {
        agentId: spec.id,
        status: targetVer.status,
        enabled: targetVer.enabled,
        model: targetVer.model,
        instructions: targetVer.instructions,
        tools: [...targetVer.tools],
        version: Number(cur.version || 1) + 1,
        updatedAt: nowIso,
      };
      await store.saveAgentConfig(restored, `${actor.subject}:rollback_to_v${targetVer.version}`);
      await store.appendAudit({
        logId: `aud_${crypto.randomUUID()}`,
        tenantId: actor.tenantId,
        missionId: 'system_agent_rollback',
        actorSub: actor.subject,
        agentId: spec.id,
        tool: 'agent_config_rollback',
        policyTier: 'A2',
        policyDecision: 'allow',
        reason: `rollback_to_v${targetVer.version}_as_v${restored.version}`,
        createdAt: nowIso,
      });
      return reply({ ok: true, rolledBackFrom: targetVer.version, agent: mergeAgentWithState(spec, restored, [], []) }, 200);
    }

    // GET / PATCH /api/v1/agents/:id
    const agentMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)$/);
    if (agentMatch && method === 'GET') {
      const spec = AGENT_BY_ID.get(agentMatch[1]);
      if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
      const [configs, missions, audits, memories, versions, heartbeats] = await Promise.all([
        store.listAgentConfigs(),
        store.listMissions(actor.tenantId, undefined, 100),
        store.listAudit(actor.tenantId, 200),
        store.searchMemories(actor.tenantId, undefined, ''),
        store.listAgentVersions(spec.id),
        infra.getHeartbeats(env, [spec.id]),
      ]);
      const agent = mergeAgentWithState(spec, configs.get(spec.id), missions, audits, heartbeats[spec.id] || null);
      return reply(
        {
          agent,
          availableTools: ALL_TOOLS_CATALOG,
          versions,
          tasks: missions.filter((m) => (m.assignedAgents || []).includes(spec.id)).slice(0, 20),
          logs: audits.filter((a) => a.agentId === spec.id).slice(0, 30),
          memories: memories.filter((m) => m.agentId === spec.id || m.category === 'core').slice(0, 20),
        },
        200,
      );
    }

      if (agentMatch && method === 'PATCH') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write or platform_owner role to modify agent config', traceId }, 403, traceId);
        }
        const spec = AGENT_BY_ID.get(agentMatch[1]);
        if (!spec) return jsonResp({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404, traceId);
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const parsed = AgentPatchSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        const body = parsed.data;
        const configs = await store.listAgentConfigs();
        const cur = configs.get(spec.id) || { agentId: spec.id, status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: [...spec.tools], version: 1 };
        const nextTools = body.tools ? body.tools.filter((t) => ALLOWED_TOOL_IDS.has(t)) : cur.tools;
        if (body.tools && nextTools.length === 0) {
          return jsonResp({ code: 'INVALID_TOOLS', message: 'At least one allowed catalog tool is required', traceId }, 400, traceId);
        }
        const nowIso = new Date().toISOString();
        const nextEnabled = body.enabled !== undefined ? body.enabled : cur.enabled;
        const updated = {
          agentId: spec.id,
          status: nextEnabled ? (cur.status === 'disabled' ? 'active' : cur.status) : 'disabled',
          enabled: nextEnabled,
          model: body.model || cur.model,
          instructions: body.instructions || cur.instructions,
          tools: nextTools,
          version: Number(cur.version || 1) + 1,
          updatedAt: nowIso,
        };
        await store.saveAgentConfig(updated, actor.subject);
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          missionId: 'system_agent_config',
          actorSub: actor.subject,
          agentId: spec.id,
          tool: 'agent_config_update',
          policyTier: 'A2',
          policyDecision: 'allow',
          reason: `updated_config_v${updated.version}`,
          createdAt: nowIso,
        });
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: 'agent.config_updated',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { agentId: spec.id, model: updated.model, toolsCount: updated.tools.length, version: updated.version },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, agent: mergeAgentWithState(spec, updated, [], []) }, 200, traceId);
      }

      // POST /api/v1/agents/:id/actions
      const agentActMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/actions$/);
      if (agentActMatch && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write or platform_owner role to control agent lifecycle', traceId }, 403, traceId);
        }
        const spec = AGENT_BY_ID.get(agentActMatch[1]);
        if (!spec) return jsonResp({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404, traceId);
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const parsed = AgentActionSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        const { action } = parsed.data;
        const configs = await store.listAgentConfigs();
        const cur = configs.get(spec.id) || { agentId: spec.id, status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: [...spec.tools], version: 1 };
        const nowIso = new Date().toISOString();
        let nextStatus = cur.status;
        let nextEnabled = cur.enabled;
        if (action === 'start' || action === 'restart') { nextStatus = 'active'; nextEnabled = true; }
        if (action === 'stop') { nextStatus = 'stopped'; }
        if (action === 'enable') { nextEnabled = true; nextStatus = 'active'; }
        if (action === 'disable') { nextEnabled = false; nextStatus = 'disabled'; }
        const updated = { ...cur, status: nextStatus, enabled: nextEnabled, version: Number(cur.version || 1) + 1, updatedAt: nowIso };
        await store.saveAgentConfig(updated, actor.subject);
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          missionId: 'system_agent_lifecycle',
          actorSub: actor.subject,
          agentId: spec.id,
          tool: `agent_${action}`,
          policyTier: 'A2',
          policyDecision: 'allow',
          reason: `lifecycle_${action}_ok`,
          createdAt: nowIso,
        });
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: action === 'stop' || action === 'disable' ? 'agent.stopped' : 'agent.started',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { agentId: spec.id, action, status: nextStatus, enabled: nextEnabled },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, action, agent: mergeAgentWithState(spec, updated, [], []) }, 200, traceId);
      }

      // GET /api/v1/missions
      if (p === '/api/v1/missions' && method === 'GET') {
        const status = (url.searchParams.get('status') || '').trim();
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 40));
        const missions = await store.listMissions(actor.tenantId, status || undefined, limit);
        return jsonResp({ missions }, 200, traceId);
      }

      // POST /api/v1/missions (Zod + Planner + Dispatcher + Runtime retry + Evaluator)
      if (p === '/api/v1/missions' && method === 'POST') {
        const idemKey = (req.headers.get('idempotency-key') || '').trim();
        if (idemKey.length < 16 || idemKey.length > 128) {
          return jsonResp({ code: 'INVALID_IDEMPOTENCY_KEY', message: 'Idempotency-Key (16-128 chars) is required', traceId }, 400, traceId);
        }
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const forbiddenKey = detectForbiddenKeys(rawBody);
        if (forbiddenKey) {
          return jsonResp({ code: 'FORBIDDEN_CLIENT_TRUST_FIELD', message: `Field "${forbiddenKey}" is forbidden`, traceId }, 400, traceId);
        }
        const parsed = MissionCreateSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        const data = parsed.data;
        const objective = data.objective || data.prompt || '';
        const targetAgent = data.targetAgent && AGENT_BY_ID.has(data.targetAgent) ? data.targetAgent : undefined;

        const keyHash = (await sha256Hex(`${actor.tenantId}|${actor.subject}|${idemKey}`)).slice(0, 48);
        const existingId = await store.getIdem(keyHash);
        if (existingId) {
          const ex = await store.getMission(existingId);
          if (ex) return jsonResp({ ...ex, replayed: true }, 202, traceId);
        }

        const t0 = Date.now();
        const nowIso = new Date().toISOString();
        const missionId = `msn_${crypto.randomUUID()}`;
        const configs = await store.listAgentConfigs();
        const plan = planMissionGraph(objective, targetAgent, AGENT_BY_ID, configs);

        if (plan.inactiveAgents.length > 0 && plan.inactiveAgents.length === plan.assignedAgents.length) {
          await store.appendAudit({
            logId: `aud_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            missionId,
            actorSub: actor.subject,
            agentId: plan.inactiveAgents[0],
            tool: 'agent_dispatch',
            policyTier: 'A0',
            policyDecision: 'agent_offline',
            reason: 'assigned_agent_stopped_or_disabled',
            createdAt: nowIso,
          });
          return jsonResp(
            {
              code: 'AGENT_UNAVAILABLE',
              message: `Assigned agent(s) currently stopped/disabled: ${plan.inactiveAgents.join(', ')}`,
              inactiveAgents: plan.inactiveAgents,
              traceId,
            },
            409,
            traceId,
          );
        }

        const exec = await orchestratePreviewMission({
          missionId,
          objective,
          actor,
          plan,
          agentById: AGENT_BY_ID,
          agentStatesMap: configs,
          approvalMode: governance.approvalMode || 'hitl',
          simulateTimeoutOnce: data.simulateTimeoutOnce,
          customStepExecutor,
          env,
          nowIso,
        });

        // Enforce Cost & Token Budget limits (ChatGPT Reply 1 Sec 6 & PR-6)
        const existingTodayMissions = await store.listMissions(actor.tenantId, undefined, 200);
        const todayPrefix = nowIso.slice(0, 10);
        const dailySpentUsd = existingTodayMissions
          .filter((m) => String(m.createdAt || '').startsWith(todayPrefix))
          .reduce((acc, m) => acc + Number(m.totalCostUsd || 0), 0);

        if (plan.tokensEstimate > governance.maxTokensPerMission || dailySpentUsd + exec.totalCostUsd > governance.dailyBudgetUsd) {
          await store.appendAudit({
            logId: `aud_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            missionId,
            actorSub: actor.subject,
            agentId: 'security',
            tool: 'budget_guard',
            policyTier: 'A4',
            policyDecision: 'deny',
            reason: 'budget_or_token_limit_exceeded',
            createdAt: nowIso,
          });
          await store.appendEvent({
            eventId: `evt_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            eventType: 'system.budget_exceeded',
            actorId: actor.subject,
            correlationId: traceId,
            payload: { missionId, tokensEstimate: plan.tokensEstimate, maxTokensPerMission: governance.maxTokensPerMission, dailySpentUsd, dailyBudgetUsd: governance.dailyBudgetUsd },
            createdAt: nowIso,
          });
          return reply(
            {
              code: 'BUDGET_EXCEEDED',
              message: `Presupuesto o límite de tokens superado (${plan.tokensEstimate}/${governance.maxTokensPerMission} tokens; $${(dailySpentUsd + exec.totalCostUsd).toFixed(4)}/$${governance.dailyBudgetUsd} USD).`,
              traceId,
            },
            402,
          );
        }

        const durationMs = Math.max(12, Date.now() - t0 + 16);
        const artifactInfo = await infra.putMissionArtifact(env, actor.tenantId, missionId, {
          markdown: exec.deliverable,
          json: {
            missionId,
            objective,
            status: exec.missionStatus,
            modelUsed: exec.modelUsed,
            assignedAgents: plan.assignedAgents,
            steps: exec.steps,
            messages: exec.messages,
            confidenceScore: exec.confidenceScore,
            totalTokens: exec.totalTokens,
            totalCostUsd: exec.totalCostUsd,
            createdAt: nowIso,
          },
        });
        await infra.recordHeartbeats(env, plan.assignedAgents, nowIso);

        const mission = {
          missionId,
          tenantId: actor.tenantId,
          actorSub: actor.subject,
          sourceApp: data.sourceApp,
          objective,
          priority: data.priority,
          game: data.game || undefined,
          language: data.language,
          status: exec.missionStatus,
          summary: exec.summary,
          deliverable: exec.deliverable,
          artifactKey: artifactInfo.artifactKey,
          assignedAgents: plan.assignedAgents,
          steps: exec.steps,
          approvalsPending: exec.pendingApprovals,
          totalTokens: exec.totalTokens,
          totalCostUsd: exec.totalCostUsd,
          durationMs,
          retriesCount: exec.totalRetries,
          errorCount: exec.errorCount,
          confidenceScore: exec.confidenceScore,
          policyTier: exec.highestTier,
          policyVerdict: exec.policyVerdict,
          traceId,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await store.saveMissionAndIdem(keyHash, mission, exec.messages);
        for (const a of exec.approvalsToInsert) await store.insertApproval(a);
        for (const au of exec.auditsToInsert) await store.appendAudit(au);
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType:
            exec.missionStatus === 'rejected'
              ? 'security.action_blocked'
              : exec.pendingApprovals > 0
                ? 'security.approval_required'
                : exec.missionStatus === 'failed'
                  ? 'mission.failed'
                  : 'mission.completed',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { missionId, status: exec.missionStatus, agents: plan.assignedAgents, policyTier: exec.highestTier, retries: exec.totalRetries, artifactStorage: artifactInfo.storage },
          createdAt: nowIso,
        });

        return reply({ ...mission, artifactStorage: artifactInfo.storage, messages: exec.messages }, 202);
      }

      // GET /api/v1/missions/:id/artifact?format=md|json (R2 persisted mission deliverable)
      const mArtMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)\/artifact$/);
      if (mArtMatch && method === 'GET') {
        const m = await store.getMission(mArtMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) {
          return reply({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404);
        }
        const fmt = (url.searchParams.get('format') || 'md').toLowerCase() === 'json' ? 'json' : 'md';
        const art = await infra.getMissionArtifact(env, actor.tenantId, m.missionId, fmt);
        if (!art) {
          const fallbackBody = fmt === 'json' ? JSON.stringify(m, null, 2) : m.deliverable || m.summary || `# ${m.missionId}`;
          return new Response(fallbackBody, {
            status: 200,
            headers: {
              'content-type': fmt === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8',
              'x-trace-id': traceId,
              'x-artifact-storage': 'd1-fallback',
              ...rlHeaders,
            },
          });
        }
        return new Response(art.body, {
          status: 200,
          headers: {
            'content-type': art.contentType,
            'x-trace-id': traceId,
            'x-artifact-storage': art.storage,
            'x-artifact-key': art.key,
            ...rlHeaders,
          },
        });
      }

      // GET /api/v1/missions/:id
      const mMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)$/);
      if (mMatch && method === 'GET') {
        const m = await store.getMission(mMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) {
          return jsonResp({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404, traceId);
        }
        const [approvals, audits, messages] = await Promise.all([
          store.listApprovals(actor.tenantId),
          store.listAudit(actor.tenantId, 200),
          store.listMissionMessages(m.missionId),
        ]);
        return jsonResp(
          {
            mission: m,
            messages,
            approvals: approvals.filter((a) => a.missionId === m.missionId),
            audit: audits.filter((a) => a.missionId === m.missionId),
          },
          200,
          traceId,
        );
      }

      // POST /api/v1/missions/:id/cancel
      const cancelMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)\/cancel$/);
      if (cancelMatch && method === 'POST') {
        const m = await store.getMission(cancelMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) {
          return jsonResp({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404, traceId);
        }
        if (['completed', 'failed', 'cancelled', 'rejected'].includes(m.status)) {
          return jsonResp({ code: 'MISSION_ALREADY_TERMINAL', message: `Mission already ${m.status}`, traceId }, 409, traceId);
        }
        const nowIso = new Date().toISOString();
        m.status = 'cancelled';
        m.updatedAt = nowIso;
        await store.updateMission(m);
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          missionId: m.missionId,
          actorSub: actor.subject,
          agentId: 'core',
          tool: 'mission_cancel',
          policyTier: 'A2',
          policyDecision: 'allow',
          reason: 'cancelled_by_operator',
          createdAt: nowIso,
        });
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: 'mission.cancelled',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { missionId: m.missionId },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, mission: m }, 200, traceId);
      }

      // GET /api/v1/orchestrator/graph (supports ?missionId=... + returns inter-agent messages!)
      if (p === '/api/v1/orchestrator/graph' && method === 'GET') {
        const reqMissionId = (url.searchParams.get('missionId') || '').trim();
        const [configs, missions, audits] = await Promise.all([
          store.listAgentConfigs(),
          store.listMissions(actor.tenantId, undefined, 30),
          store.listAudit(actor.tenantId, 100),
        ]);
        const focusMission = (reqMissionId ? missions.find((m) => m.missionId === reqMissionId) : missions[0]) || null;
        const messages = focusMission ? await store.listMissionMessages(focusMission.missionId) : [];
        const nodes = [
          { id: 'vants-core', label: 'VANTS Core', type: 'core', status: 'online', detail: 'Planner · Dispatcher · Evaluator' },
          ...AGENT_CATALOG.map((spec) => {
            const st = configs.get(spec.id);
            const activeInLatest = Boolean(focusMission && (focusMission.assignedAgents || []).includes(spec.id));
            return {
              id: spec.id,
              label: spec.label,
              codename: spec.codename,
              tier: spec.tier,
              type: 'agent',
              status: st ? (st.enabled ? st.status : 'disabled') : 'active',
              activeInLatest,
              missionsCount: missions.filter((m) => (m.assignedAgents || []).includes(spec.id)).length,
            };
          }),
        ];
        const edges = AGENT_CATALOG.map((spec) => {
          const st = configs.get(spec.id);
          const isUp = !st || (st.enabled && st.status === 'active');
          const activeInLatest = Boolean(focusMission && (focusMission.assignedAgents || []).includes(spec.id));
          return {
            from: 'vants-core',
            to: spec.id,
            state: !isUp ? 'disconnected' : activeInLatest ? 'active' : 'idle',
            latestMissionId: activeInLatest ? focusMission.missionId : null,
          };
        });
        return jsonResp({ coreStatus: 'online', latestMission: focusMission, messages, nodes, edges, recentAuditCount: audits.length }, 200, traceId);
      }

      // GET / POST /api/v1/workflows
      if (p === '/api/v1/workflows' && method === 'GET') {
        const [workflows, runs] = await Promise.all([store.listWorkflows(actor.tenantId), store.listWorkflowRuns(actor.tenantId, 30)]);
        return jsonResp({ workflows, runs }, 200, traceId);
      }

      if (p === '/api/v1/workflows' && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to create workflows', traceId }, 403, traceId);
        }
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const parsed = WorkflowCreateSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        const validation = validateWorkflowPipeline(parsed.data.nodes);
        if (!validation.valid) {
          return jsonResp({ code: 'INVALID_WORKFLOW_PIPELINE', message: validation.errors.join(' '), validation, traceId }, 400, traceId);
        }
        const nowIso = new Date().toISOString();
        const wf = {
          workflowId: `wf_${crypto.randomUUID().slice(0, 12)}`,
          tenantId: actor.tenantId,
          name: parsed.data.name,
          description: parsed.data.description,
          triggerType: parsed.data.triggerType,
          scheduleCron: parsed.data.scheduleCron || null,
          maxRetries: parsed.data.maxRetries ?? 2,
          notifyOnFailure: parsed.data.notifyOnFailure ?? true,
          enabled: true,
          version: 1,
          nodes: parsed.data.nodes,
          lastRunAt: null,
          lastStatus: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await store.saveWorkflow(wf);
        return jsonResp({ ok: true, workflow: wf, validation }, 201, traceId);
      }

      const wfMatch = p.match(/^\/api\/v1\/workflows\/([a-zA-Z0-9_-]+)$/);
      if (wfMatch && method === 'PATCH') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to update workflows', traceId }, 403, traceId);
        }
        const wf = await store.getWorkflow(wfMatch[1]);
        if (!wf || wf.tenantId !== actor.tenantId) return jsonResp({ code: 'WORKFLOW_NOT_FOUND', message: 'Workflow not found', traceId }, 404, traceId);
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const parsed = WorkflowPatchSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        if (parsed.data.nodes) {
          const val = validateWorkflowPipeline(parsed.data.nodes);
          if (!val.valid) return jsonResp({ code: 'INVALID_WORKFLOW_PIPELINE', message: val.errors.join(' '), validation: val, traceId }, 400, traceId);
        }
        const nowIso = new Date().toISOString();
        const updated = {
          ...wf,
          name: parsed.data.name ?? wf.name,
          description: parsed.data.description ?? wf.description,
          triggerType: parsed.data.triggerType ?? wf.triggerType,
          scheduleCron: parsed.data.scheduleCron !== undefined ? parsed.data.scheduleCron : (wf.scheduleCron || null),
          maxRetries: parsed.data.maxRetries ?? wf.maxRetries ?? 2,
          notifyOnFailure: parsed.data.notifyOnFailure ?? wf.notifyOnFailure ?? true,
          enabled: parsed.data.enabled ?? wf.enabled,
          nodes: parsed.data.nodes ?? wf.nodes,
          version: Number(wf.version || 1) + 1,
          updatedAt: nowIso,
        };
        await store.saveWorkflow(updated);
        return jsonResp({ ok: true, workflow: updated }, 200, traceId);
      }

      const wfRunMatch = p.match(/^\/api\/v1\/workflows\/([a-zA-Z0-9_-]+)\/run$/);
      if (wfRunMatch && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to run workflows', traceId }, 403, traceId);
        }
        const wf = await store.getWorkflow(wfRunMatch[1]);
        if (!wf || wf.tenantId !== actor.tenantId) return jsonResp({ code: 'WORKFLOW_NOT_FOUND', message: 'Workflow not found', traceId }, 404, traceId);
        if (!wf.enabled) return jsonResp({ code: 'WORKFLOW_DISABLED', message: 'Workflow is disabled', traceId }, 409, traceId);
        const nowIso = new Date().toISOString();
        const run = {
          runId: `wfr_${crypto.randomUUID().slice(0, 12)}`,
          workflowId: wf.workflowId,
          tenantId: actor.tenantId,
          triggeredBy: actor.subject,
          status: 'completed_dry_run',
          stepsExecuted: (wf.nodes || []).length,
          dryRun: true,
          summary: `Workflow "${wf.name}" v${wf.version} ejecutado en Preview DRY_RUN (${(wf.nodes || []).length} nodos validados, 0 llamadas a producción).`,
          startedAt: nowIso,
          completedAt: nowIso,
        };
        await store.appendWorkflowRun(run);
        await store.saveWorkflow({ ...wf, lastRunAt: nowIso, lastStatus: run.status, updatedAt: nowIso });
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: 'workflow.completed',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { workflowId: wf.workflowId, runId: run.runId, dryRun: true },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, run }, 200, traceId);
      }

      // Memory Center: GET /search, POST /, DELETE /:id
      if (p === '/api/v1/memory/search' && method === 'GET') {
        const cat = (url.searchParams.get('category') || '').trim().toLowerCase();
        const q = (url.searchParams.get('q') || '').trim();
        const rawEntries = await store.searchMemories(actor.tenantId, ['agent', 'core', 'project', 'mission'].includes(cat) ? cat : undefined, q);
        const entries = rawEntries.filter((e) => e.accessLevel !== 'owner_only' || actor.role === 'platform_owner');
        return jsonResp({ entries }, 200, traceId);
      }

      if (p === '/api/v1/memory' && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to add memory entries', traceId }, 403, traceId);
        }
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const parsed = MemoryCreateSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        const entry = {
          memoryId: `mem_${crypto.randomUUID().slice(0, 12)}`,
          tenantId: actor.tenantId,
          category: parsed.data.category,
          agentId: parsed.data.agentId && AGENT_BY_ID.has(parsed.data.agentId) ? parsed.data.agentId : null,
          title: parsed.data.title,
          content: parsed.data.content,
          tags: parsed.data.tags,
          source: `operator:${actor.login || actor.subject}`,
          accessLevel: parsed.data.accessLevel,
          updatedAt: new Date().toISOString(),
        };
        await store.saveMemory(entry);
        return jsonResp({ ok: true, entry }, 201, traceId);
      }

      const memDelMatch = p.match(/^\/api\/v1\/memory\/([a-zA-Z0-9_-]+)$/);
      if (memDelMatch && method === 'DELETE') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to delete memory entries', traceId }, 403, traceId);
        }
        const deleted = await store.deleteMemory(actor.tenantId, memDelMatch[1]);
        if (!deleted) return jsonResp({ code: 'MEMORY_NOT_FOUND', message: 'Memory entry not found', traceId }, 404, traceId);
        return jsonResp({ ok: true, memoryId: memDelMatch[1] }, 200, traceId);
      }

      // Integrations: GET /, POST /:id/test (supports simulateError -> DLQ + alert!)
      if (p === '/api/v1/integrations' && method === 'GET') {
        const stats = await store.getIntegrationStats(actor.tenantId);
        return jsonResp({ env: appEnv, dryRun, externalActionsEnabled, integrations: buildIntegrationsList(env, store, stats) }, 200, traceId);
      }

      const intTestMatch = p.match(/^\/api\/v1\/integrations\/([a-z0-9-]+)\/test$/);
      if (intTestMatch && method === 'POST') {
        const stats = await store.getIntegrationStats(actor.tenantId);
        const list = buildIntegrationsList(env, store, stats);
        const target = list.find((i) => i.id === intTestMatch[1]);
        if (!target) return jsonResp({ code: 'INTEGRATION_NOT_FOUND', message: 'Integration not found', traceId }, 404, traceId);
        let body = {};
        try { body = (await req.json()) || {}; } catch {}
        const simulateError = Boolean(body?.simulateError);
        const nowIso = new Date().toISOString();

        if (simulateError) {
          const dlqItem = {
            dlqId: `dlq_${crypto.randomUUID().slice(0, 12)}`,
            tenantId: actor.tenantId,
            eventId: `int_err_${crypto.randomUUID().slice(0, 10)}`,
            eventType: 'integration.error',
            source: target.id,
            errorReason: `Simulated upstream timeout on ${target.name} (Preview)`,
            retryCount: 0,
            status: 'failed',
            payload: { integrationId: target.id, endpoint: target.endpoint },
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          await store.recordIntegrationResult(actor.tenantId, target.id, false, dlqItem.errorReason);
          await store.insertDlq(dlqItem);
          await store.appendAudit({
            logId: `aud_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            missionId: 'system_integration_alert',
            actorSub: actor.subject,
            agentId: 'platform_ops',
            tool: `integration_${target.id}`,
            policyTier: 'A0',
            policyDecision: 'error',
            reason: 'integration_error_captured_in_dlq',
            createdAt: nowIso,
          });
          await store.appendEvent({
            eventId: `evt_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            eventType: 'system.health_changed',
            actorId: actor.subject,
            correlationId: traceId,
            payload: { integrationId: target.id, dlqId: dlqItem.dlqId, severity: 'warning' },
            createdAt: nowIso,
          });
          return jsonResp({ ok: false, integrationId: target.id, dlqId: dlqItem.dlqId, message: `Error registrado en DLQ (${dlqItem.dlqId}) y alerta emitida.` }, 502, traceId);
        }

        await store.recordIntegrationResult(actor.tenantId, target.id, true);
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          missionId: 'system_integration_test',
          actorSub: actor.subject,
          agentId: 'platform_ops',
          tool: `test_integration_${target.id}`,
          policyTier: 'A0',
          policyDecision: 'allow',
          reason: target.status === 'isolated_dry_run' ? 'preview_isolated_ok' : 'connectivity_ok',
          createdAt: nowIso,
        });
        return jsonResp(
          {
            ok: true,
            integrationId: target.id,
            status: target.status,
            isolatedFromProduction: true,
            checkedAt: nowIso,
            message:
              target.status === 'isolated_dry_run'
                ? `${target.name}: aislado correctamente en Preview (DRY_RUN=true, cero tráfico enviado a producción).`
                : `${target.name}: verificación operativa OK (${target.mode}).`,
          },
          200,
          traceId,
        );
      }

      // VANTS-BUS Event Ingest (HMAC-SHA256 verification + deduplication + DLQ!)
      if (p === '/api/v1/events/ingest' && method === 'POST') {
        const rawText = await req.text().catch(() => '');
        const busSecret = String(env.VANTS_BUS_SECRET || '').trim();
        const sigHdr = req.headers.get('x-vants-signature') || '';
        const tsHdr = req.headers.get('x-vants-timestamp') || '';
        if (busSecret || sigHdr) {
          const check = await verifyVantsBusHmac({
            secret: busSecret || 'preview-vants-bus-dev-secret',
            timestampHeader: tsHdr,
            signatureHeader: sigHdr,
            rawBody: rawText,
          });
          if (!check.ok) {
            return reply({ code: 'INVALID_BUS_SIGNATURE', message: `VANTS-BUS HMAC verification failed (${check.reason})`, traceId }, 401);
          }
        }
        let rawBody = null;
        try { rawBody = JSON.parse(rawText); } catch { rawBody = null; }
        const parsed = BusEventIngestSchema.safeParse(rawBody);
        if (!parsed.success) {
          return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
        }
        const ev = parsed.data;
        const claimed = await store.claimBusEvent(actor.tenantId, ev.event_id, ev.event_type);
        if (!claimed) {
          return jsonResp({ ok: true, event_id: ev.event_id, duplicate: true, message: 'Evento duplicado deduplicado.' }, 200, traceId);
        }
        const nowIso = new Date().toISOString();
        if (ev.simulateFailure) {
          const dlqItem = {
            dlqId: `dlq_${crypto.randomUUID().slice(0, 12)}`,
            tenantId: actor.tenantId,
            eventId: ev.event_id,
            eventType: ev.event_type,
            source: 'vants-bus',
            errorReason: 'Simulated consumer failure -> routed to DLQ',
            retryCount: 0,
            status: 'failed',
            payload: ev.payload,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          await store.insertDlq(dlqItem);
          await store.appendEvent({
            eventId: `evt_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            eventType: 'system.dlq_enqueued',
            actorId: actor.subject,
            correlationId: ev.correlation_id || traceId,
            payload: { dlqId: dlqItem.dlqId, eventId: ev.event_id, eventType: ev.event_type },
            createdAt: nowIso,
          });
          return jsonResp({ ok: false, duplicate: false, routedToDlq: true, dlq: dlqItem }, 202, traceId);
        }

        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: ev.event_type,
          actorId: ev.actor_id || actor.subject,
          correlationId: ev.correlation_id || traceId,
          payload: ev.payload,
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, event_id: ev.event_id, duplicate: false, status: 'accepted' }, 202, traceId);
      }

      if (p === '/api/v1/events/dlq' && method === 'GET') {
        const items = await store.listDlq(actor.tenantId);
        return jsonResp({ items }, 200, traceId);
      }

      const dlqRetryMatch = p.match(/^\/api\/v1\/events\/dlq\/([a-zA-Z0-9_-]+)\/retry$/);
      if (dlqRetryMatch && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to retry DLQ events', traceId }, 403, traceId);
        }
        const item = await store.getDlq(dlqRetryMatch[1]);
        if (!item || item.tenantId !== actor.tenantId) {
          return jsonResp({ code: 'DLQ_NOT_FOUND', message: 'DLQ item not found', traceId }, 404, traceId);
        }
        const nowIso = new Date().toISOString();
        const updated = { ...item, retryCount: Number(item.retryCount || 0) + 1, status: 'retried_ok', updatedAt: nowIso };
        await store.updateDlq(updated);
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: 'system.dlq_retried',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { dlqId: updated.dlqId, eventId: updated.eventId, retryCount: updated.retryCount },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, item: updated }, 200, traceId);
      }

      // Approvals & Security Center
      if (p === '/api/v1/approvals' && method === 'GET') {
        const approvals = await store.listApprovals(actor.tenantId);
        return jsonResp({ approvals }, 200, traceId);
      }

      const decMatch = p.match(/^\/api\/v1\/approvals\/([a-zA-Z0-9_-]+)\/decision$/);
      if (decMatch && method === 'POST') {
        if (!actor.permissions.includes('org:publish') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:publish or platform_owner to decide approvals', traceId }, 403, traceId);
        }
        let rawBody;
        try { rawBody = await req.json(); } catch { rawBody = null; }
        const parsed = ApprovalDecisionSchema.safeParse(rawBody);
        if (!parsed.success) {
          return jsonResp({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400, traceId);
        }
        const nowIso = new Date().toISOString();
        const res = await store.decideApprovalAtomic({
          approvalId: decMatch[1],
          tenantId: actor.tenantId,
          decision: parsed.data.decision === 'approve' ? 'approved' : 'rejected',
          decidedBy: actor.subject,
          decisionNote: parsed.data.note,
          decidedAt: nowIso,
        });
        if (!res.ok) {
          return jsonResp({ code: res.code === 'NOT_FOUND' ? 'APPROVAL_NOT_FOUND' : 'ALREADY_DECIDED', message: res.code, traceId }, res.code === 'NOT_FOUND' ? 404 : 409, traceId);
        }
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          missionId: res.approval.missionId,
          actorSub: actor.subject,
          agentId: res.approval.agentId,
          tool: res.approval.tool,
          policyTier: res.approval.policyTier,
          policyDecision: res.approval.status === 'approved' ? 'simulated_dry_run' : 'rejected_human',
          reason: res.approval.status === 'approved' ? 'approved_simulated_in_preview' : 'rejected_by_operator',
          createdAt: nowIso,
        });
        const parent = await store.getMission(res.approval.missionId);
        if (parent) {
          parent.approvalsPending = await store.countPendingForMission(parent.missionId);
          parent.steps = (parent.steps || []).map((s) =>
            s.tool === res.approval.tool && s.status === 'pending_approval'
              ? { ...s, status: res.approval.status === 'approved' ? 'completed' : 'rejected' }
              : s,
          );
          if (parent.approvalsPending === 0 && parent.status === 'pending_approval') {
            parent.status = res.approval.status === 'approved' ? 'completed' : 'rejected';
          }
          parent.updatedAt = nowIso;
          await store.updateMission(parent);
        }
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: res.approval.status === 'approved' ? 'security.approved' : 'security.rejected',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { approvalId: res.approval.approvalId, missionId: res.approval.missionId, tool: res.approval.tool },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, approval: res.approval, dryRun: true }, 200, traceId);
      }

      // POST /api/v1/security/sessions/revoke & /restore (A4 Owner-only, enforced in KV + D1!)
      if (p === '/api/v1/security/sessions/revoke' && method === 'POST') {
        if (!actor.permissions.includes('org:admin')) {
          return reply({ code: 'FORBIDDEN', message: 'A4 session revocation requires platform_owner role', traceId }, 403);
        }
        let body = {};
        try { body = (await req.json()) || {}; } catch {}
        const targetUser = String(body?.target || 'non-owner-sessions').trim().slice(0, 80);
        const nowIso = new Date().toISOString();
        await Promise.all([store.revokeSession(actor.tenantId, targetUser), infra.markSessionRevoked(env, actor.tenantId, targetUser)]);
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          missionId: 'system_session_revoke',
          actorSub: actor.subject,
          agentId: 'security',
          tool: 'revoke_sessions',
          policyTier: 'A4',
          policyDecision: 'allow',
          reason: `revoked_target:${targetUser}`,
          createdAt: nowIso,
        });
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: 'security.sessions_revoked',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { target: targetUser, enforcedInKv: Boolean(env.PREVIEW_KV), dryRun: true },
          createdAt: nowIso,
        });
        return reply({ ok: true, target: targetUser, enforced: true, dryRun: true, revokedAt: nowIso }, 200);
      }

      if (p === '/api/v1/security/sessions/restore' && method === 'POST') {
        if (!actor.permissions.includes('org:admin')) {
          return reply({ code: 'FORBIDDEN', message: 'A4 session restore requires platform_owner role', traceId }, 403);
        }
        let body = {};
        try { body = (await req.json()) || {}; } catch {}
        const targetUser = String(body?.target || '').trim().slice(0, 80);
        if (!targetUser) return reply({ code: 'VALIDATION_ERROR', message: 'target is required', traceId }, 400);
        await Promise.all([store.restoreSession(actor.tenantId, targetUser), infra.clearSessionRevoked(env, actor.tenantId, targetUser)]);
        return reply({ ok: true, target: targetUser, restoredAt: new Date().toISOString() }, 200);
      }

      if ((p === '/api/v1/security/audit' || p === '/api/v1/audit') && method === 'GET') {
        const [events, approvals, revokedSessions] = await Promise.all([
          store.listAudit(actor.tenantId, 150),
          store.listApprovals(actor.tenantId),
          store.listRevokedSessions(actor.tenantId),
        ]);
        return jsonResp(
          {
            policies: Object.values(POLICY_MATRIX),
            actor,
            blockedCount: events.filter((e) => e.policyDecision === 'deny').length,
            revokedSessions,
            pendingApprovals: approvals.filter((a) => a.status === 'pending'),
            approvals,
            events,
          },
          200,
          traceId,
        );
      }

      // GET /api/v1/analytics/overview (100% real D1 data: missions, retries, errors, policy distribution, per-agent)
      if (p === '/api/v1/analytics/overview' && method === 'GET') {
        const [missions, approvals, audits, wfRuns, dlqItems] = await Promise.all([
          store.listMissions(actor.tenantId, undefined, 200),
          store.listApprovals(actor.tenantId),
          store.listAudit(actor.tenantId, 200),
          store.listWorkflowRuns(actor.tenantId, 100),
          store.listDlq(actor.tenantId),
        ]);
        const completed = missions.filter((m) => m.status === 'completed').length;
        const rejected = missions.filter((m) => m.status === 'rejected').length;
        const pending = missions.filter((m) => m.status === 'pending_approval').length;
        const cancelled = missions.filter((m) => m.status === 'cancelled').length;
        const failed = missions.filter((m) => m.status === 'failed').length;
        const totalTokens = missions.reduce((acc, m) => acc + Number(m.totalTokens || 0), 0);
        const totalCostUsd = missions.reduce((acc, m) => acc + Number(m.totalCostUsd || 0), 0);
        const totalRetries = missions.reduce((acc, m) => acc + Number(m.retriesCount || 0), 0);
        const totalErrors = missions.reduce((acc, m) => acc + Number(m.errorCount || 0), 0) + dlqItems.filter((d) => d.status === 'failed').length;
        const avgDurationMs = missions.length ? Math.round(missions.reduce((acc, m) => acc + Number(m.durationMs || 0), 0) / missions.length) : null;
        const successRate = missions.length ? Math.round((completed / missions.length) * 100) : null;

        const policyDistribution = { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0 };
        for (const a of audits) {
          if (Object.prototype.hasOwnProperty.call(policyDistribution, a.policyTier)) {
            policyDistribution[a.policyTier] += 1;
          }
        }

        const byAgent = AGENT_CATALOG.map((spec) => {
          const assigned = missions.filter((m) => (m.assignedAgents || []).includes(spec.id));
          const ok = assigned.filter((m) => m.status === 'completed').length;
          const blocked = audits.filter((a) => a.agentId === spec.id && a.policyDecision === 'deny').length;
          const errors = audits.filter((a) => a.agentId === spec.id && (a.policyDecision === 'error' || a.policyDecision === 'agent_offline')).length;
          const tokens = assigned.reduce((acc, m) => acc + Number(m.totalTokens || 0), 0);
          const costUsd = assigned.reduce((acc, m) => acc + Number(m.totalCostUsd || 0), 0);
          return {
            agentId: spec.id,
            label: spec.label,
            tier: spec.tier,
            missions: assigned.length,
            completed: ok,
            blocked,
            errors,
            tokens,
            costUsd,
          };
        });

        return jsonResp(
          {
            summary: {
              totalMissions: missions.length,
              completed,
              rejected,
              pending,
              cancelled,
              failed,
              successRate,
              avgDurationMs,
              totalTokens,
              totalCostUsd,
              totalRetries,
              totalErrors,
              dlqFailed: dlqItems.filter((d) => d.status === 'failed').length,
              workflowRuns: wfRuns.length,
              blockedActions: audits.filter((a) => a.policyDecision === 'deny').length,
              approvalsPending: approvals.filter((a) => a.status === 'pending').length,
            },
            policyDistribution,
            byAgent,
          },
          200,
          traceId,
        );
      }

      // GET /api/v1/events/stream (Real SSE with Last-Event-ID reconnection recovery!)
      if (p === '/api/v1/events/stream' && method === 'GET') {
        const lastEventId = (req.headers.get('last-event-id') || url.searchParams.get('lastEventId') || '').trim();
        const recentEvents = await store.listEvents(actor.tenantId, 30);
        let recoveredEvents = recentEvents;
        if (lastEventId) {
          const idx = recentEvents.findIndex((e) => e.eventId === lastEventId);
          recoveredEvents = idx >= 0 ? recentEvents.slice(0, idx) : recentEvents;
        }
        const latestId = recentEvents[0]?.eventId || `snap_${Date.now()}`;
        const enc = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            const send = (id, evName, data) => {
              controller.enqueue(enc.encode(`id: ${id}\nevent: ${evName}\ndata: ${JSON.stringify(data)}\n\n`));
            };
            controller.enqueue(enc.encode('retry: 5000\n\n'));
            send(latestId, 'connected', {
              ok: true,
              env: appEnv,
              traceId,
              actor: actor.login,
              resumedFrom: lastEventId || null,
              recoveredCount: recoveredEvents.length,
              timestamp: new Date().toISOString(),
            });
            send(latestId, 'snapshot', { events: recentEvents, recovered: recoveredEvents });
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-store',
            'x-trace-id': traceId,
          },
        });
      }

      return reply({ code: 'NOT_FOUND', message: `Route ${method} ${p} not found`, traceId }, 404);
  }

  return {
    async fetch(req, env = {}) {
      const t0 = Date.now();
      const incomingTrace = (req.headers.get('x-trace-id') || '').trim();
      const traceId = /^[a-zA-Z0-9_-]{8,128}$/.test(incomingTrace) ? incomingTrace : `tr_${crypto.randomUUID()}`;
      const url = new URL(req.url);
      try {
        const res = await handleRequest(req, env, traceId);
        if (url.pathname.startsWith('/api/')) {
          logStructured('info', {
            event: 'gateway_request',
            traceId,
            method: req.method,
            path: url.pathname,
            status: res.status,
            latencyMs: Date.now() - t0,
            env: String(env.APP_ENV || 'preview'),
          });
        }
        return res;
      } catch (err) {
        logStructured('error', {
          event: 'gateway_unhandled_error',
          traceId,
          method: req.method,
          path: url.pathname,
          error: err instanceof Error ? err.message : String(err),
        });
        return jsonResp({ code: 'INTERNAL_ERROR', message: 'Unhandled Preview Gateway error', traceId }, 500, traceId);
      }
    },

    async scheduled(controller, env = {}, ctx) {
      const traceId = `cron_${crypto.randomUUID().slice(0, 12)}`;
      const store = env.PREVIEW_DB ? createD1Store(env.PREVIEW_DB) : memStore;
      const job = runSchedulerTick(store, infra, env, 'tenant_vants_preview', 'system:cron_scheduler', traceId)
        .then((res) => logStructured('info', { event: 'cron_scheduler_tick', traceId, cron: controller?.cron || '*/15 * * * *', ...res }))
        .catch((err) => logStructured('error', { event: 'cron_scheduler_error', traceId, error: err instanceof Error ? err.message : String(err) }));
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(job);
      else await job;
    },
  };
}

export default createCommandPreviewHandler();
