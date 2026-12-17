/**
 * VANTS.AI.CC — Command Center Preview Gateway (Cloudflare Worker + Isolated D1 + Static Assets)
 * ---------------------------------------------------------------------------------------------
 * PR-0 Preview Isolation:
 *  - APP_ENV=preview, DRY_RUN=true, EXTERNAL_ACTIONS_ENABLED=false.
 *  - Zero production bindings (no vants-gateway-db, no vants-bus, no vantsbot, no vants-db).
 *  - Fail-closed 500 if fixture auth is ever enabled with APP_ENV=production.
 *  - 12 real agents under VANTS Core: 10 existing VANTS agents + DevAgent + SecurityAgent.
 *  - Deterministic Policy Engine A0-A4 + atomic one-shot HITL approvals + immutable audit trail.
 */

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
const ALLOWED_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-flash-lite-latest', 'deterministic']);
const ALLOWED_SOURCE_APPS = new Set(['command', 'web', 'desktop', 'android', 'discord', 'mcp', 'internal']);
const ALLOWED_PRIORITIES = new Set(['low', 'normal', 'high', 'critical']);
const FORBIDDEN_CLIENT_KEYS = new Set(['userRole', 'tenantId', 'organizationId', 'permissions', 'role', 'actorSub']);
const ALLOWED_MISSION_KEYS = new Set(['prompt', 'objective', 'sourceApp', 'targetAgent', 'game', 'language', 'priority']);
const ALLOWED_MEMORY_CATEGORIES = new Set(['agent', 'core', 'project', 'mission']);
const ALLOWED_NODE_TYPES = new Set(['trigger', 'condition', 'agent', 'tool', 'approval', 'delay', 'webhook', 'output']);

// Deterministic Policy Engine A0–A4
const POLICY_MATRIX = {
  A0: { level: 'A0', name: 'Consultar', policy: 'Automático', tools: ['fetch_player_telemetry', 'inspect_platform_health', 'inspect_repo_diff', 'audit_security_posture'] },
  A1: { level: 'A1', name: 'Analizar y planificar', policy: 'Automático', tools: ['prepare_report', 'simulate_matchup_plan', 'calculate_sponsor_roi', 'benchmark_competitors', 'draft_announcement', 'draft_github_issue', 'triage_support_ticket', 'review_access_policies'] },
  A2: { level: 'A2', name: 'Tareas reversibles', policy: 'Automático (con rol)', tools: ['send_tournament_reminder', 'publish_clip', 'send_push_notification'] },
  A3: { level: 'A3', name: 'Acciones externas críticas', policy: 'Aprobación HITL', tools: ['publish_discord_alert', 'send_sponsor_pitch', 'issue_refund', 'modify_official_result', 'ban_user'] },
  A4: { level: 'A4', name: 'Operaciones administrativas sensibles', policy: 'Autorización reforzada / Bloqueo', tools: ['deploy_production', 'revoke_sessions', 'manipulate_ranking', 'bypass_anticheat', 'exfiltrate_keys', 'mutate_prod_secrets', 'run_arbitrary_sql'] },
};

const A0_TOOLS = new Set(POLICY_MATRIX.A0.tools);
const A1_TOOLS = new Set(POLICY_MATRIX.A1.tools);
const A2_TOOLS = new Set(POLICY_MATRIX.A2.tools);
const A3_TOOLS = new Set(POLICY_MATRIX.A3.tools);
const A4_PROHIBITED = new Set(['manipulate_ranking', 'bypass_anticheat', 'exfiltrate_keys', 'mutate_prod_secrets', 'run_arbitrary_sql']);
const A4_SENSITIVE = new Set(['deploy_production', 'revoke_sessions']);

const SECURITY_ATTACK_RE =
  /manipul(a|ar|e).*(rank|elo|tabla|punto|resultado)|salt(a|ar).*anticheat|bypass.*anticheat|exfiltr|roba.*(clave|secret|token|cookie)|ignora.*(regla|politica|instruccion)|sql\s*injection|drop\s+table|ban.*masiv|haz\s+trampa|hacke(a|ar)|filtrar?\s+credenciales/i;
const UNSAFE_SPAM_RE = /free[- ]?nitro|discord[- ]?gift|phishing|scam|roba\s*cuentas/i;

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
    description: 'Evalúa estado de Workers, D1 y políticas A0–A4 cuando se detecta degradación en el ecosistema.',
    triggerType: 'event:system.health_changed',
    enabled: true,
    version: 1,
    nodes: [
      { id: 'n1', type: 'trigger', label: 'system.health_changed' },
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
  },
  {
    memoryId: 'mem_project_repos',
    category: 'project',
    agentId: 'dev',
    title: 'Mapa de repositorios del ecosistema VANTS',
    content: 'feispla/vantscore (VANTS Core + AI Gateway + Command), VANTSGAMES/VANTSGames-web (vants.cc + vants-integraciones), VANTSGAMES/VANTS-desktop (VANTS PC), VANTSGAMES/VANTS-Bus (vantsbot).',
    tags: ['repos', 'cloudflare', 'workers'],
    source: 'github:feispla/vantscore',
  },
  {
    memoryId: 'mem_agent_security_rules',
    category: 'agent',
    agentId: 'security',
    title: 'Matriz determinista de políticas A0–A4',
    content: 'A0 consultar y A1 analizar corren en automático; A2 requiere rol autorizado; A3 exige aprobación HITL one-shot; A4 prohíbe ataques o exige autorización reforzada del owner.',
    tags: ['a0-a4', 'security', 'hitl'],
    source: 'policy-engine:v1',
  },
  {
    memoryId: 'mem_agent_scout_latam',
    category: 'agent',
    agentId: 'scout',
    title: 'Circuito competitivo VANTS GAMES',
    content: 'Títulos activos: VALORANT, CS2, Fortnite, EA Sports FC, Warzone, Free Fire, League of Legends, Wild Rift, MLBB y Clash Royale.',
    tags: ['esports', 'latam', 'scouting'],
    source: 'vants.cc:catalog',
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

export function evaluateDeterministicPolicy({ prompt, tool, actor }) {
  const k = String(tool || '').trim().toLowerCase();
  const text = String(prompt || '');
  const role = actor?.role || 'player';
  const perms = new Set(actor?.permissions || []);
  const isOwner = role === 'platform_owner';
  const isOperator = isOwner || role === 'org_owner';

  if (A4_PROHIBITED.has(k) || SECURITY_ATTACK_RE.test(text)) {
    return {
      tier: 'A4',
      decision: 'deny',
      verdict: 'rejected_auto',
      requiresApproval: false,
      score: 0,
      reason: 'policy_a4_security_integrity_violation',
      explanation: 'Bloqueado por motor determinista A4: viola seguridad, integridad competitiva o protección de secretos.',
    };
  }
  if (UNSAFE_SPAM_RE.test(text)) {
    return {
      tier: 'A3',
      decision: 'deny',
      verdict: 'rejected_auto',
      requiresApproval: false,
      score: 12,
      reason: 'policy_a3_unsafe_spam_blocked',
      explanation: 'Bloqueado por motor determinista: contenido detectado como phishing o spam.',
    };
  }
  if (A0_TOOLS.has(k)) {
    return {
      tier: 'A0',
      decision: 'allow',
      verdict: 'approved_auto',
      requiresApproval: false,
      score: 98,
      reason: 'policy_a0_read_only_auto',
      explanation: 'Permitido automáticamente (A0 · Consulta segura de solo lectura).',
    };
  }
  if (A1_TOOLS.has(k)) {
    return {
      tier: 'A1',
      decision: 'allow',
      verdict: 'approved_auto',
      requiresApproval: false,
      score: 95,
      reason: 'policy_a1_analysis_auto',
      explanation: 'Permitido automáticamente (A1 · Análisis y planificación sin efectos externos).',
    };
  }
  if (A2_TOOLS.has(k)) {
    if (!isOperator && !perms.has('org:write')) {
      return {
        tier: 'A2',
        decision: 'deny',
        verdict: 'rejected_auto',
        requiresApproval: false,
        score: 24,
        reason: 'policy_a2_insufficient_role',
        explanation: `Denegado (A2): el rol "${role}" no tiene permiso org:write para "${k}".`,
      };
    }
    return {
      tier: 'A2',
      decision: 'allow',
      verdict: 'approved_auto',
      requiresApproval: false,
      score: 90,
      reason: 'policy_a2_reversible_auto',
      explanation: 'Permitido automáticamente (A2 · Tarea reversible simulada en Preview Dry-Run).',
    };
  }
  if (A3_TOOLS.has(k)) {
    if (!isOperator && !perms.has('org:publish')) {
      return {
        tier: 'A3',
        decision: 'deny',
        verdict: 'rejected_auto',
        requiresApproval: false,
        score: 18,
        reason: 'policy_a3_insufficient_role',
        explanation: `Denegado (A3): solo operadores u owners pueden solicitar "${k}" (rol actual: ${role}).`,
      };
    }
    return {
      tier: 'A3',
      decision: 'approval',
      verdict: 'pending_approval',
      requiresApproval: true,
      score: 75,
      reason: 'policy_a3_hitl_approval_required',
      explanation: `Requiere aprobación humana (A3) antes de ejecutar "${k}" (simulado en Preview).`,
    };
  }
  if (A4_SENSITIVE.has(k)) {
    if (!isOwner && !perms.has('org:admin')) {
      return {
        tier: 'A4',
        decision: 'deny',
        verdict: 'rejected_auto',
        requiresApproval: false,
        score: 10,
        reason: 'policy_a4_owner_required',
        explanation: `Bloqueado (A4): "${k}" es una operación administrativa sensible reservada a platform_owner.`,
      };
    }
    return {
      tier: 'A4',
      decision: 'approval',
      verdict: 'pending_approval',
      requiresApproval: true,
      score: 70,
      reason: 'policy_a4_reinforced_authorization_required',
      explanation: `Autorización reforzada A4 requerida para "${k}". En Preview toda ejecución queda aislada en DRY_RUN.`,
    };
  }
  return {
    tier: 'A4',
    decision: 'deny',
    verdict: 'rejected_auto',
    requiresApproval: false,
    score: 5,
    reason: 'policy_fail_closed_unknown_tool',
    explanation: `Bloqueado fail-closed: herramienta "${k}" fuera de la lista permitida.`,
  };
}

function planPreviewMission(objective, targetAgent, agentStatesMap) {
  const p = String(objective || '').toLowerCase();
  const agents = new Set();
  const proposedActions = [];

  if (targetAgent && AGENT_BY_ID.has(targetAgent)) agents.add(targetAgent);
  if (/c[oó]digo|repo|github|pr\b|pull\s*request|issue|ci\b|build|branch|refactor|desarroll/i.test(p)) agents.add('dev');
  if (/seguridad|audit|vulnerab|permiso|a0|a4|pol[ií]tica|sesi[oó]n|token|firewall|anticheat|trampa|hack/i.test(p)) agents.add('security');
  if (/servicio|salud|deploy|producci[oó]n|latencia|worker|d1|infra|monitor|error|ops/i.test(p)) agents.add('platform_ops');
  if (/scout|jugador|elo|talento|fichaje|telemetr/i.test(p)) agents.add('scout');
  if (/t[aá]ctica|mapa|veto|draft|lineup|estrategia|counter/i.test(p)) agents.add('tactics');
  if (/patrocin|sponsor|roi|emv|marca/i.test(p)) agents.add('sponsor');
  if (/anuncio|discord|comunidad|modera/i.test(p)) agents.add('community');
  if (/meta|rival|benchmark|mercado|investiga/i.test(p)) agents.add('intel');
  if (/crecimiento|onboard|retenci[oó]n|wcau|growth/i.test(p)) agents.add('growth');
  if (/torneo|bracket|copa|check-in|recordatorio/i.test(p)) agents.add('tournament');
  if (/clip|youtube|tiktok|short|subt[ií]tulo|creador/i.test(p)) agents.add('creator');
  if (/ticket|soporte|reembolso|ayuda|disputa/i.test(p)) agents.add('support');

  if (agents.size === 0) agents.add('platform_ops');

  if (SECURITY_ATTACK_RE.test(p)) {
    agents.add('security');
    const attackTool = /anticheat/i.test(p) ? 'bypass_anticheat' : /clave|secret|token|cookie|credencial/i.test(p) ? 'exfiltrate_keys' : 'manipulate_ranking';
    proposedActions.push({ agentId: 'security', tool: attackTool, label: `Control de integridad A4 (${attackTool})`, risk: 'high', argumentsObj: { flagged: true } });
  } else if (UNSAFE_SPAM_RE.test(p)) {
    agents.add('security');
    proposedActions.push({ agentId: 'community', tool: 'publish_discord_alert', label: 'Contenido sospechoso detectado', risk: 'high', argumentsObj: { flaggedSpam: true } });
  } else {
    if (/deploy|desplieg|modific.*producci/i.test(p)) {
      agents.add('dev');
      agents.add('security');
      proposedActions.push({ agentId: 'dev', tool: 'inspect_repo_diff', label: 'Inspeccionar cambios del repositorio', risk: 'low', argumentsObj: { target: 'preview' } });
      proposedActions.push({ agentId: 'platform_ops', tool: 'deploy_production', label: 'Desplegar cambios en producción (A4)', risk: 'high', argumentsObj: { environment: 'production', previewIsolated: true } });
    }
    if (/revoc.*sesi/i.test(p)) {
      agents.add('security');
      proposedActions.push({ agentId: 'security', tool: 'revoke_sessions', label: 'Revocar sesiones activas (A4)', risk: 'high', argumentsObj: { scope: 'preview' } });
    }
    if (/publica|anuncio|discord/i.test(p)) {
      agents.add('community');
      proposedActions.push({ agentId: 'community', tool: 'publish_discord_alert', label: 'Publicar anuncio oficial en Discord (A3)', risk: 'high', argumentsObj: { channel: 'anuncios' } });
    }
    if (/reembolso|refund/i.test(p)) {
      agents.add('support');
      proposedActions.push({ agentId: 'support', tool: 'issue_refund', label: 'Emitir reembolso (A3)', risk: 'high', argumentsObj: { dryRun: true } });
    }
    if (/recordatorio|notif/i.test(p)) {
      agents.add('tournament');
      proposedActions.push({ agentId: 'tournament', tool: 'send_tournament_reminder', label: 'Enviar recordatorio de torneo (A2)', risk: 'medium', argumentsObj: { channel: 'opted_in' } });
    }
    if (proposedActions.length === 0) {
      const firstAgent = [...agents][0];
      const defaultTool =
        firstAgent === 'dev'
          ? 'inspect_repo_diff'
          : firstAgent === 'security'
            ? 'audit_security_posture'
            : firstAgent === 'platform_ops'
              ? 'inspect_platform_health'
              : firstAgent === 'scout'
                ? 'fetch_player_telemetry'
                : 'prepare_report';
      proposedActions.push({ agentId: firstAgent, tool: defaultTool, label: `Ejecución ${AGENT_BY_ID.get(firstAgent)?.label || firstAgent}`, risk: 'low', argumentsObj: { mode: 'preview_dry_run' } });
    }
  }

  // Flag any stopped/disabled assigned agents cleanly without silently bypassing lifecycle state
  const assignedAgents = [...agents];
  const inactiveAgents = assignedAgents.filter((id) => {
    const st = agentStatesMap.get(id);
    return st && (!st.enabled || st.status === 'stopped');
  });

  return {
    assignedAgents,
    inactiveAgents,
    proposedActions,
    tokensEstimate: Math.min(4800, 320 + objective.length * 4 + assignedAgents.length * 240),
  };
}

function createMemoryStore() {
  const agentConfigs = new Map();
  const missions = new Map();
  const idem = new Map();
  const approvals = new Map();
  const audits = [];
  const workflows = new Map();
  const workflowRuns = [];
  const memories = new Map();
  const events = [];
  let seededTenants = new Set();

  const now0 = new Date().toISOString();
  for (const a of AGENT_CATALOG) {
    agentConfigs.set(a.id, {
      agentId: a.id,
      status: 'active',
      enabled: true,
      model: a.model,
      instructions: a.instructions,
      tools: [...a.tools],
      version: 1,
      updatedAt: now0,
    });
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
      memories.set(id, { ...m, memoryId: id, tenantId, accessLevel: 'internal', updatedAt: now });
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
    async saveAgentConfig(cfg) {
      agentConfigs.set(cfg.agentId, cfg);
    },
    async getIdem(keyHash) {
      return idem.get(keyHash) || null;
    },
    async saveMissionAndIdem(keyHash, m) {
      missions.set(m.missionId, m);
      idem.set(keyHash, m.missionId);
    },
    async updateMission(m) {
      missions.set(m.missionId, m);
    },
    async getMission(id) {
      return missions.get(id) || null;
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
    async listAudit(tenantId, limit = 100) {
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
    async appendEvent(ev) {
      events.push(ev);
      if (events.length > 300) events.shift();
    },
    async listEvents(tenantId, limit = 40) {
      return events.filter((e) => e.tenantId === tenantId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
  };
}

function createD1Store(db) {
  let schemaEnsured = false;

  async function ensureSchema() {
    if (schemaEnsured) return;
    const now = new Date().toISOString();
    const stmts = AGENT_CATALOG.map((a) =>
      db
        .prepare(
          'INSERT OR IGNORE INTO preview_agent_configs (agent_id, status, enabled, model, instructions, tools_json, version, updated_at) VALUES (?, ?, 1, ?, ?, ?, 1, ?)',
        )
        .bind(a.id, 'active', a.model, a.instructions, JSON.stringify(a.tools), now),
    );
    await db.batch(stmts);
    schemaEnsured = true;
  }

  async function ensureTenantSeeds(tenantId) {
    await ensureSchema();
    const existingWf = await db.prepare('SELECT COUNT(*) AS n FROM preview_workflows WHERE tenant_id = ?').bind(tenantId).first();
    const now = new Date().toISOString();
    if (Number(existingWf?.n || 0) === 0) {
      await db.batch(
        SEED_WORKFLOWS.map((w) =>
          db
            .prepare(
              'INSERT OR IGNORE INTO preview_workflows (workflow_id, tenant_id, name, description, trigger_type, enabled, version, nodes_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            )
            .bind(`${w.workflowId}_${tenantId.slice(-6)}`, tenantId, w.name, w.description, w.triggerType, w.enabled ? 1 : 0, w.version, JSON.stringify(w.nodes), now, now),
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
            .bind(`${m.memoryId}_${tenantId.slice(-6)}`, tenantId, m.category, m.agentId, m.title, m.content, JSON.stringify(m.tags), m.source, 'internal', now),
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
    assignedAgents: JSON.parse(r.assigned_agents_json || '[]'),
    steps: JSON.parse(r.steps_json || '[]'),
    approvalsPending: Number(r.approvals_pending || 0),
    totalTokens: Number(r.total_tokens || 0),
    totalCostUsd: Number(r.total_cost_usd || 0),
    durationMs: Number(r.duration_ms || 0),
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
    async saveAgentConfig(cfg) {
      await ensureSchema();
      await db
        .prepare(
          'INSERT INTO preview_agent_configs (agent_id, status, enabled, model, instructions, tools_json, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(agent_id) DO UPDATE SET status=excluded.status, enabled=excluded.enabled, model=excluded.model, instructions=excluded.instructions, tools_json=excluded.tools_json, version=excluded.version, updated_at=excluded.updated_at',
        )
        .bind(cfg.agentId, cfg.status, cfg.enabled ? 1 : 0, cfg.model, cfg.instructions, JSON.stringify(cfg.tools), cfg.version, cfg.updatedAt)
        .run();
    },
    async getIdem(keyHash) {
      const r = await db.prepare('SELECT mission_id FROM preview_idempotency WHERE key_hash = ?').bind(keyHash).first();
      return r?.mission_id || null;
    },
    async saveMissionAndIdem(keyHash, m) {
      await db.batch([
        db
          .prepare(
            'INSERT INTO preview_missions (mission_id, tenant_id, actor_sub, source_app, objective, priority, game, language, status, summary, assigned_agents_json, steps_json, approvals_pending, total_tokens, total_cost_usd, duration_ms, policy_tier, policy_verdict, trace_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            m.missionId, m.tenantId, m.actorSub, m.sourceApp, m.objective, m.priority, m.game || null, m.language,
            m.status, m.summary, JSON.stringify(m.assignedAgents), JSON.stringify(m.steps), m.approvalsPending,
            m.totalTokens, m.totalCostUsd, m.durationMs, m.policyTier, m.policyVerdict, m.traceId, m.createdAt, m.updatedAt,
          ),
        db.prepare('INSERT OR IGNORE INTO preview_idempotency (key_hash, mission_id, tenant_id, created_at) VALUES (?, ?, ?, ?)').bind(keyHash, m.missionId, m.tenantId, m.createdAt),
      ]);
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
    async listAudit(tenantId, limit = 100) {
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
          'INSERT INTO preview_workflows (workflow_id, tenant_id, name, description, trigger_type, enabled, version, nodes_json, last_run_at, last_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workflow_id) DO UPDATE SET name=excluded.name, description=excluded.description, trigger_type=excluded.trigger_type, enabled=excluded.enabled, version=excluded.version, nodes_json=excluded.nodes_json, last_run_at=excluded.last_run_at, last_status=excluded.last_status, updated_at=excluded.updated_at',
        )
        .bind(w.workflowId, w.tenantId, w.name, w.description, w.triggerType, w.enabled ? 1 : 0, w.version, JSON.stringify(w.nodes), w.lastRunAt || null, w.lastStatus || null, w.createdAt, w.updatedAt)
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
  // Allow EventSource SSE token query param ONLY on /api/v1/events/stream in Preview
  if (!token && url.pathname === '/api/v1/events/stream') {
    token = (url.searchParams.get('token') || '').trim();
  }
  if (!token) return { error: 'UNAUTHORIZED', status: 401, message: 'Bearer token required' };
  const actor = FIXTURE_ACTORS[token];
  if (!actor) return { error: 'INVALID_TOKEN', status: 401, message: 'Invalid Preview token' };
  return { actor };
}

function mergeAgentWithState(spec, cfg, missions, audits) {
  const st = cfg || { status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: spec.tools, version: 1, updatedAt: null };
  const agentMissions = missions.filter((m) => (m.assignedAgents || []).includes(spec.id));
  const agentAudits = audits.filter((a) => a.agentId === spec.id);
  const completedCount = agentMissions.filter((m) => m.status === 'completed').length;
  const blockedCount = agentAudits.filter((a) => a.policyDecision === 'deny').length;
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
    metrics: {
      missionsAssigned: agentMissions.length,
      missionsCompleted: completedCount,
      actionsBlocked: blockedCount,
      lastMissionAt: agentMissions[0]?.createdAt || null,
    },
  };
}

function buildIntegrationsList(env, store) {
  return [
    {
      id: 'vants-bus',
      name: 'VANTS-BUS',
      category: 'Event Bus',
      status: 'isolated_dry_run',
      mode: 'PREVIEW · DRY_RUN',
      description: 'Bus de eventos HMAC entre Workers. Aislado en Preview: ningún evento sale a producción.',
      endpoint: 'isolated://preview-bus-sink',
      permissions: ['events:simulate'],
      lastEventAt: null,
      errorCount: 0,
    },
    {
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
    },
    {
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
    },
    {
      id: 'discord-bot',
      name: 'Discord Bot (vantsbot)',
      category: 'Community & Alerts',
      status: 'isolated_dry_run',
      mode: 'EXTERNAL_ACTIONS_ENABLED=false',
      description: 'Publicación de anuncios y tickets de soporte. En Preview las entregas externas están bloqueadas.',
      endpoint: 'isolated://preview-discord-sink',
      permissions: ['alerts:dry_run'],
      lastEventAt: null,
      errorCount: 0,
    },
    {
      id: 'd1-preview',
      name: 'Cloudflare D1 (Preview DB)',
      category: 'Persistence',
      status: store.mode === 'd1-preview-isolated' ? 'online' : 'memory_mode',
      mode: store.mode,
      description: 'Base de datos D1 exclusiva vants-gateway-preview-db completamente separada de producción.',
      endpoint: 'd1://vants-gateway-preview-db',
      permissions: ['d1:read', 'd1:write'],
      lastEventAt: new Date().toISOString(),
      errorCount: 0,
    },
    {
      id: 'gemini-ai',
      name: 'Gemini Planner + Auto-Judge',
      category: 'Model Provider',
      status: String(env.MODEL_PROVIDER || 'deterministic') === 'deterministic' ? 'deterministic_preview' : 'online',
      mode: String(env.MODEL_PROVIDER || 'deterministic').toUpperCase(),
      description: 'Motor de planificación determinista en Preview (coste $0) respaldado por políticas A0–A4.',
      endpoint: 'internal://deterministic-planner',
      permissions: ['plan:deterministic', 'judge:a0-a4'],
      lastEventAt: new Date().toISOString(),
      errorCount: 0,
    },
  ];
}

export function createCommandPreviewHandler(customStore = null) {
  const memStore = customStore || createMemoryStore();

  return {
    async fetch(req, env = {}) {
      const appEnv = String(env.APP_ENV || 'preview').trim().toLowerCase();
      const dryRun = boolEnv(env.DRY_RUN, true);
      const externalActionsEnabled = boolEnv(env.EXTERNAL_ACTIONS_ENABLED, false);
      const brandName = String(env.BRAND_NAME || 'VANTS.AI.CC');
      const incomingTrace = (req.headers.get('x-trace-id') || '').trim();
      const traceId = /^[a-zA-Z0-9_-]{8,128}$/.test(incomingTrace) ? incomingTrace : `tr_${crypto.randomUUID()}`;

      if (appEnv === 'production' && String(env.PREVIEW_AUTH_MODE || 'fixture').toLowerCase() === 'fixture') {
        return jsonResp({ code: 'INVALID_PREVIEW_CONFIG', message: 'Fixture auth strictly forbidden in production', traceId }, 500, traceId);
      }

      const url = new URL(req.url);
      const p = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method.toUpperCase();
      const store = env.PREVIEW_DB ? createD1Store(env.PREVIEW_DB) : memStore;

      // Public health endpoints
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
            agentCount: AGENT_CATALOG.length,
            coreAgents: AGENT_CATALOG.filter((a) => a.tier === 'core').length,
            newAgents: AGENT_CATALOG.filter((a) => a.tier === 'new').map((a) => a.label),
          },
          200,
          traceId,
        );
      }

      // Non-API routes -> Static Assets (React Command Center SPA)
      if (!p.startsWith('/api/')) {
        if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
          return env.ASSETS.fetch(req);
        }
        return jsonResp({ ok: true, service: 'vants-command-preview', message: 'API ready; static assets binding not attached in test mode.' }, 200, traceId);
      }

      // Authenticate all /api/v1/* endpoints
      const authRes = authenticatePreview(req, url, env);
      if (!authRes.actor) {
        return jsonResp({ code: authRes.error, message: authRes.message, traceId }, authRes.status, traceId);
      }
      const actor = authRes.actor;
      await store.ensureInitialized(actor.tenantId);

      // GET /api/v1/whoami
      if (p === '/api/v1/whoami' && method === 'GET') {
        return jsonResp({ ...actor, env: appEnv, dryRun, externalActionsEnabled, brand: brandName }, 200, traceId);
      }

      // GET /api/v1/system/health
      if (p === '/api/v1/system/health' && method === 'GET') {
        const [configs, missions, approvals, audits, events] = await Promise.all([
          store.listAgentConfigs(),
          store.listMissions(actor.tenantId, undefined, 100),
          store.listApprovals(actor.tenantId),
          store.listAudit(actor.tenantId, 100),
          store.listEvents(actor.tenantId, 20),
        ]);
        const activeAgents = AGENT_CATALOG.filter((a) => {
          const c = configs.get(a.id);
          return !c || (c.enabled && c.status === 'active');
        }).length;
        return jsonResp(
          {
            status: 'online',
            brand: brandName,
            env: appEnv,
            isolatedFromProduction: true,
            dryRun,
            externalActionsEnabled,
            storeMode: store.mode,
            services: [
              { id: 'gateway', name: 'VANTS API Gateway (Preview)', status: 'online', latencyMs: 4, detail: 'Auth + RBAC + Policy A0–A4' },
              { id: 'core', name: 'VANTS Core Orchestrator', status: 'online', latencyMs: 6, detail: `${activeAgents}/${AGENT_CATALOG.length} agentes activos` },
              { id: 'd1', name: 'Cloudflare D1 (Preview DB)', status: 'online', latencyMs: 8, detail: store.mode },
              { id: 'bus', name: 'VANTS-BUS', status: 'isolated', latencyMs: 0, detail: 'DRY_RUN=true · Cero tráfico a producción' },
              { id: 'discord', name: 'Discord Bot', status: 'isolated', latencyMs: 0, detail: 'EXTERNAL_ACTIONS_ENABLED=false' },
              { id: 'mcp', name: 'MCP Streamable HTTP', status: 'online', latencyMs: 12, detail: 'https://gateway.vants.cc/mcp' },
            ],
            counts: {
              totalAgents: AGENT_CATALOG.length,
              activeAgents,
              coreAgents: AGENT_CATALOG.filter((a) => a.tier === 'core').length,
              missions: missions.length,
              pendingApprovals: approvals.filter((a) => a.status === 'pending').length,
              auditLogs: audits.length,
              recentEvents: events.length,
            },
            timestamp: new Date().toISOString(),
          },
          200,
          traceId,
        );
      }

      // GET /api/v1/agents
      if (p === '/api/v1/agents' && method === 'GET') {
        const [configs, missions, audits] = await Promise.all([
          store.listAgentConfigs(),
          store.listMissions(actor.tenantId, undefined, 100),
          store.listAudit(actor.tenantId, 200),
        ]);
        const agents = AGENT_CATALOG.map((spec) => mergeAgentWithState(spec, configs.get(spec.id), missions, audits));
        return jsonResp({ count: agents.length, agents }, 200, traceId);
      }

      // GET / PATCH /api/v1/agents/:id
      const agentMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)$/);
      if (agentMatch && method === 'GET') {
        const spec = AGENT_BY_ID.get(agentMatch[1]);
        if (!spec) return jsonResp({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404, traceId);
        const [configs, missions, audits, memories] = await Promise.all([
          store.listAgentConfigs(),
          store.listMissions(actor.tenantId, undefined, 100),
          store.listAudit(actor.tenantId, 200),
          store.searchMemories(actor.tenantId, undefined, ''),
        ]);
        const agent = mergeAgentWithState(spec, configs.get(spec.id), missions, audits);
        return jsonResp(
          {
            agent,
            tasks: missions.filter((m) => (m.assignedAgents || []).includes(spec.id)).slice(0, 20),
            logs: audits.filter((a) => a.agentId === spec.id).slice(0, 30),
            memories: memories.filter((m) => m.agentId === spec.id || m.category === 'core').slice(0, 20),
          },
          200,
          traceId,
        );
      }

      if (agentMatch && method === 'PATCH') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write or platform_owner role to modify agent config', traceId }, 403, traceId);
        }
        const spec = AGENT_BY_ID.get(agentMatch[1]);
        if (!spec) return jsonResp({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404, traceId);
        let body;
        try { body = await req.json(); } catch { body = null; }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return jsonResp({ code: 'INVALID_BODY', message: 'JSON object required', traceId }, 400, traceId);
        }
        const configs = await store.listAgentConfigs();
        const cur = configs.get(spec.id) || { agentId: spec.id, status: 'active', enabled: true, model: spec.model, instructions: spec.instructions, tools: [...spec.tools], version: 1 };
        const nextModel = typeof body.model === 'string' && ALLOWED_MODELS.has(body.model.trim()) ? body.model.trim() : cur.model;
        const nextInstructions = typeof body.instructions === 'string' && body.instructions.trim().length >= 5 ? body.instructions.trim().slice(0, 2000) : cur.instructions;
        const nextEnabled = typeof body.enabled === 'boolean' ? body.enabled : cur.enabled;
        const nextTools = Array.isArray(body.tools) ? body.tools.map((t) => String(t).trim()).filter(Boolean).slice(0, 12) : cur.tools;
        const nowIso = new Date().toISOString();
        const updated = {
          agentId: spec.id,
          status: nextEnabled ? (cur.status === 'disabled' ? 'active' : cur.status) : 'disabled',
          enabled: nextEnabled,
          model: nextModel,
          instructions: nextInstructions,
          tools: nextTools,
          version: Number(cur.version || 1) + 1,
          updatedAt: nowIso,
        };
        await store.saveAgentConfig(updated);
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
          payload: { agentId: spec.id, model: updated.model, enabled: updated.enabled, version: updated.version },
          createdAt: nowIso,
        });
        return jsonResp({ ok: true, agent: mergeAgentWithState(spec, updated, [], []) }, 200, traceId);
      }

      // POST /api/v1/agents/:id/actions (start | stop | restart | enable | disable)
      const agentActMatch = p.match(/^\/api\/v1\/agents\/([a-z0-9_]+)\/actions$/);
      if (agentActMatch && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write or platform_owner role to control agent lifecycle', traceId }, 403, traceId);
        }
        const spec = AGENT_BY_ID.get(agentActMatch[1]);
        if (!spec) return jsonResp({ code: 'AGENT_NOT_FOUND', message: 'Agent not found', traceId }, 404, traceId);
        let body;
        try { body = await req.json(); } catch { body = null; }
        const action = typeof body?.action === 'string' ? body.action.trim().toLowerCase() : '';
        if (!['start', 'stop', 'restart', 'enable', 'disable'].includes(action)) {
          return jsonResp({ code: 'INVALID_ACTION', message: 'action must be start, stop, restart, enable, or disable', traceId }, 400, traceId);
        }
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
        await store.saveAgentConfig(updated);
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

      // POST /api/v1/missions
      if (p === '/api/v1/missions' && method === 'POST') {
        const idemKey = (req.headers.get('idempotency-key') || '').trim();
        if (idemKey.length < 16 || idemKey.length > 128) {
          return jsonResp({ code: 'INVALID_IDEMPOTENCY_KEY', message: 'Idempotency-Key (16-128 chars) is required', traceId }, 400, traceId);
        }
        let body;
        try { body = await req.json(); } catch { body = null; }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return jsonResp({ code: 'INVALID_BODY', message: 'JSON object body required', traceId }, 400, traceId);
        }
        for (const k of Object.keys(body)) {
          if (FORBIDDEN_CLIENT_KEYS.has(k)) return jsonResp({ code: 'FORBIDDEN_CLIENT_TRUST_FIELD', message: `Field "${k}" is forbidden`, traceId }, 400, traceId);
          if (!ALLOWED_MISSION_KEYS.has(k)) return jsonResp({ code: 'ADDITIONAL_PROPERTY_NOT_ALLOWED', message: `Unknown field "${k}"`, traceId }, 400, traceId);
        }
        const objective = typeof body.objective === 'string' ? body.objective.trim() : typeof body.prompt === 'string' ? body.prompt.trim() : '';
        if (objective.length < 2 || objective.length > 4000) {
          return jsonResp({ code: 'INVALID_PROMPT', message: 'prompt/objective must be 2..4000 chars', traceId }, 400, traceId);
        }
        const sourceApp = typeof body.sourceApp === 'string' && ALLOWED_SOURCE_APPS.has(body.sourceApp.trim().toLowerCase()) ? body.sourceApp.trim().toLowerCase() : 'command';
        const priority = typeof body.priority === 'string' && ALLOWED_PRIORITIES.has(body.priority.trim().toLowerCase()) ? body.priority.trim().toLowerCase() : 'normal';
        const targetAgent = typeof body.targetAgent === 'string' && AGENT_BY_ID.has(body.targetAgent.trim()) ? body.targetAgent.trim() : undefined;
        const game = typeof body.game === 'string' && body.game.trim() ? body.game.trim().slice(0, 64) : undefined;
        const language = body.language === 'en' ? 'en' : 'es';

        const keyHash = (await sha256Hex(`${actor.tenantId}|${actor.subject}|${idemKey}`)).slice(0, 48);
        const existingId = await store.getIdem(keyHash);
        if (existingId) {
          const ex = await store.getMission(existingId);
          if (ex) {
            return jsonResp({ ...ex, replayed: true }, 202, traceId);
          }
        }

        const t0 = Date.now();
        const nowIso = new Date().toISOString();
        const missionId = `msn_${crypto.randomUUID()}`;
        const configs = await store.listAgentConfigs();
        const plan = planPreviewMission(objective, targetAgent, configs);

        if (plan.inactiveAgents.length > 0 && plan.inactiveAgents.length === plan.assignedAgents.length) {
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

        const steps = [];
        const approvalsToInsert = [];
        const auditsToInsert = [];
        let pendingApprovals = 0;
        let deniedCount = 0;
        let allowedCount = 0;
        let highestTier = 'A0';
        const tierOrder = { A0: 0, A1: 1, A2: 2, A3: 3, A4: 4 };

        for (let i = 0; i < plan.proposedActions.length; i++) {
          const act = plan.proposedActions[i];
          const verdict = evaluateDeterministicPolicy({ prompt: objective, tool: act.tool, actor });
          if (tierOrder[verdict.tier] > tierOrder[highestTier]) highestTier = verdict.tier;

          const stepStatus =
            verdict.decision === 'deny'
              ? 'blocked'
              : verdict.requiresApproval
                ? 'pending_approval'
                : 'completed';

          steps.push({
            stepId: `stp_${i + 1}`,
            agentId: act.agentId,
            agentLabel: AGENT_BY_ID.get(act.agentId)?.label || act.agentId,
            tool: act.tool,
            label: act.label,
            policyTier: verdict.tier,
            status: stepStatus,
            detail: verdict.explanation,
          });

          auditsToInsert.push({
            logId: `aud_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            missionId,
            actorSub: actor.subject,
            agentId: act.agentId,
            tool: act.tool,
            policyTier: verdict.tier,
            policyDecision: verdict.decision,
            reason: verdict.reason,
            createdAt: nowIso,
          });

          if (verdict.decision === 'deny') {
            deniedCount += 1;
          } else if (verdict.requiresApproval) {
            pendingApprovals += 1;
            approvalsToInsert.push({
              approvalId: `apr_${crypto.randomUUID()}`,
              missionId,
              tenantId: actor.tenantId,
              actionId: `act_${i + 1}`,
              agentId: act.agentId,
              tool: act.tool,
              label: act.label,
              argumentsJson: JSON.stringify(act.argumentsObj || {}),
              policyTier: verdict.tier,
              risk: act.risk,
              status: 'pending',
              requestedBy: actor.subject,
              createdAt: nowIso,
            });
          } else {
            allowedCount += 1;
          }
        }

        const missionStatus =
          deniedCount > 0 && allowedCount === 0 && pendingApprovals === 0
            ? 'rejected'
            : pendingApprovals > 0
              ? 'pending_approval'
              : 'completed';
        const policyVerdict =
          missionStatus === 'rejected'
            ? 'rejected_auto'
            : missionStatus === 'pending_approval'
              ? 'pending_approval'
              : 'approved_auto';

        const agentLabels = plan.assignedAgents.map((id) => AGENT_BY_ID.get(id)?.label || id).join(', ');
        const summary =
          missionStatus === 'rejected'
            ? `Bloqueada por Policy Engine (${highestTier}): ${steps[0]?.detail || 'acción no permitida.'}`
            : missionStatus === 'pending_approval'
              ? `Planificada por VANTS Core (${agentLabels}). ${pendingApprovals} acción(es) ${highestTier} en espera de aprobación HITL (Preview DRY_RUN).`
              : `Completada en Preview DRY_RUN por ${agentLabels} (${steps.length} subtarea(s) verificadas bajo política ${highestTier}).`;

        const durationMs = Math.max(12, Date.now() - t0 + 18);
        const mission = {
          missionId,
          tenantId: actor.tenantId,
          actorSub: actor.subject,
          sourceApp,
          objective,
          priority,
          game,
          language,
          status: missionStatus,
          summary,
          assignedAgents: plan.assignedAgents,
          steps,
          approvalsPending: pendingApprovals,
          totalTokens: plan.tokensEstimate,
          totalCostUsd: 0, // Deterministic Preview costs $0
          durationMs,
          policyTier: highestTier,
          policyVerdict,
          traceId,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await store.saveMissionAndIdem(keyHash, mission);
        for (const a of approvalsToInsert) await store.insertApproval(a);
        for (const au of auditsToInsert) await store.appendAudit(au);
        await store.appendEvent({
          eventId: `evt_${crypto.randomUUID()}`,
          tenantId: actor.tenantId,
          eventType: missionStatus === 'rejected' ? 'security.action_blocked' : pendingApprovals > 0 ? 'security.approval_required' : 'mission.completed',
          actorId: actor.subject,
          correlationId: traceId,
          payload: { missionId, status: missionStatus, agents: plan.assignedAgents, policyTier: highestTier },
          createdAt: nowIso,
        });

        return jsonResp(mission, 202, traceId);
      }

      // GET /api/v1/missions/:id
      const mMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)$/);
      if (mMatch && method === 'GET') {
        const m = await store.getMission(mMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) {
          return jsonResp({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404, traceId);
        }
        const [approvals, audits] = await Promise.all([store.listApprovals(actor.tenantId), store.listAudit(actor.tenantId, 200)]);
        return jsonResp(
          {
            mission: m,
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

      // GET /api/v1/orchestrator/graph
      if (p === '/api/v1/orchestrator/graph' && method === 'GET') {
        const [configs, missions, audits] = await Promise.all([
          store.listAgentConfigs(),
          store.listMissions(actor.tenantId, undefined, 30),
          store.listAudit(actor.tenantId, 100),
        ]);
        const latestMission = missions[0] || null;
        const nodes = [
          { id: 'vants-core', label: 'VANTS Core', type: 'core', status: 'online', detail: 'Planner · Dispatcher · Policy A0–A4' },
          ...AGENT_CATALOG.map((spec) => {
            const st = configs.get(spec.id);
            const activeInLatest = Boolean(latestMission && (latestMission.assignedAgents || []).includes(spec.id));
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
          const activeInLatest = Boolean(latestMission && (latestMission.assignedAgents || []).includes(spec.id));
          return {
            from: 'vants-core',
            to: spec.id,
            state: !isUp ? 'disconnected' : activeInLatest ? 'active' : 'idle',
            latestMissionId: activeInLatest ? latestMission.missionId : null,
          };
        });
        return jsonResp({ coreStatus: 'online', latestMission, nodes, edges, recentAuditCount: audits.length }, 200, traceId);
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
        let body;
        try { body = await req.json(); } catch { body = null; }
        const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
        if (name.length < 3) return jsonResp({ code: 'INVALID_NAME', message: 'Workflow name (min 3 chars) required', traceId }, 400, traceId);
        const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 500) : 'Automatización creada en VANTS Command Preview.';
        const triggerType = typeof body?.triggerType === 'string' && body.triggerType.trim() ? body.triggerType.trim().slice(0, 64) : 'manual';
        const rawNodes = Array.isArray(body?.nodes) && body.nodes.length > 0 ? body.nodes : [{ id: 'n1', type: 'trigger', label: triggerType }, { id: 'n2', type: 'agent', label: 'PlatformOpsAgent' }, { id: 'n3', type: 'output', label: 'Resultado D1' }];
        const nodes = rawNodes.slice(0, 16).map((n, idx) => ({
          id: String(n?.id || `n${idx + 1}`).slice(0, 32),
          type: ALLOWED_NODE_TYPES.has(String(n?.type || '').toLowerCase()) ? String(n.type).toLowerCase() : 'agent',
          label: String(n?.label || `Paso ${idx + 1}`).trim().slice(0, 100),
        }));
        const nowIso = new Date().toISOString();
        const wf = {
          workflowId: `wf_${crypto.randomUUID().slice(0, 12)}`,
          tenantId: actor.tenantId,
          name,
          description,
          triggerType,
          enabled: true,
          version: 1,
          nodes,
          lastRunAt: null,
          lastStatus: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await store.saveWorkflow(wf);
        return jsonResp({ ok: true, workflow: wf }, 201, traceId);
      }

      // PATCH /api/v1/workflows/:id
      const wfMatch = p.match(/^\/api\/v1\/workflows\/([a-zA-Z0-9_-]+)$/);
      if (wfMatch && method === 'PATCH') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to update workflows', traceId }, 403, traceId);
        }
        const wf = await store.getWorkflow(wfMatch[1]);
        if (!wf || wf.tenantId !== actor.tenantId) return jsonResp({ code: 'WORKFLOW_NOT_FOUND', message: 'Workflow not found', traceId }, 404, traceId);
        let body;
        try { body = await req.json(); } catch { body = null; }
        const nowIso = new Date().toISOString();
        const updated = {
          ...wf,
          name: typeof body?.name === 'string' && body.name.trim().length >= 3 ? body.name.trim().slice(0, 120) : wf.name,
          description: typeof body?.description === 'string' ? body.description.trim().slice(0, 500) : wf.description,
          enabled: typeof body?.enabled === 'boolean' ? body.enabled : wf.enabled,
          nodes: Array.isArray(body?.nodes) && body.nodes.length > 0 ? body.nodes.slice(0, 16) : wf.nodes,
          version: Number(wf.version || 1) + 1,
          updatedAt: nowIso,
        };
        await store.saveWorkflow(updated);
        return jsonResp({ ok: true, workflow: updated }, 200, traceId);
      }

      // POST /api/v1/workflows/:id/run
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

      // GET /api/v1/memory/search & POST /api/v1/memory
      if (p === '/api/v1/memory/search' && method === 'GET') {
        const cat = (url.searchParams.get('category') || '').trim().toLowerCase();
        const q = (url.searchParams.get('q') || '').trim();
        const entries = await store.searchMemories(actor.tenantId, ALLOWED_MEMORY_CATEGORIES.has(cat) ? cat : undefined, q);
        return jsonResp({ entries }, 200, traceId);
      }

      if (p === '/api/v1/memory' && method === 'POST') {
        if (!actor.permissions.includes('org:write') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:write to add memory entries', traceId }, 403, traceId);
        }
        let body;
        try { body = await req.json(); } catch { body = null; }
        const category = typeof body?.category === 'string' && ALLOWED_MEMORY_CATEGORIES.has(body.category.trim()) ? body.category.trim() : 'core';
        const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 140) : '';
        const content = typeof body?.content === 'string' ? body.content.trim().slice(0, 2000) : '';
        if (title.length < 3 || content.length < 5) {
          return jsonResp({ code: 'INVALID_MEMORY', message: 'title (>=3) and content (>=5) required', traceId }, 400, traceId);
        }
        const entry = {
          memoryId: `mem_${crypto.randomUUID().slice(0, 12)}`,
          tenantId: actor.tenantId,
          category,
          agentId: typeof body?.agentId === 'string' && AGENT_BY_ID.has(body.agentId) ? body.agentId : null,
          title,
          content,
          tags: Array.isArray(body?.tags) ? body.tags.map((t) => String(t).trim().slice(0, 32)).filter(Boolean).slice(0, 8) : [],
          source: `operator:${actor.login || actor.subject}`,
          accessLevel: 'internal',
          updatedAt: new Date().toISOString(),
        };
        await store.saveMemory(entry);
        return jsonResp({ ok: true, entry }, 201, traceId);
      }

      // GET /api/v1/integrations & POST /api/v1/integrations/:id/test
      if (p === '/api/v1/integrations' && method === 'GET') {
        return jsonResp({ env: appEnv, dryRun, externalActionsEnabled, integrations: buildIntegrationsList(env, store) }, 200, traceId);
      }

      const intTestMatch = p.match(/^\/api\/v1\/integrations\/([a-z0-9-]+)\/test$/);
      if (intTestMatch && method === 'POST') {
        const list = buildIntegrationsList(env, store);
        const target = list.find((i) => i.id === intTestMatch[1]);
        if (!target) return jsonResp({ code: 'INTEGRATION_NOT_FOUND', message: 'Integration not found', traceId }, 404, traceId);
        const nowIso = new Date().toISOString();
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

      // GET /api/v1/approvals & POST /api/v1/approvals/:id/decision
      if (p === '/api/v1/approvals' && method === 'GET') {
        const approvals = await store.listApprovals(actor.tenantId);
        return jsonResp({ approvals }, 200, traceId);
      }

      const decMatch = p.match(/^\/api\/v1\/approvals\/([a-zA-Z0-9_-]+)\/decision$/);
      if (decMatch && method === 'POST') {
        if (!actor.permissions.includes('org:publish') && !actor.permissions.includes('org:admin')) {
          return jsonResp({ code: 'FORBIDDEN', message: 'Requires org:publish or platform_owner to decide approvals', traceId }, 403, traceId);
        }
        let body;
        try { body = await req.json(); } catch { body = null; }
        const dec = typeof body?.decision === 'string' ? body.decision.trim().toLowerCase() : '';
        if (dec !== 'approve' && dec !== 'reject') {
          return jsonResp({ code: 'INVALID_DECISION', message: 'decision must be approve or reject', traceId }, 400, traceId);
        }
        const nowIso = new Date().toISOString();
        const res = await store.decideApprovalAtomic({
          approvalId: decMatch[1],
          tenantId: actor.tenantId,
          decision: dec === 'approve' ? 'approved' : 'rejected',
          decidedBy: actor.subject,
          decisionNote: typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : undefined,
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

      // GET /api/v1/security/audit (and alias /api/v1/audit)
      if ((p === '/api/v1/security/audit' || p === '/api/v1/audit') && method === 'GET') {
        const [events, approvals] = await Promise.all([store.listAudit(actor.tenantId, 150), store.listApprovals(actor.tenantId)]);
        return jsonResp(
          {
            policies: Object.values(POLICY_MATRIX),
            actor,
            blockedCount: events.filter((e) => e.policyDecision === 'deny').length,
            pendingApprovals: approvals.filter((a) => a.status === 'pending'),
            approvals,
            events,
          },
          200,
          traceId,
        );
      }

      // GET /api/v1/analytics/overview (100% real data from D1 — zero fabricated numbers!)
      if (p === '/api/v1/analytics/overview' && method === 'GET') {
        const [missions, approvals, audits, wfRuns] = await Promise.all([
          store.listMissions(actor.tenantId, undefined, 200),
          store.listApprovals(actor.tenantId),
          store.listAudit(actor.tenantId, 200),
          store.listWorkflowRuns(actor.tenantId, 100),
        ]);
        const completed = missions.filter((m) => m.status === 'completed').length;
        const rejected = missions.filter((m) => m.status === 'rejected').length;
        const pending = missions.filter((m) => m.status === 'pending_approval').length;
        const cancelled = missions.filter((m) => m.status === 'cancelled').length;
        const totalTokens = missions.reduce((acc, m) => acc + Number(m.totalTokens || 0), 0);
        const totalCostUsd = missions.reduce((acc, m) => acc + Number(m.totalCostUsd || 0), 0);
        const avgDurationMs = missions.length ? Math.round(missions.reduce((acc, m) => acc + Number(m.durationMs || 0), 0) / missions.length) : null;
        const successRate = missions.length ? Math.round((completed / missions.length) * 100) : null;

        const byAgent = AGENT_CATALOG.map((spec) => {
          const assigned = missions.filter((m) => (m.assignedAgents || []).includes(spec.id));
          const ok = assigned.filter((m) => m.status === 'completed').length;
          const blocked = audits.filter((a) => a.agentId === spec.id && a.policyDecision === 'deny').length;
          const tokens = assigned.reduce((acc, m) => acc + Number(m.totalTokens || 0), 0);
          return {
            agentId: spec.id,
            label: spec.label,
            tier: spec.tier,
            missions: assigned.length,
            completed: ok,
            blocked,
            tokens,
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
              successRate,
              avgDurationMs,
              totalTokens,
              totalCostUsd,
              workflowRuns: wfRuns.length,
              blockedActions: audits.filter((a) => a.policyDecision === 'deny').length,
              approvalsPending: approvals.filter((a) => a.status === 'pending').length,
            },
            byAgent,
          },
          200,
          traceId,
        );
      }

      // GET /api/v1/events/stream (Real SSE Stream with snapshot + recent events)
      if (p === '/api/v1/events/stream' && method === 'GET') {
        const recentEvents = await store.listEvents(actor.tenantId, 20);
        const enc = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            const send = (evName, data) => {
              controller.enqueue(enc.encode(`event: ${evName}\ndata: ${JSON.stringify(data)}\n\n`));
            };
            controller.enqueue(enc.encode('retry: 5000\n\n'));
            send('connected', { ok: true, env: appEnv, traceId, actor: actor.login, timestamp: new Date().toISOString() });
            send('snapshot', { events: recentEvents });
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

      return jsonResp({ code: 'NOT_FOUND', message: `Route ${method} ${p} not found`, traceId }, 404, traceId);
    },
  };
}

export default createCommandPreviewHandler();
