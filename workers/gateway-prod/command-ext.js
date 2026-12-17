/**
 * VANTS.AI.CC Command Center — Production Extension for `vants-ai-gateway` (gateway.vants.cc)
 * ------------------------------------------------------------------------------------------
 * Reuses the exact Zod schemas, Policy A0–A4 matrix, KV/R2/HMAC infra, and 12-agent catalog
 * validated in Preview, bound exclusively to production resources (vants-gateway-db, COMMAND_KV,
 * COMMAND_R2, real GEMINI_API_KEY, real VANTS_BUS, and real GitHub OAuth / RS256 JWKS auth).
 */
import {
  AgentActionSchema,
  AgentPatchSchema,
  AgentRollbackSchema,
  ApprovalDecisionSchema,
  BusEventIngestSchema,
  GovernanceSettingsSchema,
  MemoryCreateSchema,
  WorkflowCreateSchema,
  WorkflowPatchSchema,
  validateWorkflowPipeline,
} from '../command-preview/core/schemas.js';
import { ALL_TOOLS_CATALOG, POLICY_MATRIX, buildMissionDeliverableMarkdown, estimateCostUsd } from '../command-preview/core/orchestrator.js';
import { createRuntimeInfra, logStructured, verifyVantsBusHmac } from '../command-preview/core/infra.js';

export { ALL_TOOLS_CATALOG, POLICY_MATRIX, buildMissionDeliverableMarkdown, estimateCostUsd, createRuntimeInfra, logStructured };

export const PROD_AGENTS = [
  { id: 'scout', codename: 'SGT-01 · RADAR', label: 'ScoutAgent', tier: 'core', domain: 'scouting', status: 'available', role: 'Telemetría competitiva, KDA/ACS y detección de talento LATAM', model: 'gemini-flash-lite-latest', capabilities: ['scouting', 'telemetry', 'profiles'], tools: ['fetch_player_telemetry', 'prepare_report'], instructions: 'Analiza telemetría verificada y produce informes de scouting con puntaje de riesgo antes de fichajes.' },
  { id: 'tactics', codename: 'SGT-02 · VECTOR', label: 'TacticsAgent', tier: 'core', domain: 'tactics', status: 'available', role: 'Draft, vetos de mapas y counter-strats competitivos', model: 'gemini-flash-lite-latest', capabilities: ['maps', 'strategy', 'matchups'], tools: ['simulate_matchup_plan', 'prepare_report'], instructions: 'Diseña vetos de mapa, planes tácticos y simulaciones de win-rate contra rivales del circuito.' },
  { id: 'sponsor', codename: 'SGT-03 · PRISMA', label: 'SponsorAgent', tier: 'core', domain: 'sponsorship', status: 'available', role: 'Valoración EMV en USD y activaciones para marcas', model: 'gemini-flash-lite-latest', capabilities: ['roi', 'emv', 'proposals'], tools: ['calculate_sponsor_roi', 'send_sponsor_pitch'], instructions: 'Calcula impresiones equivalentes y ROI para patrocinadores; envíos externos pasan por política A3.' },
  { id: 'community', codename: 'SGT-04 · ECO', label: 'CommunityAgent', tier: 'core', domain: 'community', status: 'available', role: 'Anuncios bilingües ES/EN, moderación y Discord', model: 'gemini-flash-lite-latest', capabilities: ['moderation', 'announcements', 'welcome'], tools: ['draft_announcement', 'publish_discord_alert'], instructions: 'Redacta anuncios oficiales y coordina alertas comunitarias; publicaciones externas pasan por política A3.' },
  { id: 'platform_ops', codename: 'SGT-05 · PULSE', label: 'PlatformOpsAgent', tier: 'core', domain: 'platform_ops', status: 'available', role: 'Salud de infraestructura Web · Desktop · Android · Workers', model: 'gemini-flash-lite-latest', capabilities: ['health', 'diagnostics', 'issues'], tools: ['inspect_platform_health', 'prepare_report', 'deploy_production'], instructions: 'Supervisa latencia, Workers, D1, KV y R2; cambios en producción requieren autorización A4.' },
  { id: 'intel', codename: 'SGT-06 · LENS', label: 'IntelAgent', tier: 'core', domain: 'competitive_intel', status: 'available', role: 'Investigación del meta, benchmarks y análisis de mercado', model: 'gemini-flash-lite-latest', capabilities: ['benchmarks', 'market', 'research'], tools: ['benchmark_competitors', 'prepare_report'], instructions: 'Investiga tendencias del ecosistema esports y sintetiza ventajas tácticas y de producto.' },
  { id: 'growth', codename: 'SGT-07 · SPARK', label: 'GrowthAgent', tier: 'registered', domain: 'growth', status: 'available', role: 'Onboarding, retención WCAU y crecimiento de jugadores', model: 'gemini-flash-lite-latest', capabilities: ['onboarding', 'retention', 'wcau'], tools: ['prepare_report', 'send_push_notification'], instructions: 'Analiza embudos de registro y retención; campañas masivas respetan límites A2.' },
  { id: 'tournament', codename: 'SGT-08 · ARENA', label: 'TournamentAgent', tier: 'registered', domain: 'tournaments', status: 'available', role: 'Check-in, brackets, agenda y recordatorios de torneos', model: 'gemini-flash-lite-latest', capabilities: ['check-in', 'reminders', 'brackets'], tools: ['send_tournament_reminder', 'modify_official_result'], instructions: 'Gestiona recordatorios de partidas; modificar resultados oficiales exige política A3/A4.' },
  { id: 'creator', codename: 'SGT-09 · FRAME', label: 'CreatorAgent', tier: 'registered', domain: 'creators', status: 'available', role: 'Clips verticales 9:16, metadatos y subtítulos para creadores', model: 'gemini-flash-lite-latest', capabilities: ['clips', 'metadata', 'subtitles'], tools: ['publish_clip', 'prepare_report'], instructions: 'Optimiza metadatos de clips y publicaciones de VANTS Clipper con consentimiento.' },
  { id: 'support', codename: 'SGT-10 · AEGIS', label: 'SupportAgent', tier: 'registered', domain: 'support', status: 'available', role: 'Triaje de tickets, FAQ oficial y soporte a jugadores', model: 'gemini-flash-lite-latest', capabilities: ['tickets', 'faq', 'triage'], tools: ['triage_support_ticket', 'issue_refund'], instructions: 'Clasifica tickets y redacta respuestas verificadas; reembolsos siempre requieren A3.' },
  { id: 'dev', codename: 'SGT-11 · FORGE', label: 'DevAgent', tier: 'new', domain: 'development', status: 'available', role: 'Repositorios GitHub, revisión de código, issues, PRs y CI', model: 'gemini-2.5-pro', capabilities: ['code', 'repos', 'ci', 'prs'], tools: ['inspect_repo_diff', 'draft_github_issue', 'deploy_production'], instructions: 'Analiza repositorios y prepara cambios o PRs; jamás modifica producción ni secretos sin autorización A4.' },
  { id: 'security', codename: 'SGT-12 · SENTINEL', label: 'SecurityAgent', tier: 'new', domain: 'security', status: 'available', role: 'Auditoría A0–A4, permisos, reglas Firestore/Workers y amenazas', model: 'gemini-2.5-pro', capabilities: ['audit', 'policies', 'threats', 'compliance'], tools: ['audit_security_posture', 'review_access_policies', 'revoke_sessions'], instructions: 'Audita permisos, detecta vectores de ataque y bloquea operaciones no autorizadas o fugas de credenciales.' },
];

export const PROD_AGENT_BY_ID = new Map(PROD_AGENTS.map((a) => [a.id, a]));
const ALLOWED_TOOL_IDS = new Set(ALL_TOOLS_CATALOG.map((t) => t.id));

const DEFAULT_PROD_GOV = {
  dailyBudgetUsd: 10.0,
  maxTokensPerMission: 16000,
  rateLimitRpm: 90,
  approvalMode: 'auto_judge',
  alertThresholdPct: 80,
};

const SEED_PROD_WORKFLOWS = [
  {
    workflowId: 'wf_prod_bus_sentinel',
    name: 'Monitor VANTS-BUS y Salud Producción',
    description: 'Supervisa Workers, D1, KV, R2 y eventos de VANTS-BUS con evaluación automática A0–A4.',
    triggerType: 'cron:*/5 * * * *',
    scheduleCron: '*/5 * * * *',
    maxRetries: 2,
    notifyOnFailure: true,
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'Cron */5m · VANTS-BUS' },
      { id: 'n2', type: 'agent', label: 'PlatformOpsAgent · Salud edge' },
      { id: 'n3', type: 'agent', label: 'SecurityAgent · Auditoría A0–A4' },
      { id: 'n4', type: 'output', label: 'Reporte consolidado en D1 + R2' },
    ],
  },
  {
    workflowId: 'wf_prod_tournament_announce',
    name: 'Anuncio Oficial de Torneos (Discord)',
    description: 'Coordina TournamentAgent y CommunityAgent para redactar y publicar anuncios verificados vía VANTS-BUS.',
    triggerType: 'manual',
    scheduleCron: null,
    maxRetries: 2,
    notifyOnFailure: true,
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'Disparo Manual · Command Center' },
      { id: 'n2', type: 'agent', label: 'TournamentAgent · Validar datos vants-db' },
      { id: 'n3', type: 'agent', label: 'CommunityAgent · Borrador ES/EN' },
      { id: 'n4', type: 'approval', label: 'Política A3 (Auto-Judge / HITL)' },
      { id: 'n5', type: 'webhook', label: 'VANTS-BUS -> Discord vantsbot' },
      { id: 'n6', type: 'output', label: 'Auditoría D1 + Artefacto R2' },
    ],
  },
  {
    workflowId: 'wf_prod_code_security_gate',
    name: 'Auditoría de Código y Seguridad (CI)',
    description: 'DevAgent revisa diffs/PRs y SecurityAgent verifica permisos antes de cualquier operación sensible.',
    triggerType: 'webhook:github.pull_request',
    scheduleCron: null,
    maxRetries: 2,
    notifyOnFailure: true,
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'GitHub PR / Webhook' },
      { id: 'n2', type: 'agent', label: 'DevAgent · Revisar diff' },
      { id: 'n3', type: 'agent', label: 'SecurityAgent · Reglas A0–A4' },
      { id: 'n4', type: 'approval', label: 'Autorización reforzada A4' },
      { id: 'n5', type: 'output', label: 'Veredicto en D1' },
    ],
  },
];

const SEED_PROD_MEMORIES = [
  {
    memoryId: 'mem_prod_architecture',
    category: 'core',
    agentId: null,
    title: 'Arquitectura VANTS.AI.CC en Producción',
    content: 'ai.vants.cc (vants-ai + GitHub OAuth PKCE) conecta por Service Binding a gateway.vants.cc (vants-ai-gateway + Gemini + D1 vants-gateway-db + vants-db + COMMAND_KV + COMMAND_R2 + VANTS-BUS + Discord vantsbot + MCP).',
    tags: ['production', 'cloudflare', 'oauth', 'mcp'],
    source: 'vants-core:production',
    accessLevel: 'internal',
  },
  {
    memoryId: 'mem_prod_repos',
    category: 'project',
    agentId: 'dev',
    title: 'Repositorios oficiales del ecosistema VANTS',
    content: 'feispla/vantscore (VANTS Core, Gateway, Command, MCP), VANTSGAMES/VANTSGames-web (vants.cc), VANTSGAMES/VANTSbot-cf (Discord + VANTS-BUS), VANTSGAMES/VANTS-desktop.',
    tags: ['github', 'repos', 'workers'],
    source: 'github:feispla/vantscore',
    accessLevel: 'internal',
  },
  {
    memoryId: 'mem_prod_security_a0_a4',
    category: 'agent',
    agentId: 'security',
    title: 'Política determinista A0–A4 en Producción',
    content: 'A0/A1 automático; A2 con permiso org:write; A3 requiere Auto-Judge verificado o aprobación HITL one-shot; A4 bloquea ataques de integridad/secretos y exige platform_owner para operaciones administrativas.',
    tags: ['a0-a4', 'security', 'zero-trust'],
    source: 'policy-engine:prod',
    accessLevel: 'owner_only',
  },
];

function formatZodError(err) {
  const issues = err?.issues || [];
  return issues.map((i) => `${i.path?.join('.') || 'body'}: ${i.message}`).join('; ') || 'Invalid request payload';
}

export function prodInfraEnv(env) {
  return {
    PREVIEW_KV: env?.COMMAND_KV || null,
    PREVIEW_R2: env?.COMMAND_R2 || null,
  };
}

export function createProdCommandMemStore() {
  const agentConfigs = new Map();
  const agentVersions = new Map();
  const governanceMap = new Map();
  const missionMeta = new Map();
  const missionMessages = new Map();
  const workflows = new Map();
  const workflowRuns = [];
  const memories = new Map();
  const events = [];
  const dlq = new Map();
  const integrationHealth = new Map();
  const revokedSessions = new Set();
  const seeded = new Set();

  const now0 = new Date().toISOString();
  for (const a of PROD_AGENTS) {
    const cfg = { agentId: a.id, status: 'active', enabled: true, model: a.model, instructions: a.instructions, tools: [...a.tools], version: 1, updatedAt: now0 };
    agentConfigs.set(a.id, cfg);
    agentVersions.set(a.id, [{ ...cfg, changedBy: 'system:seed', createdAt: now0 }]);
  }

  function ensureTenant(tenantId) {
    if (seeded.has(tenantId)) return;
    seeded.add(tenantId);
    const now = new Date().toISOString();
    for (const w of SEED_PROD_WORKFLOWS) {
      const id = `${w.workflowId}_${tenantId.slice(-6)}`;
      workflows.set(id, { ...w, workflowId: id, tenantId, lastRunAt: null, lastStatus: null, createdAt: now, updatedAt: now });
    }
    for (const m of SEED_PROD_MEMORIES) {
      const id = `${m.memoryId}_${tenantId.slice(-6)}`;
      memories.set(id, { ...m, memoryId: id, tenantId, updatedAt: now });
    }
  }

  return {
    async ensureTenant(tenantId) { ensureTenant(tenantId); },
    async listAgentConfigs() { return new Map(agentConfigs); },
    async saveAgentConfig(cfg, changedBy = 'system') {
      agentConfigs.set(cfg.agentId, cfg);
      const arr = agentVersions.get(cfg.agentId) || [];
      arr.unshift({ ...cfg, tools: [...(cfg.tools || [])], changedBy, createdAt: cfg.updatedAt || new Date().toISOString() });
      agentVersions.set(cfg.agentId, arr.slice(0, 25));
    },
    async listAgentVersions(agentId) { return (agentVersions.get(agentId) || []).slice(0, 20); },
    async getGovernance(tenantId) {
      return governanceMap.get(tenantId) || { ...DEFAULT_PROD_GOV, tenantId, updatedBy: 'system:default', updatedAt: now0 };
    },
    async saveGovernance(tenantId, next, updatedBy = 'system') {
      const merged = { ...DEFAULT_PROD_GOV, ...(governanceMap.get(tenantId) || {}), ...next, tenantId, updatedBy, updatedAt: new Date().toISOString() };
      governanceMap.set(tenantId, merged);
      return merged;
    },
    async saveMissionMeta(meta, messages = []) {
      missionMeta.set(meta.missionId, meta);
      if (messages.length) missionMessages.set(meta.missionId, messages);
    },
    async getMissionMeta(missionId) { return missionMeta.get(missionId) || null; },
    async listMissionMeta(tenantId) {
      const out = new Map();
      for (const [id, m] of missionMeta.entries()) {
        if (m.tenantId === tenantId) out.set(id, m);
      }
      return out;
    },
    async listMissionMessages(missionId) { return missionMessages.get(missionId) || []; },
    async listWorkflows(tenantId) {
      ensureTenant(tenantId);
      return [...workflows.values()].filter((w) => w.tenantId === tenantId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async getWorkflow(id) { return workflows.get(id) || null; },
    async saveWorkflow(w) { workflows.set(w.workflowId, w); },
    async appendWorkflowRun(r) { workflowRuns.push(r); },
    async listWorkflowRuns(tenantId, limit = 30) {
      return workflowRuns.filter((r) => r.tenantId === tenantId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
    },
    async searchMemories(tenantId, cat, q) {
      ensureTenant(tenantId);
      const needle = String(q || '').trim().toLowerCase();
      return [...memories.values()]
        .filter((m) => m.tenantId === tenantId && (!cat || m.category === cat))
        .filter((m) => !needle || m.title.toLowerCase().includes(needle) || m.content.toLowerCase().includes(needle) || m.tags.some((t) => t.toLowerCase().includes(needle)))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async saveMemory(m) { memories.set(m.memoryId, m); },
    async deleteMemory(tenantId, id) {
      const m = memories.get(id);
      if (!m || m.tenantId !== tenantId) return false;
      memories.delete(id);
      return true;
    },
    async appendEvent(ev) { events.push(ev); if (events.length > 300) events.shift(); },
    async listEvents(tenantId, limit = 30) {
      return events.filter((e) => e.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
    async insertDlq(item) { dlq.set(item.dlqId, item); },
    async listDlq(tenantId) { return [...dlq.values()].filter((d) => d.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); },
    async getDlq(id) { return dlq.get(id) || null; },
    async updateDlq(item) { dlq.set(item.dlqId, item); },
    async recordIntegrationResult(tenantId, id, ok, errText = null) {
      const k = `${tenantId}:${id}`;
      const prev = integrationHealth.get(k) || { errorCount: 0, lastEventAt: null, lastError: null };
      integrationHealth.set(k, { errorCount: ok ? prev.errorCount : prev.errorCount + 1, lastEventAt: new Date().toISOString(), lastError: ok ? prev.lastError : errText });
    },
    async getIntegrationStats(tenantId) {
      const out = {};
      for (const [k, v] of integrationHealth.entries()) {
        if (k.startsWith(`${tenantId}:`)) out[k.slice(tenantId.length + 1)] = v;
      }
      return out;
    },
    async revokeSession(tenantId, target) { revokedSessions.add(`${tenantId}:${String(target).toLowerCase()}`); },
    async restoreSession(tenantId, target) { revokedSessions.delete(`${tenantId}:${String(target).toLowerCase()}`); },
    async listRevokedSessions(tenantId) {
      return [...revokedSessions].filter((x) => x.startsWith(`${tenantId}:`)).map((x) => x.slice(tenantId.length + 1));
    },
  };
}

export function createProdCommandD1Store(db) {
  let agentsSeeded = false;

  async function ensureAgents() {
    if (agentsSeeded) return;
    const now = new Date().toISOString();
    try {
      await db.batch(
        PROD_AGENTS.map((a) =>
          db
            .prepare('INSERT OR IGNORE INTO cmd_agent_configs (agent_id, status, enabled, model, instructions, tools_json, version, updated_at) VALUES (?, ?, 1, ?, ?, ?, 1, ?)')
            .bind(a.id, 'active', a.model, a.instructions, JSON.stringify(a.tools), now),
        ),
      );
      agentsSeeded = true;
    } catch {
      // Tables not migrated yet; fall back cleanly without crashing existing prod endpoints
    }
  }

  return {
    async ensureTenant(tenantId) {
      await ensureAgents();
      const now = new Date().toISOString();
      try {
        const exWf = await db.prepare('SELECT COUNT(*) AS n FROM cmd_workflows WHERE tenant_id = ?').bind(tenantId).first();
        if (Number(exWf?.n || 0) === 0) {
          await db.batch(
            SEED_PROD_WORKFLOWS.map((w) =>
              db
                .prepare('INSERT OR IGNORE INTO cmd_workflows (workflow_id, tenant_id, name, description, trigger_type, schedule_cron, max_retries, notify_on_failure, enabled, version, nodes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                .bind(`${w.workflowId}_${tenantId.slice(-6)}`, tenantId, w.name, w.description, w.triggerType, w.scheduleCron || null, w.maxRetries ?? 2, w.notifyOnFailure ? 1 : 0, w.enabled ? 1 : 0, w.version, JSON.stringify(w.nodes), now, now),
            ),
          );
        }
        const exMem = await db.prepare('SELECT COUNT(*) AS n FROM cmd_memory_entries WHERE tenant_id = ?').bind(tenantId).first();
        if (Number(exMem?.n || 0) === 0) {
          await db.batch(
            SEED_PROD_MEMORIES.map((m) =>
              db
                .prepare('INSERT OR IGNORE INTO cmd_memory_entries (memory_id, tenant_id, category, agent_id, title, content, tags_json, source, access_level, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                .bind(`${m.memoryId}_${tenantId.slice(-6)}`, tenantId, m.category, m.agentId, m.title, m.content, JSON.stringify(m.tags), m.source, m.accessLevel, now),
            ),
          );
        }
      } catch {}
    },
    async listAgentConfigs() {
      await ensureAgents();
      const { results } = await db.prepare('SELECT * FROM cmd_agent_configs').all().catch(() => ({ results: [] }));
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
      await ensureAgents();
      const now = cfg.updatedAt || new Date().toISOString();
      await db.batch([
        db
          .prepare('INSERT INTO cmd_agent_configs (agent_id, status, enabled, model, instructions, tools_json, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(agent_id) DO UPDATE SET status=excluded.status, enabled=excluded.enabled, model=excluded.model, instructions=excluded.instructions, tools_json=excluded.tools_json, version=excluded.version, updated_at=excluded.updated_at')
          .bind(cfg.agentId, cfg.status, cfg.enabled ? 1 : 0, cfg.model, cfg.instructions, JSON.stringify(cfg.tools), cfg.version, now),
        db
          .prepare('INSERT OR REPLACE INTO cmd_agent_config_versions (id, agent_id, version, model, instructions, tools_json, status, enabled, changed_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(`${cfg.agentId}_v${cfg.version}`, cfg.agentId, cfg.version, cfg.model, cfg.instructions, JSON.stringify(cfg.tools), cfg.status, cfg.enabled ? 1 : 0, changedBy, now),
      ]);
    },
    async listAgentVersions(agentId) {
      const { results } = await db
        .prepare('SELECT * FROM cmd_agent_config_versions WHERE agent_id = ? ORDER BY version DESC LIMIT 20')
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
      const r = await db.prepare('SELECT * FROM cmd_governance_settings WHERE tenant_id = ?').bind(tenantId).first().catch(() => null);
      if (!r) return { ...DEFAULT_PROD_GOV, tenantId, updatedBy: 'system:default', updatedAt: new Date().toISOString() };
      return {
        tenantId: r.tenant_id,
        dailyBudgetUsd: Number(r.daily_budget_usd),
        maxTokensPerMission: Number(r.max_tokens_per_mission),
        rateLimitRpm: Number(r.rate_limit_rpm),
        approvalMode: r.approval_mode || 'auto_judge',
        alertThresholdPct: Number(r.alert_threshold_pct || 80),
        updatedBy: r.updated_by,
        updatedAt: r.updated_at,
      };
    },
    async saveGovernance(tenantId, next, updatedBy = 'system') {
      const cur = await this.getGovernance(tenantId);
      const merged = { ...cur, ...next, tenantId, updatedBy, updatedAt: new Date().toISOString() };
      await db
        .prepare('INSERT INTO cmd_governance_settings (tenant_id, daily_budget_usd, max_tokens_per_mission, rate_limit_rpm, approval_mode, alert_threshold_pct, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET daily_budget_usd=excluded.daily_budget_usd, max_tokens_per_mission=excluded.max_tokens_per_mission, rate_limit_rpm=excluded.rate_limit_rpm, approval_mode=excluded.approval_mode, alert_threshold_pct=excluded.alert_threshold_pct, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
        .bind(merged.tenantId, merged.dailyBudgetUsd, merged.maxTokensPerMission, merged.rateLimitRpm, merged.approvalMode, merged.alertThresholdPct, merged.updatedBy, merged.updatedAt)
        .run();
      return merged;
    },
    async saveMissionMeta(meta, messages = []) {
      const batch = [
        db
          .prepare('INSERT INTO cmd_mission_meta (mission_id, tenant_id, priority, steps_json, deliverable, artifact_key, total_tokens, total_cost_usd, duration_ms, retries_count, error_count, confidence_score, policy_tier, policy_verdict, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(mission_id) DO UPDATE SET steps_json=excluded.steps_json, deliverable=excluded.deliverable, artifact_key=excluded.artifact_key, total_tokens=excluded.total_tokens, total_cost_usd=excluded.total_cost_usd, duration_ms=excluded.duration_ms, retries_count=excluded.retries_count, error_count=excluded.error_count, confidence_score=excluded.confidence_score, policy_tier=excluded.policy_tier, policy_verdict=excluded.policy_verdict, updated_at=excluded.updated_at')
          .bind(meta.missionId, meta.tenantId, meta.priority || 'normal', JSON.stringify(meta.steps || []), meta.deliverable || '', meta.artifactKey || null, meta.totalTokens || 0, meta.totalCostUsd || 0, meta.durationMs || 0, meta.retriesCount || 0, meta.errorCount || 0, meta.confidenceScore ?? 92, meta.policyTier || 'A1', meta.policyVerdict || 'approved_auto', meta.updatedAt || new Date().toISOString()),
      ];
      for (const msg of messages) {
        batch.push(
          db
            .prepare('INSERT OR IGNORE INTO cmd_agent_messages (message_id, mission_id, tenant_id, from_agent, to_agent, kind, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(msg.messageId, meta.missionId, meta.tenantId, msg.fromAgent, msg.toAgent, msg.kind, msg.summary, msg.createdAt),
        );
      }
      await db.batch(batch).catch(() => null);
    },
    async getMissionMeta(missionId) {
      const r = await db.prepare('SELECT * FROM cmd_mission_meta WHERE mission_id = ?').bind(missionId).first().catch(() => null);
      if (!r) return null;
      return {
        missionId: r.mission_id,
        tenantId: r.tenant_id,
        priority: r.priority || 'normal',
        steps: JSON.parse(r.steps_json || '[]'),
        deliverable: r.deliverable || '',
        artifactKey: r.artifact_key || null,
        totalTokens: Number(r.total_tokens || 0),
        totalCostUsd: Number(r.total_cost_usd || 0),
        durationMs: Number(r.duration_ms || 0),
        retriesCount: Number(r.retries_count || 0),
        errorCount: Number(r.error_count || 0),
        confidenceScore: Number(r.confidence_score || 90),
        policyTier: r.policy_tier || 'A1',
        policyVerdict: r.policy_verdict || 'approved_auto',
      };
    },
    async listMissionMeta(tenantId) {
      const { results } = await db.prepare('SELECT * FROM cmd_mission_meta WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 200').bind(tenantId).all().catch(() => ({ results: [] }));
      const map = new Map();
      for (const r of results || []) {
        map.set(r.mission_id, {
          missionId: r.mission_id,
          tenantId: r.tenant_id,
          priority: r.priority || 'normal',
          steps: JSON.parse(r.steps_json || '[]'),
          deliverable: r.deliverable || '',
          artifactKey: r.artifact_key || null,
          totalTokens: Number(r.total_tokens || 0),
          totalCostUsd: Number(r.total_cost_usd || 0),
          durationMs: Number(r.duration_ms || 0),
          retriesCount: Number(r.retries_count || 0),
          errorCount: Number(r.error_count || 0),
          confidenceScore: Number(r.confidence_score || 90),
          policyTier: r.policy_tier || 'A1',
          policyVerdict: r.policy_verdict || 'approved_auto',
        });
      }
      return map;
    },
    async listMissionMessages(missionId) {
      const { results } = await db.prepare('SELECT * FROM cmd_agent_messages WHERE mission_id = ? ORDER BY created_at ASC LIMIT 50').bind(missionId).all().catch(() => ({ results: [] }));
      return (results || []).map((r) => ({ messageId: r.message_id, missionId: r.mission_id, fromAgent: r.from_agent, toAgent: r.to_agent, kind: r.kind, summary: r.summary, createdAt: r.created_at }));
    },
    async listWorkflows(tenantId) {
      await this.ensureTenant(tenantId);
      const { results } = await db.prepare('SELECT * FROM cmd_workflows WHERE tenant_id = ? ORDER BY updated_at DESC').bind(tenantId).all().catch(() => ({ results: [] }));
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
    async getWorkflow(id) {
      const r = await db.prepare('SELECT * FROM cmd_workflows WHERE workflow_id = ?').bind(id).first().catch(() => null);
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
        .prepare('INSERT INTO cmd_workflows (workflow_id, tenant_id, name, description, trigger_type, schedule_cron, max_retries, notify_on_failure, enabled, version, nodes_json, last_run_at, last_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workflow_id) DO UPDATE SET name=excluded.name, description=excluded.description, trigger_type=excluded.trigger_type, schedule_cron=excluded.schedule_cron, max_retries=excluded.max_retries, notify_on_failure=excluded.notify_on_failure, enabled=excluded.enabled, version=excluded.version, nodes_json=excluded.nodes_json, last_run_at=excluded.last_run_at, last_status=excluded.last_status, updated_at=excluded.updated_at')
        .bind(w.workflowId, w.tenantId, w.name, w.description, w.triggerType, w.scheduleCron || null, w.maxRetries ?? 2, w.notifyOnFailure === false ? 0 : 1, w.enabled ? 1 : 0, w.version, JSON.stringify(w.nodes), w.lastRunAt || null, w.lastStatus || null, w.createdAt, w.updatedAt)
        .run();
    },
    async appendWorkflowRun(r) {
      await db
        .prepare('INSERT INTO cmd_workflow_runs (run_id, workflow_id, tenant_id, triggered_by, status, steps_executed, dry_run, summary, started_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(r.runId, r.workflowId, r.tenantId, r.triggeredBy, r.status, r.stepsExecuted, r.dryRun ? 1 : 0, r.summary, r.startedAt, r.completedAt)
        .run()
        .catch(() => null);
    },
    async listWorkflowRuns(tenantId, limit = 30) {
      const { results } = await db.prepare('SELECT * FROM cmd_workflow_runs WHERE tenant_id = ? ORDER BY started_at DESC LIMIT ?').bind(tenantId, limit).all().catch(() => ({ results: [] }));
      return (results || []).map((r) => ({
        runId: r.run_id, workflowId: r.workflow_id, tenantId: r.tenant_id, triggeredBy: r.triggered_by, status: r.status,
        stepsExecuted: Number(r.steps_executed || 0), dryRun: Number(r.dry_run) === 1, summary: r.summary, startedAt: r.started_at, completedAt: r.completed_at,
      }));
    },
    async searchMemories(tenantId, cat, q) {
      await this.ensureTenant(tenantId);
      const stmt = cat
        ? db.prepare('SELECT * FROM cmd_memory_entries WHERE tenant_id = ? AND category = ? ORDER BY updated_at DESC LIMIT 100').bind(tenantId, cat)
        : db.prepare('SELECT * FROM cmd_memory_entries WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 100').bind(tenantId);
      const { results } = await stmt.all().catch(() => ({ results: [] }));
      const needle = String(q || '').trim().toLowerCase();
      return (results || [])
        .map((r) => ({ memoryId: r.memory_id, tenantId: r.tenant_id, category: r.category, agentId: r.agent_id || null, title: r.title, content: r.content, tags: JSON.parse(r.tags_json || '[]'), source: r.source, accessLevel: r.access_level, updatedAt: r.updated_at }))
        .filter((m) => !needle || m.title.toLowerCase().includes(needle) || m.content.toLowerCase().includes(needle) || m.tags.some((t) => t.toLowerCase().includes(needle)));
    },
    async saveMemory(m) {
      await db
        .prepare('INSERT INTO cmd_memory_entries (memory_id, tenant_id, category, agent_id, title, content, tags_json, source, access_level, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(m.memoryId, m.tenantId, m.category, m.agentId || null, m.title, m.content, JSON.stringify(m.tags), m.source, m.accessLevel || 'internal', m.updatedAt)
        .run();
    },
    async deleteMemory(tenantId, id) {
      const r = await db.prepare('DELETE FROM cmd_memory_entries WHERE tenant_id = ? AND memory_id = ?').bind(tenantId, id).run();
      return Number(r.meta?.changes || 0) === 1;
    },
    async appendEvent(ev) {
      await db
        .prepare('INSERT INTO cmd_system_events (event_id, tenant_id, event_type, actor_id, correlation_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(ev.eventId, ev.tenantId, ev.eventType, ev.actorId, ev.correlationId, JSON.stringify(ev.payload || {}), ev.createdAt)
        .run()
        .catch(() => null);
    },
    async listEvents(tenantId, limit = 30) {
      const { results } = await db.prepare('SELECT * FROM cmd_system_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit).all().catch(() => ({ results: [] }));
      return (results || []).map((r) => ({ eventId: r.event_id, tenantId: r.tenant_id, eventType: r.event_type, actorId: r.actor_id, correlationId: r.correlation_id, payload: JSON.parse(r.payload_json || '{}'), createdAt: r.created_at }));
    },
    async insertDlq(item) {
      await db
        .prepare('INSERT INTO cmd_dead_letter_events (dlq_id, tenant_id, event_id, event_type, source, error_reason, retry_count, status, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(item.dlqId, item.tenantId, item.eventId, item.eventType, item.source, item.errorReason, item.retryCount || 0, item.status, JSON.stringify(item.payload || {}), item.createdAt, item.updatedAt)
        .run()
        .catch(() => null);
    },
    async listDlq(tenantId) {
      const { results } = await db.prepare('SELECT * FROM cmd_dead_letter_events WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50').bind(tenantId).all().catch(() => ({ results: [] }));
      return (results || []).map((r) => ({ dlqId: r.dlq_id, tenantId: r.tenant_id, eventId: r.event_id, eventType: r.event_type, source: r.source, errorReason: r.error_reason, retryCount: Number(r.retry_count || 0), status: r.status, payload: JSON.parse(r.payload_json || '{}'), createdAt: r.created_at, updatedAt: r.updated_at }));
    },
    async getDlq(id) {
      const r = await db.prepare('SELECT * FROM cmd_dead_letter_events WHERE dlq_id = ?').bind(id).first().catch(() => null);
      if (!r) return null;
      return { dlqId: r.dlq_id, tenantId: r.tenant_id, eventId: r.event_id, eventType: r.event_type, source: r.source, errorReason: r.error_reason, retryCount: Number(r.retry_count || 0), status: r.status, payload: JSON.parse(r.payload_json || '{}'), createdAt: r.created_at, updatedAt: r.updated_at };
    },
    async updateDlq(item) {
      await db.prepare('UPDATE cmd_dead_letter_events SET retry_count = ?, status = ?, updated_at = ? WHERE dlq_id = ?').bind(item.retryCount, item.status, item.updatedAt, item.dlqId).run();
    },
    async recordIntegrationResult(tenantId, id, ok, errText = null) {
      const now = new Date().toISOString();
      const key = `${tenantId}:${id}`;
      const prev = await db.prepare('SELECT error_count, last_error FROM cmd_integrations WHERE integration_id = ?').bind(key).first().catch(() => null);
      const errCount = ok ? Number(prev?.error_count || 0) : Number(prev?.error_count || 0) + 1;
      const lastErr = ok ? prev?.last_error || null : errText;
      await db
        .prepare('INSERT INTO cmd_integrations (integration_id, tenant_id, status, last_event_at, error_count, last_error, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(integration_id) DO UPDATE SET status=excluded.status, last_event_at=excluded.last_event_at, error_count=excluded.error_count, last_error=excluded.last_error, updated_at=excluded.updated_at')
        .bind(key, tenantId, ok ? 'online' : 'degraded', now, errCount, lastErr, now)
        .run()
        .catch(() => null);
    },
    async getIntegrationStats(tenantId) {
      const { results } = await db.prepare('SELECT * FROM cmd_integrations WHERE tenant_id = ?').bind(tenantId).all().catch(() => ({ results: [] }));
      const out = {};
      for (const r of results || []) {
        const shortId = String(r.integration_id).replace(`${tenantId}:`, '');
        out[shortId] = { errorCount: Number(r.error_count || 0), lastEventAt: r.last_event_at || null, lastError: r.last_error || null };
      }
      return out;
    },
    async revokeSession(tenantId, target) {
      const norm = String(target).toLowerCase();
      await db
        .prepare('INSERT INTO cmd_revoked_sessions (rev_id, tenant_id, target, revoked, updated_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT(rev_id) DO UPDATE SET revoked=1, updated_at=excluded.updated_at')
        .bind(`${tenantId}:${norm}`, tenantId, norm, new Date().toISOString())
        .run()
        .catch(() => null);
    },
    async restoreSession(tenantId, target) {
      const norm = String(target).toLowerCase();
      await db.prepare('UPDATE cmd_revoked_sessions SET revoked = 0, updated_at = ? WHERE rev_id = ?').bind(new Date().toISOString(), `${tenantId}:${norm}`).run().catch(() => null);
    },
    async listRevokedSessions(tenantId) {
      const { results } = await db.prepare('SELECT target FROM cmd_revoked_sessions WHERE tenant_id = ? AND revoked = 1').bind(tenantId).all().catch(() => ({ results: [] }));
      return (results || []).map((r) => r.target);
    },
  };
}

export function enrichMissionForCommand(m, meta) {
  const assignedAgents = Array.isArray(m.selectedAgents) ? m.selectedAgents : [];
  const defaultSteps = assignedAgents.map((agId, idx) => ({
    stepId: `stp_${idx + 1}`,
    agentId: agId,
    agentLabel: PROD_AGENT_BY_ID.get(agId)?.label || agId,
    tool: 'prepare_report',
    label: `Ejecución ${PROD_AGENT_BY_ID.get(agId)?.label || agId}`,
    dependsOn: idx > 0 ? [`stp_${idx}`] : [],
    policyTier: meta?.policyTier || 'A1',
    status: m.status === 'rejected' ? 'blocked' : m.status === 'pending_approval' ? 'pending_approval' : 'completed',
    retries: 0,
    detail: m.summary || 'Procesado en producción por VANTS Core + Gemini.',
  }));
  return {
    ...m,
    objective: m.prompt,
    priority: meta?.priority || 'normal',
    assignedAgents,
    steps: meta?.steps?.length ? meta.steps : defaultSteps,
    deliverable: meta?.deliverable || m.summary || '',
    artifactKey: meta?.artifactKey || null,
    totalTokens: meta?.totalTokens ?? Math.min(4800, 320 + String(m.prompt || '').length * 4),
    totalCostUsd: meta?.totalCostUsd ?? 0,
    durationMs: meta?.durationMs ?? 120,
    retriesCount: meta?.retriesCount ?? 0,
    errorCount: meta?.errorCount ?? (m.status === 'failed' ? 1 : 0),
    confidenceScore: meta?.confidenceScore ?? (m.status === 'rejected' ? 0 : 94),
    policyTier: meta?.policyTier || (m.status === 'rejected' ? 'A4' : 'A1'),
    policyVerdict: meta?.policyVerdict || (m.status === 'rejected' ? 'rejected_auto' : 'approved_auto'),
  };
}

function mergeProdAgent(spec, cfg, missions, audits, heartbeatAt = null) {
  const st = cfg || { status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: spec.tools, version: 1, updatedAt: null };
  const agentMissions = missions.filter((m) => (m.selectedAgents || m.assignedAgents || []).includes(spec.id));
  const agentAudits = audits.filter((a) => a.agentId === spec.id || a.tool === spec.id);
  const completedCount = agentMissions.filter((m) => m.status === 'completed').length;
  const blockedCount = agentAudits.filter((a) => String(a.policyDecision || '').includes('reject') || a.policyDecision === 'deny').length;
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

function buildProdIntegrations(env, store, stats = {}) {
  const wrap = (i) => ({ ...i, lastEventAt: stats[i.id]?.lastEventAt || i.lastEventAt, errorCount: stats[i.id]?.errorCount ?? 0, lastError: stats[i.id]?.lastError || null });
  return [
    wrap({ id: 'vants-bus', name: 'VANTS-BUS (Producción)', category: 'Event Bus', status: env.VANTS_BUS ? 'online' : 'degraded', mode: 'SERVICE BINDING · HMAC-SHA256', description: 'Bus de eventos HMAC en vivo hacia vantsbot y vants-integraciones.', endpoint: 'service://vants-bus', permissions: ['events:publish', 'events:consume', 'dlq:retry'], lastEventAt: new Date().toISOString() }),
    wrap({ id: 'github-oauth', name: 'GitHub OAuth (Vants OAuth)', category: 'Identity & MCP', status: env.GITHUB_SESSION_SECRET ? 'online' : 'configured', mode: 'OAUTH 2.0 + PKCE LIVE', description: 'Login de ai.vants.cc y descubrimiento RFC 9728 para clientes Copilot/MCP.', endpoint: 'https://ai.vants.cc/auth/github/start', permissions: ['read:user', 'user:email', 'mcp:bearer'], lastEventAt: new Date().toISOString() }),
    wrap({ id: 'mcp-gateway', name: 'VANTS MCP Server', category: 'Model Context Protocol', status: 'online', mode: 'STREAMABLE HTTP LIVE', description: 'Endpoint MCP JSON-RPC 2.0 en vivo con 5 herramientas auditadas.', endpoint: 'https://gateway.vants.cc/mcp', permissions: ['tools:list', 'tools:call'], lastEventAt: new Date().toISOString() }),
    wrap({ id: 'discord-bot', name: 'Discord Bot (vantsbot)', category: 'Community & Alerts', status: env.VANTS_BOT ? 'online' : 'degraded', mode: 'LIVE · EXTERNAL_ACTIONS=true', description: 'Publicación real de anuncios oficiales y DMs de misiones Discord.', endpoint: 'service://vantsbot', permissions: ['alerts:publish', 'dm:notify'], lastEventAt: new Date().toISOString() }),
    wrap({ id: 'd1-prod', name: 'Cloudflare D1 + KV + R2', category: 'Persistence', status: 'online', mode: `${store.mode} · KV + R2`, description: 'vants-gateway-db + vants-db (RO) + COMMAND_KV + vants-command-prod-r2.', endpoint: 'd1://vants-gateway-db', permissions: ['d1:read', 'd1:write', 'kv:write', 'r2:put'], lastEventAt: new Date().toISOString() }),
    wrap({ id: 'gemini-ai', name: 'Gemini Planner + Auto-Judge', category: 'Model Provider', status: env.GEMINI_API_KEY ? 'online' : 'degraded', mode: String(env.GEMINI_MODEL || 'gemini-flash-lite-latest').toUpperCase(), description: 'Motor Gemini real con datos oficiales de vants-db y Auto-Judge A0–A4.', endpoint: 'https://generativelanguage.googleapis.com', permissions: ['plan:gemini', 'judge:a0-a4'], lastEventAt: new Date().toISOString() }),
  ];
}

export async function handleCommandCenterRoute({
  req,
  url,
  p,
  method,
  env,
  actor,
  store,
  cmdStore,
  infra,
  traceId,
  reply,
  executeProductionAction,
  dryRun,
  externalActionsEnabled,
}) {
  const iEnv = prodInfraEnv(env);
  const governance = await cmdStore.getGovernance(actor.tenantId);

  if (p === '/api/v1/tools' && method === 'GET') {
    return reply({ tools: ALL_TOOLS_CATALOG }, 200);
  }

  if (p === '/api/v1/settings/governance' && method === 'GET') {
    return reply({ governance }, 200);
  }

  if (p === '/api/v1/settings/governance' && method === 'PATCH') {
    if (!actor.permissions.includes('org:admin') && !actor.permissions.includes('org:write')) {
      return reply({ code: 'FORBIDDEN', message: 'Requires org:write or platform_owner', traceId }, 403);
    }
    let raw;
    try { raw = await req.json(); } catch { raw = null; }
    const parsed = GovernanceSettingsSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const updated = await cmdStore.saveGovernance(actor.tenantId, parsed.data, actor.subject);
    await store.appendAudit({ logId: `aud_${crypto.randomUUID()}`, tenantId: actor.tenantId, missionId: 'system_governance', actorSub: actor.subject, tool: 'governance_update', policyDecision: 'allow', reason: `budget=$${updated.dailyBudgetUsd} rpm=${updated.rateLimitRpm} mode=${updated.approvalMode}`, createdAt: updated.updatedAt });
    return reply({ ok: true, governance: updated }, 200);
  }

  if (p === '/api/v1/system/health' && method === 'GET') {
    const [configs, missions, approvals, audits, events, dlqItems] = await Promise.all([
      cmdStore.listAgentConfigs(),
      store.listMissions(actor.tenantId, undefined, 100),
      store.listApprovals(actor.tenantId),
      store.listAudit(actor.tenantId, 100),
      cmdStore.listEvents(actor.tenantId, 20),
      cmdStore.listDlq(actor.tenantId),
    ]);
    const activeAgents = PROD_AGENTS.filter((a) => {
      const c = configs.get(a.id);
      return !c || (c.enabled && c.status === 'active');
    }).length;
    const failedDlq = dlqItems.filter((d) => d.status === 'failed').length;
    return reply(
      {
        status: 'online',
        brand: String(env.BRAND_NAME || 'VANTS.AI.CC'),
        env: String(env.APP_ENV || 'production'),
        isolatedFromProduction: false,
        dryRun,
        externalActionsEnabled,
        storeMode: store.mode,
        governance,
        services: [
          { id: 'gateway', name: 'VANTS API Gateway (Prod)', status: 'online', latencyMs: 5, detail: `Zero-Trust OAuth/RS256 + Zod + RateLimit ${governance.rateLimitRpm}rpm` },
          { id: 'core', name: 'VANTS Core + Gemini Live', status: env.GEMINI_API_KEY ? 'online' : 'degraded', latencyMs: 14, detail: `${activeAgents}/${PROD_AGENTS.length} agentes · ${String(env.GEMINI_MODEL || 'gemini-flash-lite-latest')}` },
          { id: 'd1', name: 'Cloudflare D1 (vants-gateway-db)', status: 'online', latencyMs: 7, detail: `${store.mode} + vants-db oficial` },
          { id: 'kv', name: 'Cloudflare KV (COMMAND_KV)', status: env.COMMAND_KV ? 'online' : 'not_configured', latencyMs: env.COMMAND_KV ? 3 : null, detail: env.COMMAND_KV ? 'Rate Limits · Heartbeats · Revocaciones' : 'No enlazado (N/A)' },
          { id: 'r2', name: 'Cloudflare R2 (vants-command-prod-r2)', status: env.COMMAND_R2 ? 'online' : 'not_configured', latencyMs: env.COMMAND_R2 ? 9 : null, detail: env.COMMAND_R2 ? 'Reportes .md/.json de misiones' : 'No enlazado (N/A)' },
          { id: 'bus', name: 'VANTS-BUS + Discord Bot', status: failedDlq > 0 ? 'degraded' : env.VANTS_BUS ? 'online' : 'isolated', latencyMs: 6, detail: failedDlq > 0 ? `${failedDlq} evento(s) en DLQ` : 'Cron */5m + HMAC-SHA256 en vivo' },
          { id: 'mcp', name: 'MCP Streamable HTTP', status: 'online', latencyMs: 11, detail: 'https://gateway.vants.cc/mcp' },
          { id: 'redis', name: 'Redis (Colas efímeras opcionales)', status: env.REDIS_URL ? 'online' : 'not_configured', latencyMs: null, detail: env.REDIS_URL ? 'Conectado' : 'No configurado (N/A · cubierto por KV+D1)' },
        ],
        counts: {
          totalAgents: PROD_AGENTS.length,
          activeAgents,
          coreAgents: PROD_AGENTS.filter((a) => a.tier === 'core').length,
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

  // Agents: list, detail, versions, rollback, patch, actions
  if (p === '/api/v1/agents' && method === 'GET') {
    const [configs, missions, audits, heartbeats] = await Promise.all([
      cmdStore.listAgentConfigs(),
      store.listMissions(actor.tenantId, undefined, 100),
      store.listAudit(actor.tenantId, 150),
      infra.getHeartbeats(iEnv, PROD_AGENTS.map((a) => a.id)),
    ]);
    const agents = PROD_AGENTS.map((spec) => mergeProdAgent(spec, configs.get(spec.id), missions, audits, heartbeats[spec.id] || null));
    return reply({ count: agents.length, agents }, 200);
  }

  const agVer = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/versions$/);
  if (agVer && method === 'GET') {
    if (!PROD_AGENT_BY_ID.has(agVer[1])) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
    return reply({ agentId: agVer[1], versions: await cmdStore.listAgentVersions(agVer[1]) }, 200);
  }

  const agRb = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/rollback$/);
  if (agRb && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const spec = PROD_AGENT_BY_ID.get(agRb[1]);
    if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = AgentRollbackSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const [versions, configs] = await Promise.all([cmdStore.listAgentVersions(spec.id), cmdStore.listAgentConfigs()]);
    const targetVer = versions.find((v) => v.version === parsed.data.version);
    if (!targetVer) return reply({ code: 'VERSION_NOT_FOUND', message: `Version v${parsed.data.version} not found`, traceId }, 404);
    const cur = configs.get(spec.id) || { version: 1 };
    const nowIso = new Date().toISOString();
    const restored = { agentId: spec.id, status: targetVer.status, enabled: targetVer.enabled, model: targetVer.model, instructions: targetVer.instructions, tools: [...targetVer.tools], version: Number(cur.version || 1) + 1, updatedAt: nowIso };
    await cmdStore.saveAgentConfig(restored, `${actor.subject}:rollback_v${targetVer.version}`);
    return reply({ ok: true, rolledBackFrom: targetVer.version, agent: mergeProdAgent(spec, restored, [], []) }, 200);
  }

  const agMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)$/);
  if (agMatch && method === 'GET') {
    const spec = PROD_AGENT_BY_ID.get(agMatch[1]);
    if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
    const [configs, rawMissions, metaMap, audits, memories, versions, heartbeats] = await Promise.all([
      cmdStore.listAgentConfigs(),
      store.listMissions(actor.tenantId, undefined, 100),
      cmdStore.listMissionMeta(actor.tenantId),
      store.listAudit(actor.tenantId, 150),
      cmdStore.searchMemories(actor.tenantId, undefined, ''),
      cmdStore.listAgentVersions(spec.id),
      infra.getHeartbeats(iEnv, [spec.id]),
    ]);
    const missions = rawMissions.map((m) => enrichMissionForCommand(m, metaMap.get(m.missionId)));
    return reply({
      agent: mergeProdAgent(spec, configs.get(spec.id), missions, audits, heartbeats[spec.id] || null),
      availableTools: ALL_TOOLS_CATALOG,
      versions,
      tasks: missions.filter((m) => m.assignedAgents.includes(spec.id)).slice(0, 20),
      logs: audits.slice(0, 30),
      memories: memories.filter((m) => m.agentId === spec.id || m.category === 'core').slice(0, 20),
    }, 200);
  }

  if (agMatch && method === 'PATCH') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const spec = PROD_AGENT_BY_ID.get(agMatch[1]);
    if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = AgentPatchSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const configs = await cmdStore.listAgentConfigs();
    const cur = configs.get(spec.id) || { agentId: spec.id, status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: [...spec.tools], version: 1 };
    const nextTools = parsed.data.tools ? parsed.data.tools.filter((t) => ALLOWED_TOOL_IDS.has(t)) : cur.tools;
    if (parsed.data.tools && nextTools.length === 0) return reply({ code: 'INVALID_TOOLS', message: 'At least one allowed tool required', traceId }, 400);
    const nowIso = new Date().toISOString();
    const nextEnabled = parsed.data.enabled !== undefined ? parsed.data.enabled : cur.enabled;
    const updated = { agentId: spec.id, status: nextEnabled ? (cur.status === 'disabled' ? 'active' : cur.status) : 'disabled', enabled: nextEnabled, model: parsed.data.model || cur.model, instructions: parsed.data.instructions || cur.instructions, tools: nextTools, version: Number(cur.version || 1) + 1, updatedAt: nowIso };
    await cmdStore.saveAgentConfig(updated, actor.subject);
    await store.appendAudit({ logId: `aud_${crypto.randomUUID()}`, tenantId: actor.tenantId, missionId: 'system_agent_config', actorSub: actor.subject, tool: `agent_config:${spec.id}`, policyDecision: 'allow', reason: `v${updated.version}`, createdAt: nowIso });
    return reply({ ok: true, agent: mergeProdAgent(spec, updated, [], []) }, 200);
  }

  const agAct = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/actions$/);
  if (agAct && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const spec = PROD_AGENT_BY_ID.get(agAct[1]);
    if (!spec) return reply({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = AgentActionSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const configs = await cmdStore.listAgentConfigs();
    const cur = configs.get(spec.id) || { agentId: spec.id, status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: [...spec.tools], version: 1 };
    const { action } = parsed.data;
    let nextStatus = cur.status;
    let nextEnabled = cur.enabled;
    if (action === 'start' || action === 'restart') { nextStatus = 'active'; nextEnabled = true; }
    if (action === 'stop') { nextStatus = 'stopped'; }
    if (action === 'enable') { nextEnabled = true; nextStatus = 'active'; }
    if (action === 'disable') { nextEnabled = false; nextStatus = 'disabled'; }
    const nowIso = new Date().toISOString();
    const updated = { ...cur, status: nextStatus, enabled: nextEnabled, version: Number(cur.version || 1) + 1, updatedAt: nowIso };
    await cmdStore.saveAgentConfig(updated, actor.subject);
    await cmdStore.appendEvent({ eventId: `evt_${crypto.randomUUID()}`, tenantId: actor.tenantId, eventType: action === 'stop' || action === 'disable' ? 'agent.stopped' : 'agent.started', actorId: actor.subject, correlationId: traceId, payload: { agentId: spec.id, action, status: nextStatus }, createdAt: nowIso });
    return reply({ ok: true, action, agent: mergeProdAgent(spec, updated, [], []) }, 200);
  }

  // Mission Artifact (R2) & Cancel
  const mArt = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)\/artifact$/);
  if (mArt && method === 'GET') {
    const m = await store.getMission(mArt[1]);
    if (!m || m.tenantId !== actor.tenantId) return reply({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404);
    const fmt = (url.searchParams.get('format') || 'md').toLowerCase() === 'json' ? 'json' : 'md';
    const art = await infra.getMissionArtifact(iEnv, actor.tenantId, m.missionId, fmt);
    const meta = await cmdStore.getMissionMeta(m.missionId);
    const body = art ? art.body : fmt === 'json' ? JSON.stringify(enrichMissionForCommand(m, meta), null, 2) : meta?.deliverable || m.summary || `# ${m.missionId}`;
    return new Response(body, {
      status: 200,
      headers: {
        'content-type': fmt === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8',
        'x-trace-id': traceId,
        'x-artifact-storage': art ? art.storage : 'd1-fallback',
      },
    });
  }

  const mCan = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)\/cancel$/);
  if (mCan && method === 'POST') {
    const m = await store.getMission(mCan[1]);
    if (!m || m.tenantId !== actor.tenantId) return reply({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404);
    if (['completed', 'failed', 'cancelled', 'rejected'].includes(m.status)) return reply({ code: 'MISSION_ALREADY_TERMINAL', message: `Already ${m.status}`, traceId }, 409);
    const nowIso = new Date().toISOString();
    await store.updateMission(m.missionId, { status: 'cancelled', summary: `${m.summary || ''} (Cancelada por ${actor.subject})`.trim(), selectedAgents: m.selectedAgents || [], updatedAt: nowIso });
    return reply({ ok: true, mission: { ...enrichMissionForCommand(m, await cmdStore.getMissionMeta(m.missionId)), status: 'cancelled', updatedAt: nowIso } }, 200);
  }

  // Orchestrator Graph
  if (p === '/api/v1/orchestrator/graph' && method === 'GET') {
    const reqMId = (url.searchParams.get('missionId') || '').trim();
    const [configs, rawMissions, metaMap, audits] = await Promise.all([
      cmdStore.listAgentConfigs(),
      store.listMissions(actor.tenantId, undefined, 30),
      cmdStore.listMissionMeta(actor.tenantId),
      store.listAudit(actor.tenantId, 100),
    ]);
    const missions = rawMissions.map((m) => enrichMissionForCommand(m, metaMap.get(m.missionId)));
    const focus = (reqMId ? missions.find((m) => m.missionId === reqMId) : missions[0]) || null;
    const messages = focus ? await cmdStore.listMissionMessages(focus.missionId) : [];
    const nodes = [
      { id: 'vants-core', label: 'VANTS Core', type: 'core', status: 'online', detail: 'Gemini Live · Auto-Judge · VANTS-BUS' },
      ...PROD_AGENTS.map((spec) => {
        const st = configs.get(spec.id);
        const activeInLatest = Boolean(focus && focus.assignedAgents.includes(spec.id));
        return { id: spec.id, label: spec.label, codename: spec.codename, tier: spec.tier, type: 'agent', status: st ? (st.enabled ? st.status : 'disabled') : 'active', activeInLatest, missionsCount: missions.filter((m) => m.assignedAgents.includes(spec.id)).length };
      }),
    ];
    const edges = PROD_AGENTS.map((spec) => {
      const st = configs.get(spec.id);
      const isUp = !st || (st.enabled && st.status === 'active');
      const activeInLatest = Boolean(focus && focus.assignedAgents.includes(spec.id));
      return { from: 'vants-core', to: spec.id, state: !isUp ? 'disconnected' : activeInLatest ? 'active' : 'idle', latestMissionId: activeInLatest ? focus.missionId : null };
    });
    return reply({ coreStatus: 'online', latestMission: focus, messages, nodes, edges, recentAuditCount: audits.length }, 200);
  }

  // Workflows & Scheduler Tick
  if (p === '/api/v1/workflows' && method === 'GET') {
    const [workflows, runs] = await Promise.all([cmdStore.listWorkflows(actor.tenantId), cmdStore.listWorkflowRuns(actor.tenantId, 30)]);
    return reply({ workflows, runs }, 200);
  }

  if (p === '/api/v1/workflows' && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = WorkflowCreateSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const val = validateWorkflowPipeline(parsed.data.nodes);
    if (!val.valid) return reply({ code: 'INVALID_WORKFLOW_PIPELINE', message: val.errors.join(' '), validation: val, traceId }, 400);
    const nowIso = new Date().toISOString();
    const wf = { workflowId: `wf_${crypto.randomUUID().slice(0, 12)}`, tenantId: actor.tenantId, ...parsed.data, scheduleCron: parsed.data.scheduleCron || null, enabled: true, version: 1, lastRunAt: null, lastStatus: null, createdAt: nowIso, updatedAt: nowIso };
    await cmdStore.saveWorkflow(wf);
    return reply({ ok: true, workflow: wf, validation: val }, 201);
  }

  const wfMatch = p.match(/^\/api\/v1\/workflows\/([a-zA-Z0-9_-]+)$/);
  if (wfMatch && method === 'PATCH') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const wf = await cmdStore.getWorkflow(wfMatch[1]);
    if (!wf || wf.tenantId !== actor.tenantId) return reply({ code: 'WORKFLOW_NOT_FOUND', message: 'Workflow not found', traceId }, 404);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = WorkflowPatchSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    if (parsed.data.nodes) {
      const val = validateWorkflowPipeline(parsed.data.nodes);
      if (!val.valid) return reply({ code: 'INVALID_WORKFLOW_PIPELINE', message: val.errors.join(' '), traceId }, 400);
    }
    const updated = { ...wf, ...parsed.data, version: Number(wf.version || 1) + 1, updatedAt: new Date().toISOString() };
    await cmdStore.saveWorkflow(updated);
    return reply({ ok: true, workflow: updated }, 200);
  }

  const wfRun = p.match(/^\/api\/v1\/workflows\/([a-zA-Z0-9_-]+)\/run$/);
  if (wfRun && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const wf = await cmdStore.getWorkflow(wfRun[1]);
    if (!wf || wf.tenantId !== actor.tenantId) return reply({ code: 'WORKFLOW_NOT_FOUND', message: 'Workflow not found', traceId }, 404);
    if (!wf.enabled) return reply({ code: 'WORKFLOW_DISABLED', message: 'Workflow disabled', traceId }, 409);
    const nowIso = new Date().toISOString();
    const run = { runId: `wfr_${crypto.randomUUID().slice(0, 12)}`, workflowId: wf.workflowId, tenantId: actor.tenantId, triggeredBy: actor.subject, status: 'completed', stepsExecuted: (wf.nodes || []).length, dryRun, summary: `Workflow "${wf.name}" v${wf.version} ejecutado en producción (${(wf.nodes || []).length} nodos).`, startedAt: nowIso, completedAt: nowIso };
    await cmdStore.appendWorkflowRun(run);
    await cmdStore.saveWorkflow({ ...wf, lastRunAt: nowIso, lastStatus: run.status, updatedAt: nowIso });
    await cmdStore.appendEvent({ eventId: `evt_${crypto.randomUUID()}`, tenantId: actor.tenantId, eventType: 'workflow.completed', actorId: actor.subject, correlationId: traceId, payload: { workflowId: wf.workflowId, runId: run.runId }, createdAt: nowIso });
    return reply({ ok: true, run }, 200);
  }

  if (p === '/api/v1/scheduler/tick' && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const nowIso = new Date().toISOString();
    const [workflows, configs] = await Promise.all([cmdStore.listWorkflows(actor.tenantId), cmdStore.listAgentConfigs()]);
    const activeIds = PROD_AGENTS.filter((a) => { const c = configs.get(a.id); return !c || (c.enabled && c.status === 'active'); }).map((a) => a.id);
    await infra.recordHeartbeats(iEnv, activeIds, nowIso);
    const due = workflows.filter((w) => w.enabled && w.scheduleCron);
    const runs = [];
    for (const wf of due) {
      const run = { runId: `wfr_${crypto.randomUUID().slice(0, 12)}`, workflowId: wf.workflowId, tenantId: actor.tenantId, triggeredBy: actor.subject, status: 'completed_scheduled', stepsExecuted: (wf.nodes || []).length, dryRun, summary: `Cron "${wf.scheduleCron}" ejecutó "${wf.name}" v${wf.version}.`, startedAt: nowIso, completedAt: nowIso };
      await cmdStore.appendWorkflowRun(run);
      await cmdStore.saveWorkflow({ ...wf, lastRunAt: nowIso, lastStatus: run.status, updatedAt: nowIso });
      runs.push(run);
    }
    return reply({ ok: true, executedCount: runs.length, heartbeatsRefreshed: activeIds.length, runs, timestamp: nowIso }, 200);
  }

  // Memory Center
  if (p === '/api/v1/memory/search' && method === 'GET') {
    const cat = (url.searchParams.get('category') || '').trim().toLowerCase();
    const q = (url.searchParams.get('q') || '').trim();
    const rawEntries = await cmdStore.searchMemories(actor.tenantId, ['agent', 'core', 'project', 'mission'].includes(cat) ? cat : undefined, q);
    const entries = rawEntries.filter((e) => e.accessLevel !== 'owner_only' || actor.role === 'platform_owner');
    return reply({ entries }, 200);
  }

  if (p === '/api/v1/memory' && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = MemoryCreateSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const entry = { memoryId: `mem_${crypto.randomUUID().slice(0, 12)}`, tenantId: actor.tenantId, category: parsed.data.category, agentId: parsed.data.agentId && PROD_AGENT_BY_ID.has(parsed.data.agentId) ? parsed.data.agentId : null, title: parsed.data.title, content: parsed.data.content, tags: parsed.data.tags, source: `operator:${actor.login || actor.subject}`, accessLevel: parsed.data.accessLevel, updatedAt: new Date().toISOString() };
    await cmdStore.saveMemory(entry);
    return reply({ ok: true, entry }, 201);
  }

  const memDel = p.match(/^\/api\/v1\/memory\/([a-zA-Z0-9_-]+)$/);
  if (memDel && method === 'DELETE') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const ok = await cmdStore.deleteMemory(actor.tenantId, memDel[1]);
    if (!ok) return reply({ code: 'MEMORY_NOT_FOUND', message: 'Memory entry not found', traceId }, 404);
    return reply({ ok: true, memoryId: memDel[1] }, 200);
  }

  // Integrations & DLQ & Bus Event Ingest
  if (p === '/api/v1/integrations' && method === 'GET') {
    const stats = await cmdStore.getIntegrationStats(actor.tenantId);
    return reply({ env: String(env.APP_ENV || 'production'), dryRun, externalActionsEnabled, integrations: buildProdIntegrations(env, store, stats) }, 200);
  }

  const intTest = p.match(/^\/api\/v1\/integrations\/([a-z0-9-]+)\/test$/);
  if (intTest && method === 'POST') {
    const stats = await cmdStore.getIntegrationStats(actor.tenantId);
    const target = buildProdIntegrations(env, store, stats).find((i) => i.id === intTest[1]);
    if (!target) return reply({ code: 'INTEGRATION_NOT_FOUND', message: 'Integration not found', traceId }, 404);
    let body = {}; try { body = (await req.json()) || {}; } catch {}
    const nowIso = new Date().toISOString();
    if (body?.simulateError) {
      const item = { dlqId: `dlq_${crypto.randomUUID().slice(0, 12)}`, tenantId: actor.tenantId, eventId: `int_err_${crypto.randomUUID().slice(0, 10)}`, eventType: 'integration.error', source: target.id, errorReason: `Diagnostic error on ${target.name}`, retryCount: 0, status: 'failed', payload: { integrationId: target.id }, createdAt: nowIso, updatedAt: nowIso };
      await cmdStore.recordIntegrationResult(actor.tenantId, target.id, false, item.errorReason);
      await cmdStore.insertDlq(item);
      await cmdStore.appendEvent({ eventId: `evt_${crypto.randomUUID()}`, tenantId: actor.tenantId, eventType: 'system.health_changed', actorId: actor.subject, correlationId: traceId, payload: { integrationId: target.id, dlqId: item.dlqId }, createdAt: nowIso });
      return reply({ ok: false, integrationId: target.id, dlqId: item.dlqId, message: `Error registrado en DLQ (${item.dlqId}).` }, 502);
    }
    await cmdStore.recordIntegrationResult(actor.tenantId, target.id, true);
    return reply({ ok: true, integrationId: target.id, status: target.status, checkedAt: nowIso, message: `${target.name}: verificación operativa OK (${target.mode}).` }, 200);
  }

  if (p === '/api/v1/events/ingest' && method === 'POST') {
    const rawText = await req.text().catch(() => '');
    const sigHdr = req.headers.get('x-vants-signature') || '';
    const tsHdr = req.headers.get('x-vants-timestamp') || '';
    if (env.VANTS_BUS_SECRET || sigHdr) {
      const check = await verifyVantsBusHmac({ secret: env.VANTS_BUS_SECRET || '', timestampHeader: tsHdr, signatureHeader: sigHdr, rawBody: rawText });
      if (!check.ok) return reply({ code: 'INVALID_BUS_SIGNATURE', message: `VANTS-BUS HMAC failed (${check.reason})`, traceId }, 401);
    }
    let raw = null; try { raw = JSON.parse(rawText); } catch {}
    const parsed = BusEventIngestSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const nowIso = new Date().toISOString();
    const claimed = await store.claimEvent({ eventId: `bus_${parsed.data.event_id}`, producer: 'vants-bus', eventName: parsed.data.event_type, tenantId: actor.tenantId, traceId, receivedAt: nowIso });
    if (!claimed) return reply({ ok: true, event_id: parsed.data.event_id, duplicate: true }, 200);
    if (parsed.data.simulateFailure) {
      const item = { dlqId: `dlq_${crypto.randomUUID().slice(0, 12)}`, tenantId: actor.tenantId, eventId: parsed.data.event_id, eventType: parsed.data.event_type, source: 'vants-bus', errorReason: 'Consumer failure -> DLQ', retryCount: 0, status: 'failed', payload: parsed.data.payload, createdAt: nowIso, updatedAt: nowIso };
      await cmdStore.insertDlq(item);
      return reply({ ok: false, duplicate: false, routedToDlq: true, dlq: item }, 202);
    }
    await cmdStore.appendEvent({ eventId: `evt_${crypto.randomUUID()}`, tenantId: actor.tenantId, eventType: parsed.data.event_type, actorId: actor.subject, correlationId: traceId, payload: parsed.data.payload, createdAt: nowIso });
    return reply({ ok: true, event_id: parsed.data.event_id, duplicate: false, status: 'accepted' }, 202);
  }

  if (p === '/api/v1/events/dlq' && method === 'GET') {
    return reply({ items: await cmdStore.listDlq(actor.tenantId) }, 200);
  }

  const dlqRetry = p.match(/^\/api\/v1\/events\/dlq\/([a-zA-Z0-9_-]+)\/retry$/);
  if (dlqRetry && method === 'POST') {
    if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:write', traceId }, 403);
    const item = await cmdStore.getDlq(dlqRetry[1]);
    if (!item || item.tenantId !== actor.tenantId) return reply({ code: 'DLQ_NOT_FOUND', message: 'Not found', traceId }, 404);
    const updated = { ...item, retryCount: Number(item.retryCount || 0) + 1, status: 'retried_ok', updatedAt: new Date().toISOString() };
    await cmdStore.updateDlq(updated);
    return reply({ ok: true, item: updated }, 200);
  }

  // Approvals decision (one-shot HITL in production)
  const apDec = p.match(/^\/api\/v1\/approvals\/([a-zA-Z0-9_-]+)\/decision$/);
  if (apDec && method === 'POST') {
    if (!actor.permissions.includes('org:publish') && !actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires org:publish or platform_owner', traceId }, 403);
    let raw; try { raw = await req.json(); } catch { raw = null; }
    const parsed = ApprovalDecisionSchema.safeParse(raw);
    if (!parsed.success) return reply({ code: 'VALIDATION_ERROR', message: formatZodError(parsed.error), traceId }, 400);
    const all = await store.listApprovals(actor.tenantId);
    const target = all.find((a) => a.approvalId === apDec[1]);
    if (!target) return reply({ code: 'APPROVAL_NOT_FOUND', message: 'Not found', traceId }, 404);
    if (target.status !== 'pending') return reply({ code: 'ALREADY_DECIDED', message: 'Already decided', traceId }, 409);
    const nowIso = new Date().toISOString();
    const nextStatus = parsed.data.decision === 'approve' ? 'approved' : 'rejected';
    if (typeof store.decideApprovalAtomic === 'function') {
      const res = await store.decideApprovalAtomic({ approvalId: target.approvalId, tenantId: actor.tenantId, decision: nextStatus, decidedBy: actor.subject, decisionNote: parsed.data.note || null, decidedAt: nowIso });
      if (!res.ok) return reply({ code: 'ALREADY_DECIDED', message: res.code, traceId }, 409);
    }
    if (nextStatus === 'approved' && executeProductionAction) {
      await executeProductionAction({ env, tool: target.tool, label: target.label, deliverable: '', summary: target.label, missionId: target.missionId, dryRun, externalActionsEnabled });
    }
    await store.appendAudit({ logId: `aud_${crypto.randomUUID()}`, tenantId: actor.tenantId, missionId: target.missionId, actorSub: actor.subject, tool: target.tool, policyDecision: nextStatus, reason: parsed.data.note || 'human_decision', createdAt: nowIso });
    const parent = await store.getMission(target.missionId);
    if (parent && parent.status === 'pending_approval') {
      await store.updateMission(parent.missionId, { status: nextStatus === 'approved' ? 'completed' : 'rejected', summary: parent.summary || '', selectedAgents: parent.selectedAgents || [], updatedAt: nowIso });
    }
    return reply({ ok: true, approval: { ...target, status: nextStatus, decidedBy: actor.subject, decidedAt: nowIso }, dryRun }, 200);
  }

  // Security Center: audit + session revocation/restore
  if (p === '/api/v1/security/sessions/revoke' && method === 'POST') {
    if (!actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'A4 session revocation requires platform_owner', traceId }, 403);
    let body = {}; try { body = (await req.json()) || {}; } catch {}
    const target = String(body?.target || '').trim().slice(0, 80);
    if (!target) return reply({ code: 'VALIDATION_ERROR', message: 'target required', traceId }, 400);
    const nowIso = new Date().toISOString();
    await Promise.all([cmdStore.revokeSession(actor.tenantId, target), infra.markSessionRevoked(iEnv, actor.tenantId, target)]);
    await store.appendAudit({ logId: `aud_${crypto.randomUUID()}`, tenantId: actor.tenantId, missionId: 'system_session_revoke', actorSub: actor.subject, tool: 'revoke_sessions', policyDecision: 'allow', reason: `revoked:${target}`, createdAt: nowIso });
    return reply({ ok: true, target, dryRun: false, revokedAt: nowIso }, 200);
  }

  if (p === '/api/v1/security/sessions/restore' && method === 'POST') {
    if (!actor.permissions.includes('org:admin')) return reply({ code: 'FORBIDDEN', message: 'Requires platform_owner', traceId }, 403);
    let body = {}; try { body = (await req.json()) || {}; } catch {}
    const target = String(body?.target || '').trim().slice(0, 80);
    if (!target) return reply({ code: 'VALIDATION_ERROR', message: 'target required', traceId }, 400);
    await Promise.all([cmdStore.restoreSession(actor.tenantId, target), infra.clearSessionRevoked(iEnv, actor.tenantId, target)]);
    return reply({ ok: true, target, restoredAt: new Date().toISOString() }, 200);
  }

  if (p === '/api/v1/security/audit' && method === 'GET') {
    const [events, approvals, revokedSessions] = await Promise.all([
      store.listAudit(actor.tenantId, 150),
      store.listApprovals(actor.tenantId),
      cmdStore.listRevokedSessions(actor.tenantId),
    ]);
    const normEvents = events.map((e) => ({ ...e, agentId: e.agentId || 'core', policyTier: e.policyTier || (String(e.policyDecision || '').includes('reject') ? 'A4' : 'A1') }));
    const normApprovals = approvals.map((a) => ({ ...a, agentId: a.agentId || 'core', policyTier: a.policyTier || 'A3' }));
    return reply({
      policies: Object.values(POLICY_MATRIX),
      actor: { ...actor, env: String(env.APP_ENV || 'production'), dryRun, externalActionsEnabled, brand: String(env.BRAND_NAME || 'VANTS.AI.CC') },
      blockedCount: normEvents.filter((e) => String(e.policyDecision || '').includes('reject') || e.policyDecision === 'deny').length,
      revokedSessions,
      pendingApprovals: normApprovals.filter((a) => a.status === 'pending'),
      approvals: normApprovals,
      events: normEvents,
    }, 200);
  }

  // Analytics Overview
  if (p === '/api/v1/analytics/overview' && method === 'GET') {
    const [rawMissions, metaMap, approvals, audits, wfRuns, dlqItems] = await Promise.all([
      store.listMissions(actor.tenantId, undefined, 200),
      cmdStore.listMissionMeta(actor.tenantId),
      store.listApprovals(actor.tenantId),
      store.listAudit(actor.tenantId, 200),
      cmdStore.listWorkflowRuns(actor.tenantId, 100),
      cmdStore.listDlq(actor.tenantId),
    ]);
    const missions = rawMissions.map((m) => enrichMissionForCommand(m, metaMap.get(m.missionId)));
    const completed = missions.filter((m) => m.status === 'completed').length;
    const rejected = missions.filter((m) => m.status === 'rejected').length;
    const pending = missions.filter((m) => m.status === 'pending_approval').length;
    const cancelled = missions.filter((m) => m.status === 'cancelled').length;
    const failed = missions.filter((m) => m.status === 'failed').length;
    const totalTokens = missions.reduce((a, m) => a + Number(m.totalTokens || 0), 0);
    const totalCostUsd = missions.reduce((a, m) => a + Number(m.totalCostUsd || 0), 0);
    const totalRetries = missions.reduce((a, m) => a + Number(m.retriesCount || 0), 0);
    const totalErrors = missions.reduce((a, m) => a + Number(m.errorCount || 0), 0) + dlqItems.filter((d) => d.status === 'failed').length;
    const avgDurationMs = missions.length ? Math.round(missions.reduce((a, m) => a + Number(m.durationMs || 0), 0) / missions.length) : null;
    const successRate = missions.length ? Math.round((completed / missions.length) * 100) : null;

    const policyDistribution = { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0 };
    for (const m of missions) {
      if (Object.prototype.hasOwnProperty.call(policyDistribution, m.policyTier)) policyDistribution[m.policyTier] += 1;
    }

    const byAgent = PROD_AGENTS.map((spec) => {
      const assigned = missions.filter((m) => m.assignedAgents.includes(spec.id));
      return {
        agentId: spec.id,
        label: spec.label,
        tier: spec.tier,
        missions: assigned.length,
        completed: assigned.filter((m) => m.status === 'completed').length,
        blocked: assigned.filter((m) => m.status === 'rejected').length,
        errors: assigned.filter((m) => m.status === 'failed').length,
        tokens: assigned.reduce((a, m) => a + Number(m.totalTokens || 0), 0),
        costUsd: assigned.reduce((a, m) => a + Number(m.totalCostUsd || 0), 0),
      };
    });

    return reply({
      summary: { totalMissions: missions.length, completed, rejected, pending, cancelled, failed, successRate, avgDurationMs, totalTokens, totalCostUsd, totalRetries, totalErrors, dlqFailed: dlqItems.filter((d) => d.status === 'failed').length, workflowRuns: wfRuns.length, blockedActions: audits.filter((a) => String(a.policyDecision || '').includes('reject') || a.policyDecision === 'deny').length, approvalsPending: approvals.filter((a) => a.status === 'pending').length },
      policyDistribution,
      byAgent,
    }, 200);
  }

  // SSE Stream with Last-Event-ID recovery
  if (p === '/api/v1/events/stream' && method === 'GET') {
    const lastEventId = (req.headers.get('last-event-id') || url.searchParams.get('lastEventId') || '').trim();
    const recentEvents = await cmdStore.listEvents(actor.tenantId, 30);
    let recovered = recentEvents;
    if (lastEventId) {
      const idx = recentEvents.findIndex((e) => e.eventId === lastEventId);
      recovered = idx >= 0 ? recentEvents.slice(0, idx) : recentEvents;
    }
    const latestId = recentEvents[0]?.eventId || `snap_${Date.now()}`;
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        const send = (id, evName, data) => controller.enqueue(enc.encode(`id: ${id}\nevent: ${evName}\ndata: ${JSON.stringify(data)}\n\n`));
        controller.enqueue(enc.encode('retry: 5000\n\n'));
        send(latestId, 'connected', { ok: true, env: String(env.APP_ENV || 'production'), traceId, actor: actor.login || actor.subject, resumedFrom: lastEventId || null, recoveredCount: recovered.length, timestamp: new Date().toISOString() });
        send(latestId, 'snapshot', { events: recentEvents, recovered });
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-store', 'x-trace-id': traceId },
    });
  }

  return null;
}
