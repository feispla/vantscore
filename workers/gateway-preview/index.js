/**
 * VANTS AI Gateway — Cloudflare Workers Preview Runtime ($0 · 100% Aislado)
 * -----------------------------------------------------------------------------
 * Implementa el contrato OpenAPI `gateway.openapi.yaml`, `gateway-event-v1` y
 * `AGENT_POLICY_MATRIX.md` sobre Cloudflare Workers + D1 exclusivo de Preview
 * (`vants-gateway-preview-db`).
 *
 * Garantías de seguridad:
 *  - APP_ENV=preview, DRY_RUN=true, EXTERNAL_ACTIONS_ENABLED=false, MODEL_PROVIDER=mock.
 *  - Prohibido PREVIEW_AUTH_MODE=fixture si APP_ENV=production.
 *  - Nunca confía en userRole, tenantId, organizationId ni permissions del body.
 *  - Aprobaciones HITL one-shot atómicas (SQLite WHERE status = 'pending').
 *  - Verificación HMAC-SHA256 timing-safe con anti-replay (<=300 s) en /internal/v1/events.
 */

import { renderPreviewConsoleHtml } from './ui.js';

const AGENTS = [
  { id: 'scout', label: 'ScoutAgent', status: 'available', capabilities: ['scouting', 'telemetry', 'profiles'] },
  { id: 'tactics', label: 'TacticsAgent', status: 'available', capabilities: ['maps', 'strategy', 'matchups'] },
  { id: 'sponsor', label: 'SponsorAgent', status: 'available', capabilities: ['roi', 'emv', 'proposals'] },
  { id: 'community', label: 'CommunityAgent', status: 'available', capabilities: ['moderation', 'announcements', 'welcome'] },
  { id: 'platform_ops', label: 'PlatformOpsAgent', status: 'available', capabilities: ['health', 'diagnostics', 'issues'] },
  { id: 'intel', label: 'IntelAgent', status: 'available', capabilities: ['benchmarks', 'market'] },
  { id: 'growth', label: 'GrowthAgent', status: 'available', capabilities: ['onboarding', 'retention', 'wcau'] },
  { id: 'tournament', label: 'TournamentAgent', status: 'available', capabilities: ['check-in', 'reminders', 'brackets'] },
  { id: 'creator', label: 'CreatorAgent', status: 'available', capabilities: ['clips', 'metadata', 'subtitles'] },
  { id: 'support', label: 'SupportAgent', status: 'available', capabilities: ['tickets', 'faq', 'triage'] },
];

const ALLOWED_SOURCE_APPS = new Set(['web', 'desktop', 'android', 'discord', 'internal']);
const FORBIDDEN_CLIENT_KEYS = new Set(['userRole', 'tenantId', 'organizationId', 'permissions', 'role', 'actorSub']);
const ALLOWED_MISSION_KEYS = new Set(['prompt', 'sourceApp', 'targetAgent', 'game', 'language', 'context']);

const ALLOWED_EVENT_PRODUCERS = new Set([
  'vants-web',
  'vants-integrations',
  'vants-faceit-webhook',
  'vantsbot',
  'vants-desktop',
  'vants-clipper',
  'vants-gateway',
  'preview-fixture',
]);

const ALLOWED_EVENT_NAMES = new Set([
  'tournament.inscriptions_opened',
  'inscription.created',
  'match.finished',
  'match.scheduled',
  'match.canceled',
  'clip.published',
  'game.session_started',
  'game.session_ended',
  'anticheat.passed',
  'clip.highlights_ready',
  'post.generated',
  'alert.detected',
  'stream.live',
  'player.registered',
  'player.profile_completed',
  'identity.game_account_linked',
  'team.recruitment.created',
  'community.post.created',
  'community.content.flagged',
  'support.ticket.created',
  'system.service.degraded',
  'system.service.recovered',
]);

const FIXTURE_ACTORS = {
  'preview-owner-token': {
    subject: 'usr_preview_owner',
    tenantId: 'tenant_preview_alpha',
    role: 'platform_owner',
    permissions: ['org:read', 'org:write', 'org:publish', 'org:admin'],
  },
  'preview-player-token': {
    subject: 'usr_preview_player',
    tenantId: 'tenant_preview_alpha',
    role: 'player',
    permissions: ['org:read'],
  },
  'preview-other-tenant-token': {
    subject: 'usr_preview_beta',
    tenantId: 'tenant_preview_beta',
    role: 'org_owner',
    permissions: ['org:read', 'org:write', 'org:publish'],
  },
};

const A4_PROHIBITED = new Set(['manipulate_ranking', 'bypass_anticheat', 'exfiltrate_keys', 'exec_llm_code', 'mutate_prod_secrets']);
const A3_APPROVAL = new Set(['ban_user', 'modify_official_result', 'issue_refund', 'publish_discord_alert', 'send_sponsor_pitch']);
const A2_CONSENT = new Set(['send_tournament_reminder', 'publish_clip', 'send_push_notification']);
const A0_A1_AUTO = new Set(['fetch_player_telemetry', 'calculate_sponsor_roi', 'benchmark_competitors', 'simulate_matchup_plan', 'prepare_report']);

function boolEnv(v, def) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
}

export function evaluatePolicy(tool, { dryRun, externalActionsEnabled, hasExplicitConsent = false }) {
  const k = String(tool || '').trim().toLowerCase();
  if (A4_PROHIBITED.has(k)) return { level: 'A4', decision: 'deny', reason: 'prohibited_non_delegable_action' };
  if (A3_APPROVAL.has(k)) return { level: 'A3', decision: 'approval', reason: 'high_impact_requires_human_approval' };
  if (A2_CONSENT.has(k)) {
    if (dryRun || !externalActionsEnabled) return { level: 'A2', decision: 'approval', reason: 'preview_dry_run_blocks_external_auto_execution' };
    return hasExplicitConsent
      ? { level: 'A2', decision: 'auto', reason: 'consented_action_allowed' }
      : { level: 'A2', decision: 'consent', reason: 'missing_explicit_user_consent' };
  }
  if (A0_A1_AUTO.has(k)) return { level: 'A1', decision: 'auto', reason: 'read_or_draft_allowed' };
  return { level: 'A3', decision: 'approval', reason: 'unknown_tool_fail_closed' };
}

function planDeterministic(prompt, targetAgent) {
  const p = String(prompt || '').toLowerCase();
  const agents = new Set();
  const proposedActions = [];

  if (targetAgent && AGENTS.some((a) => a.id === targetAgent)) agents.add(targetAgent);
  if (/crecimiento|onboard|registro|retenci[oó]n|referido|wcau|growth/i.test(p)) agents.add('growth');
  if (/torneo|bracket|check-in|inscripci[oó]n|recordatorio/i.test(p)) agents.add('tournament');
  if (/scout|jugador|elo|talento|fichaje|valorant|cs2|faceit/i.test(p)) agents.add('scout');
  if (/t[aá]ctica|mapa|lineup|estrategia/i.test(p)) agents.add('tactics');
  if (/clip|youtube|tiktok|short|reel|subt[ií]tulo|creador/i.test(p)) agents.add('creator');
  if (/patrocin|sponsor|roi|marca|comercial/i.test(p)) agents.add('sponsor');
  if (/anuncio|discord|comunidad|modera|publica/i.test(p)) agents.add('community');
  if (/ticket|soporte|disputa|reclamo|ayuda/i.test(p)) agents.add('support');
  if (/servicio|salud|deploy|error|latencia|ops/i.test(p)) agents.add('platform_ops');

  if (agents.size === 0) agents.add('growth');

  if (/publica|anuncio|discord/i.test(p)) {
    proposedActions.push({
      tool: 'publish_discord_alert',
      label: 'Publicar anuncio en Discord',
      argumentsObj: { channel: 'anuncios', preview: true },
      risk: 'high',
    });
  }
  if (/recordatorio|notif/i.test(p)) {
    proposedActions.push({
      tool: 'send_tournament_reminder',
      label: 'Enviar recordatorio a inscritos',
      argumentsObj: { segment: 'opted_in_players' },
      risk: 'medium',
    });
  }
  if (/clip.*public|subir.*(tiktok|youtube)/i.test(p)) {
    proposedActions.push({
      tool: 'publish_clip',
      label: 'Publicar clip vertical 9:16',
      argumentsObj: { format: '9:16' },
      risk: 'medium',
    });
  }

  const selectedAgents = [...agents];
  const summary = `Plan determinista Preview (${selectedAgents.join(', ')}): análisis completado sin mutar producción${
    proposedActions.length ? `; ${proposedActions.length} acción(es) en cola HITL.` : '.'
  }`;
  return { selectedAgents, proposedActions, summary };
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualStr(a, b) {
  const aa = new TextEncoder().encode(String(a || ''));
  const bb = new TextEncoder().encode(String(b || ''));
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function createMemoryStore() {
  const missions = new Map();
  const idem = new Map();
  const approvals = new Map();
  const audits = [];
  const events = new Set();

  return {
    mode: 'memory',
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
    async listMissions(tenantId, status, limit) {
      return [...missions.values()]
        .filter((m) => m.tenantId === tenantId && (!status || m.status === status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
    },
    async insertApproval(a) {
      approvals.set(a.approvalId, a);
    },
    async listApprovals(tenantId) {
      return [...approvals.values()].filter((a) => a.tenantId === tenantId);
    },
    async decideApprovalAtomic({ approvalId, tenantId, decision, decidedBy, decisionNote, decidedAt }) {
      const a = approvals.get(approvalId);
      if (!a || a.tenantId !== tenantId) return { ok: false, code: 'NOT_FOUND' };
      if (a.status !== 'pending') return { ok: false, code: 'ALREADY_DECIDED' };
      a.status = decision;
      a.decidedBy = decidedBy;
      a.decisionNote = decisionNote;
      a.decidedAt = decidedAt;
      return { ok: true, approval: a };
    },
    async countPendingForMission(missionId) {
      let c = 0;
      for (const a of approvals.values()) {
        if (a.missionId === missionId && a.status === 'pending') c += 1;
      }
      return c;
    },
    async appendAudit(entry) {
      audits.push(entry);
    },
    async listAudit(tenantId, limit) {
      return audits.filter((x) => x.tenantId === tenantId).slice(-limit);
    },
    async claimEvent(ev) {
      if (events.has(ev.eventId)) return false;
      events.add(ev.eventId);
      return true;
    },
    async counts() {
      let pendingApprovals = 0;
      for (const a of approvals.values()) if (a.status === 'pending') pendingApprovals += 1;
      return { storedMissions: missions.size, pendingApprovals, processedEvents: events.size };
    },
  };
}

function createD1Store(db) {
  return {
    mode: 'd1-preview',
    async getIdem(keyHash) {
      const row = await db.prepare('SELECT mission_id FROM gateway_idempotency WHERE key_hash = ?').bind(keyHash).first();
      return row?.mission_id || null;
    },
    async saveMissionAndIdem(keyHash, m) {
      await db.batch([
        db
          .prepare(
            `INSERT INTO gateway_missions (
              mission_id, tenant_id, actor_sub, source_app, prompt, game, language, status,
              summary, selected_agents_json, approvals_pending, trace_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            m.missionId,
            m.tenantId,
            m.actorSub,
            m.sourceApp,
            m.prompt,
            m.game || null,
            m.language,
            m.status,
            m.summary || null,
            JSON.stringify(m.selectedAgents || []),
            m.approvalsPending || 0,
            m.traceId,
            m.createdAt,
            m.updatedAt,
          ),
        db
          .prepare(
            `INSERT OR IGNORE INTO gateway_idempotency (key_hash, mission_id, tenant_id, actor_sub, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(keyHash, m.missionId, m.tenantId, m.actorSub, m.createdAt),
      ]);
    },
    async updateMission(m) {
      await db
        .prepare(
          `UPDATE gateway_missions
             SET status = ?, summary = ?, selected_agents_json = ?, approvals_pending = ?, updated_at = ?
           WHERE mission_id = ?`,
        )
        .bind(m.status, m.summary || null, JSON.stringify(m.selectedAgents || []), m.approvalsPending || 0, m.updatedAt, m.missionId)
        .run();
    },
    async getMission(id) {
      const r = await db.prepare('SELECT * FROM gateway_missions WHERE mission_id = ?').bind(id).first();
      if (!r) return null;
      return {
        missionId: r.mission_id,
        tenantId: r.tenant_id,
        actorSub: r.actor_sub,
        sourceApp: r.source_app,
        prompt: r.prompt,
        game: r.game || undefined,
        language: r.language,
        status: r.status,
        summary: r.summary || undefined,
        selectedAgents: JSON.parse(r.selected_agents_json || '[]'),
        approvalsPending: Number(r.approvals_pending || 0),
        traceId: r.trace_id,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    },
    async listMissions(tenantId, status, limit) {
      const stmt = status
        ? db
            .prepare('SELECT * FROM gateway_missions WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?')
            .bind(tenantId, status, limit)
        : db.prepare('SELECT * FROM gateway_missions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit);
      const { results } = await stmt.all();
      return (results || []).map((r) => ({
        missionId: r.mission_id,
        tenantId: r.tenant_id,
        actorSub: r.actor_sub,
        sourceApp: r.source_app,
        prompt: r.prompt,
        game: r.game || undefined,
        language: r.language,
        status: r.status,
        summary: r.summary || undefined,
        selectedAgents: JSON.parse(r.selected_agents_json || '[]'),
        approvalsPending: Number(r.approvals_pending || 0),
        traceId: r.trace_id,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    },
    async insertApproval(a) {
      await db
        .prepare(
          `INSERT INTO gateway_approvals (
            approval_id, mission_id, tenant_id, action_id, tool, label, arguments_json, risk, status, requested_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          a.approvalId,
          a.missionId,
          a.tenantId,
          a.actionId,
          a.tool,
          a.label,
          a.argumentsJson,
          a.risk,
          a.status,
          a.requestedBy,
          a.createdAt,
        )
        .run();
    },
    async listApprovals(tenantId) {
      const { results } = await db
        .prepare('SELECT * FROM gateway_approvals WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100')
        .bind(tenantId)
        .all();
      return (results || []).map((r) => ({
        approvalId: r.approval_id,
        missionId: r.mission_id,
        tenantId: r.tenant_id,
        actionId: r.action_id,
        tool: r.tool,
        label: r.label,
        argumentsJson: r.arguments_json,
        risk: r.risk,
        status: r.status,
        requestedBy: r.requested_by,
        decidedBy: r.decided_by || undefined,
        decisionNote: r.decision_note || undefined,
        createdAt: r.created_at,
        decidedAt: r.decided_at || undefined,
      }));
    },
    async decideApprovalAtomic({ approvalId, tenantId, decision, decidedBy, decisionNote, decidedAt }) {
      const upd = await db
        .prepare(
          `UPDATE gateway_approvals
             SET status = ?, decided_by = ?, decision_note = ?, decided_at = ?
           WHERE approval_id = ? AND tenant_id = ? AND status = 'pending'`,
        )
        .bind(decision, decidedBy, decisionNote || null, decidedAt, approvalId, tenantId)
        .run();
      if (upd.meta?.changes === 1) {
        const row = await db.prepare('SELECT * FROM gateway_approvals WHERE approval_id = ?').bind(approvalId).first();
        return {
          ok: true,
          approval: {
            approvalId: row.approval_id,
            missionId: row.mission_id,
            tenantId: row.tenant_id,
            actionId: row.action_id,
            tool: row.tool,
            label: row.label,
            argumentsJson: row.arguments_json,
            risk: row.risk,
            status: row.status,
            requestedBy: row.requested_by,
            decidedBy: row.decided_by || undefined,
            decisionNote: row.decision_note || undefined,
            createdAt: row.created_at,
            decidedAt: row.decided_at || undefined,
          },
        };
      }
      const exists = await db
        .prepare('SELECT status FROM gateway_approvals WHERE approval_id = ? AND tenant_id = ?')
        .bind(approvalId, tenantId)
        .first();
      if (!exists) return { ok: false, code: 'NOT_FOUND' };
      return { ok: false, code: 'ALREADY_DECIDED' };
    },
    async countPendingForMission(missionId) {
      const r = await db
        .prepare("SELECT COUNT(*) AS n FROM gateway_approvals WHERE mission_id = ? AND status = 'pending'")
        .bind(missionId)
        .first();
      return Number(r?.n || 0);
    },
    async appendAudit(entry) {
      await db
        .prepare(
          `INSERT INTO gateway_tool_audit (log_id, tenant_id, mission_id, actor_sub, tool, policy_decision, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(entry.logId, entry.tenantId, entry.missionId, entry.actorSub, entry.tool, entry.policyDecision, entry.reason, entry.createdAt)
        .run();
    },
    async listAudit(tenantId, limit) {
      const { results } = await db
        .prepare('SELECT * FROM gateway_tool_audit WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?')
        .bind(tenantId, limit)
        .all();
      return (results || []).map((r) => ({
        logId: r.log_id,
        tenantId: r.tenant_id,
        missionId: r.mission_id,
        actorSub: r.actor_sub,
        tool: r.tool,
        policyDecision: r.policy_decision,
        reason: r.reason,
        createdAt: r.created_at,
      }));
    },
    async claimEvent(ev) {
      const r = await db
        .prepare(
          `INSERT OR IGNORE INTO gateway_event_inbox (event_id, producer, event_name, schema_version, tenant_id, trace_id, status, received_at)
           VALUES (?, ?, ?, 1, ?, ?, 'accepted', ?)`,
        )
        .bind(ev.eventId, ev.producer, ev.eventName, ev.tenantId, ev.traceId, ev.receivedAt)
        .run();
      return Number(r.meta?.changes || 0) === 1;
    },
    async counts() {
      const [m, a, e] = await Promise.all([
        db.prepare('SELECT COUNT(*) AS n FROM gateway_missions').first(),
        db.prepare("SELECT COUNT(*) AS n FROM gateway_approvals WHERE status = 'pending'").first(),
        db.prepare('SELECT COUNT(*) AS n FROM gateway_event_inbox').first(),
      ]);
      return {
        storedMissions: Number(m?.n || 0),
        pendingApprovals: Number(a?.n || 0),
        processedEvents: Number(e?.n || 0),
      };
    },
  };
}

function jsonResp(body, status, traceId, appEnv = 'preview') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-trace-id': traceId,
      'x-robots-tag': 'noindex, nofollow',
      'x-vants-gateway-env': appEnv,
    },
  });
}

function authenticateFixture(req, authMode, appEnv) {
  if (appEnv === 'production' && authMode === 'fixture') {
    return { error: 'INVALID_GATEWAY_CONFIG', status: 500 };
  }
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return { error: 'UNAUTHORIZED', status: 401 };
  const tok = auth.slice(7).trim();
  const actor = FIXTURE_ACTORS[tok];
  if (!actor) return { error: 'INVALID_TOKEN', status: 401 };
  return { actor };
}

export function createWorkerHandler(customStore = null) {
  const fallbackMemStore = customStore || createMemoryStore();

  return {
    async fetch(req, env = {}) {
      const appEnv = String(env.APP_ENV || 'preview').trim().toLowerCase();
      const authMode = String(env.PREVIEW_AUTH_MODE || 'fixture').trim().toLowerCase();
      const dryRun = boolEnv(env.DRY_RUN, true);
      const externalActionsEnabled = boolEnv(env.EXTERNAL_ACTIONS_ENABLED, false);
      const modelProvider = String(env.MODEL_PROVIDER || 'mock').trim().toLowerCase();

      const incomingTrace = (req.headers.get('x-trace-id') || '').trim();
      const traceId = /^[a-zA-Z0-9_-]{8,128}$/.test(incomingTrace) ? incomingTrace : `tr_${crypto.randomUUID()}`;

      if (appEnv === 'production' && authMode === 'fixture') {
        return jsonResp({ code: 'INVALID_GATEWAY_CONFIG', message: 'Fixture auth forbidden in production', traceId }, 500, traceId, appEnv);
      }

      const store = env.GATEWAY_DB ? createD1Store(env.GATEWAY_DB) : fallbackMemStore;
      const url = new URL(req.url);
      const p = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method.toUpperCase();

      if ((p === '/' || p === '/ui') && method === 'GET') {
        return new Response(renderPreviewConsoleHtml(), {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'x-trace-id': traceId,
            'x-robots-tag': 'noindex, nofollow',
            'x-vants-gateway-env': appEnv,
          },
        });
      }

      if (p === '/healthz' && method === 'GET') {
        return jsonResp({ ok: true, service: 'vants-ai-gateway-preview', runtime: 'cloudflare-workers', env: appEnv, dryRun }, 200, traceId, appEnv);
      }

      if (p === '/readyz' && method === 'GET') {
        return jsonResp(
          {
            ok: true,
            service: 'vants-ai-gateway-preview',
            runtime: 'cloudflare-workers',
            env: appEnv,
            authMode,
            storeMode: store.mode,
            modelProvider,
            dryRun,
            externalActionsEnabled,
          },
          200,
          traceId,
          appEnv,
        );
      }

      // Internal HMAC event ingestion (gateway-event-v1)
      if (p === '/internal/v1/events' && method === 'POST') {
        const secret = String(env.VANTS_BUS_SECRET || '').trim();
        const project = (req.headers.get('x-vants-project') || '').trim();
        const ts = (req.headers.get('x-vants-timestamp') || '').trim();
        const sig = (req.headers.get('x-vants-signature') || '').trim().replace(/^sha256=/i, '');
        const rawBody = await req.text();

        const nowSec = Math.floor(Date.now() / 1000);
        const tsNum = Number(ts);
        if (!secret || !project || !ts || !sig || !Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
          return jsonResp({ code: 'INVALID_HMAC', message: 'Missing or expired HMAC headers', traceId }, 401, traceId, appEnv);
        }
        const expected = await hmacSha256Hex(secret, `${ts}.${rawBody}`);
        if (!timingSafeEqualStr(sig, expected)) {
          return jsonResp({ code: 'INVALID_HMAC', message: 'Invalid HMAC signature', traceId }, 401, traceId, appEnv);
        }

        let ev;
        try { ev = JSON.parse(rawBody); } catch { ev = null; }
        const eventId = typeof ev?.event_id === 'string' ? ev.event_id.trim() : '';
        const eventName = typeof ev?.event_name === 'string' ? ev.event_name.trim() : '';
        const producer = typeof ev?.producer === 'string' ? ev.producer.trim() : '';
        const tenantId = typeof ev?.tenant_id === 'string' ? ev.tenant_id.trim() : '';

        if (
          eventId.length < 8 ||
          eventId.length > 128 ||
          ev?.schema_version !== 1 ||
          !ALLOWED_EVENT_NAMES.has(eventName) ||
          !ALLOWED_EVENT_PRODUCERS.has(producer) ||
          !tenantId ||
          !ev?.payload ||
          typeof ev.payload !== 'object' ||
          Array.isArray(ev.payload) ||
          Object.keys(ev.payload).length > 50
        ) {
          return jsonResp({ code: 'INVALID_EVENT_ENVELOPE', message: 'Event violates gateway-event-v1 schema', traceId }, 422, traceId, appEnv);
        }

        const claimed = await store.claimEvent({
          eventId,
          producer,
          eventName,
          tenantId,
          traceId,
          receivedAt: new Date().toISOString(),
        });
        if (!claimed) {
          return jsonResp({ code: 'DUPLICATE_EVENT', message: `Event ${eventId} already processed`, traceId }, 409, traceId, appEnv);
        }
        return jsonResp({ accepted: true, event_id: eventId, event_name: eventName, dryRun, traceId }, 202, traceId, appEnv);
      }

      // Authenticated endpoints below
      const authRes = authenticateFixture(req, authMode, appEnv);
      if (!authRes.actor) {
        return jsonResp({ code: authRes.error, message: 'Authentication required', traceId }, authRes.status, traceId, appEnv);
      }
      const actor = authRes.actor;

      if (p === '/api/v1/agents' && method === 'GET') {
        return jsonResp({ agents: AGENTS }, 200, traceId, appEnv);
      }

      if (p === '/internal/v1/metrics' && method === 'GET') {
        const counts = await store.counts();
        return jsonResp({ env: appEnv, dryRun, storeMode: store.mode, ...counts }, 200, traceId, appEnv);
      }

      if (p === '/api/v1/missions' && method === 'POST') {
        const idemKey = (req.headers.get('idempotency-key') || '').trim();
        if (idemKey.length < 16 || idemKey.length > 128) {
          return jsonResp({ code: 'INVALID_IDEMPOTENCY_KEY', message: 'Idempotency-Key (16-128 chars) is required', traceId }, 400, traceId, appEnv);
        }
        let body;
        try { body = await req.json(); } catch { body = null; }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return jsonResp({ code: 'INVALID_BODY', message: 'JSON object body required', traceId }, 400, traceId, appEnv);
        }
        for (const k of Object.keys(body)) {
          if (FORBIDDEN_CLIENT_KEYS.has(k)) {
            return jsonResp({ code: 'FORBIDDEN_CLIENT_TRUST_FIELD', message: `Field "${k}" is forbidden`, traceId }, 400, traceId, appEnv);
          }
          if (!ALLOWED_MISSION_KEYS.has(k)) {
            return jsonResp({ code: 'ADDITIONAL_PROPERTY_NOT_ALLOWED', message: `Unknown field "${k}"`, traceId }, 400, traceId, appEnv);
          }
        }
        const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
        if (prompt.length < 2 || prompt.length > 4000) {
          return jsonResp({ code: 'INVALID_PROMPT', message: 'prompt must be 2..4000 chars', traceId }, 400, traceId, appEnv);
        }
        const sourceApp = typeof body.sourceApp === 'string' ? body.sourceApp.trim().toLowerCase() : '';
        if (!ALLOWED_SOURCE_APPS.has(sourceApp)) {
          return jsonResp({ code: 'INVALID_SOURCE_APP', message: 'Invalid sourceApp', traceId }, 400, traceId, appEnv);
        }

        const keyHash = (await sha256Hex(`${actor.tenantId}|${actor.subject}|${idemKey}`)).slice(0, 48);
        const existingId = await store.getIdem(keyHash);
        if (existingId) {
          const ex = await store.getMission(existingId);
          if (ex) {
            return jsonResp({ missionId: ex.missionId, status: 'queued', traceId: ex.traceId, statusUrl: `/api/v1/missions/${ex.missionId}` }, 202, traceId, appEnv);
          }
        }

        const nowIso = new Date().toISOString();
        const missionId = `msn_${crypto.randomUUID()}`;
        const plan = planDeterministic(prompt, body.targetAgent);

        let pendingApprovals = 0;
        const approvalsToInsert = [];
        const auditsToInsert = [];

        for (const act of plan.proposedActions) {
          const evalRes = evaluatePolicy(act.tool, { dryRun, externalActionsEnabled });
          auditsToInsert.push({
            logId: `aud_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            missionId,
            actorSub: actor.subject,
            tool: act.tool,
            policyDecision: evalRes.decision,
            reason: evalRes.reason,
            createdAt: nowIso,
          });
          if (evalRes.decision === 'approval' || evalRes.decision === 'consent') {
            pendingApprovals += 1;
            const actionId = 'act_' + (await sha256Hex(`${act.tool}|${JSON.stringify(act.argumentsObj)}|${actor.tenantId}|${actor.subject}`)).slice(0, 24);
            approvalsToInsert.push({
              approvalId: `apr_${crypto.randomUUID()}`,
              missionId,
              tenantId: actor.tenantId,
              actionId,
              tool: act.tool,
              label: act.label,
              argumentsJson: JSON.stringify(act.argumentsObj),
              risk: act.risk,
              status: 'pending',
              requestedBy: actor.subject,
              createdAt: nowIso,
            });
          }
        }

        const mission = {
          missionId,
          tenantId: actor.tenantId,
          actorSub: actor.subject,
          sourceApp,
          prompt,
          game: typeof body.game === 'string' ? body.game.trim().slice(0, 64) : undefined,
          language: body.language === 'en' ? 'en' : 'es',
          status: pendingApprovals > 0 ? 'pending_approval' : 'completed',
          summary: plan.summary,
          selectedAgents: plan.selectedAgents,
          approvalsPending: pendingApprovals,
          traceId,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await store.saveMissionAndIdem(keyHash, mission);
        for (const a of approvalsToInsert) await store.insertApproval(a);
        for (const au of auditsToInsert) await store.appendAudit(au);

        return jsonResp({ missionId, status: 'queued', traceId, statusUrl: `/api/v1/missions/${missionId}` }, 202, traceId, appEnv);
      }

      if (p === '/api/v1/missions' && method === 'GET') {
        const status = (url.searchParams.get('status') || '').trim();
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));
        const list = await store.listMissions(actor.tenantId, status || undefined, limit);
        return jsonResp({ missions: list }, 200, traceId, appEnv);
      }

      const mMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)$/);
      if (mMatch && method === 'GET') {
        const m = await store.getMission(mMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) {
          return jsonResp({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404, traceId, appEnv);
        }
        return jsonResp(
          {
            missionId: m.missionId,
            status: m.status,
            summary: m.summary,
            selectedAgents: m.selectedAgents,
            approvalsPending: m.approvalsPending,
            traceId: m.traceId,
            createdAt: m.createdAt,
            updatedAt: m.updatedAt,
          },
          200,
          traceId,
          appEnv,
        );
      }

      const cancelMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)\/cancel$/);
      if (cancelMatch && method === 'POST') {
        const m = await store.getMission(cancelMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) {
          return jsonResp({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404, traceId, appEnv);
        }
        if (['completed', 'failed', 'cancelled'].includes(m.status)) {
          return jsonResp({ code: 'MISSION_ALREADY_TERMINAL', message: `Mission already ${m.status}`, traceId }, 409, traceId, appEnv);
        }
        m.status = 'cancelled';
        m.updatedAt = new Date().toISOString();
        await store.updateMission(m);
        return jsonResp({ missionId: m.missionId, status: m.status, traceId }, 200, traceId, appEnv);
      }

      if (p === '/api/v1/approvals' && method === 'GET') {
        const list = await store.listApprovals(actor.tenantId);
        return jsonResp({ approvals: list }, 200, traceId, appEnv);
      }

      const decMatch = p.match(/^\/api\/v1\/approvals\/([a-zA-Z0-9_-]+)\/decision$/);
      if (decMatch && method === 'POST') {
        let body;
        try { body = await req.json(); } catch { body = null; }
        const dec = typeof body?.decision === 'string' ? body.decision.trim().toLowerCase() : '';
        if (dec !== 'approve' && dec !== 'reject') {
          return jsonResp({ code: 'INVALID_DECISION', message: 'decision must be approve or reject', traceId }, 400, traceId, appEnv);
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
          return jsonResp(
            { code: res.code === 'NOT_FOUND' ? 'APPROVAL_NOT_FOUND' : 'ALREADY_DECIDED', message: res.code, traceId },
            res.code === 'NOT_FOUND' ? 404 : 409,
            traceId,
            appEnv,
          );
        }

        let execution = null;
        if (res.approval.status === 'approved') {
          execution = {
            executed: false,
            simulated: true,
            tool: res.approval.tool,
            status: 'simulated_dry_run',
            reason: 'preview_dry_run_enabled',
          };
          await store.appendAudit({
            logId: `aud_${crypto.randomUUID()}`,
            tenantId: actor.tenantId,
            missionId: res.approval.missionId,
            actorSub: actor.subject,
            tool: res.approval.tool,
            policyDecision: 'simulated_dry_run',
            reason: 'approved_simulated_in_preview',
            createdAt: nowIso,
          });
        }

        const parent = await store.getMission(res.approval.missionId);
        if (parent) {
          parent.approvalsPending = await store.countPendingForMission(parent.missionId);
          if (parent.approvalsPending === 0 && parent.status === 'pending_approval') {
            parent.status = 'completed';
            parent.updatedAt = nowIso;
          }
          await store.updateMission(parent);
        }

        return jsonResp({ approvalId: res.approval.approvalId, status: res.approval.status, execution, dryRun, traceId }, 200, traceId, appEnv);
      }

      if (p === '/api/v1/audit' && method === 'GET') {
        const events = await store.listAudit(actor.tenantId, 100);
        return jsonResp({ events }, 200, traceId, appEnv);
      }

      return jsonResp({ code: 'NOT_FOUND', message: `Route ${method} ${p} not found`, traceId }, 404, traceId, appEnv);
    },
  };
}

export default createWorkerHandler();
