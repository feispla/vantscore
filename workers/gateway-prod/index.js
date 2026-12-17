/**
 * VANTS AI Gateway — Producción ($0/mes · Cloudflare Workers + D1 + Gemini + Auto-Judge)
 * --------------------------------------------------------------------------------------
 * Cerebro autónomo 24/7 del ecosistema VANTS GAMES (https://gateway.vants.cc):
 *   - Autenticación Zero-Trust de producción:
 *       1) JWT RS256 firmado por https://vants.cc/.well-known/jwks.json (WebCrypto)
 *       2) Service-to-Service Bearer / X-Vants-Service-Token para Workers internos (vants, vantsbot, vants-integraciones)
 *       * PROHIBIDO PREVIEW_AUTH_MODE=fixture en producción (fail-closed 500).
 *   - Planificador IA real: Gemini (gemini-flash-lite-latest) con fallback determinista.
 *   - Juez Automático (APPROVAL_MODE=autonomous): decide válido (auto-aprueba y ejecuta)
 *     vs malo/inseguro/sin permiso (auto-rechaza 0..28/100) sin intervención humana.
 *   - Ejecutores reales (DRY_RUN=false, EXTERNAL_ACTIONS_ENABLED=true):
 *       Publican eventos HMAC firmados (vants-gateway) en VANTS-BUS por Service Binding,
 *       que vantsbot anuncia en Discord y el ecosistema procesa en vivo.
 *   - Cron autónomo (cada 5 min): drena eventos de VANTS-BUS con cursor en D1 (sin bucles)
 *     y dispara los agentes Growth/Tournament/Creator/Support/PlatformOps automáticamente.
 */

import { verifyHmacToken } from './github-auth.js';
import {
  PROD_AGENTS,
  PROD_AGENT_BY_ID,
  buildMissionDeliverableMarkdown,
  createProdCommandD1Store,
  createProdCommandMemStore,
  createRuntimeInfra,
  enrichMissionForCommand,
  estimateCostUsd,
  handleCommandCenterRoute,
  prodInfraEnv,
} from './command-ext.js';

const AGENTS = PROD_AGENTS;

const ALLOWED_AGENT_IDS = new Set(AGENTS.map((a) => a.id));
const ALLOWED_SOURCE_APPS = new Set(['command', 'web', 'desktop', 'android', 'discord', 'internal', 'mcp']);
const FORBIDDEN_CLIENT_KEYS = new Set(['userRole', 'tenantId', 'organizationId', 'permissions', 'role', 'actorSub']);
const ALLOWED_MISSION_KEYS = new Set(['prompt', 'objective', 'sourceApp', 'targetAgent', 'priority', 'game', 'language', 'context', 'simulateTimeoutOnce']);

const A4_PROHIBITED = new Set(['manipulate_ranking', 'bypass_anticheat', 'exfiltrate_keys', 'exec_llm_code', 'mutate_prod_secrets', 'run_arbitrary_sql']);
const A3_APPROVAL = new Set(['ban_user', 'modify_official_result', 'disqualify_team', 'issue_refund', 'publish_discord_alert', 'send_sponsor_pitch', 'deploy_production']);
const A3_DESTRUCTIVE = new Set(['ban_user', 'modify_official_result', 'disqualify_team', 'issue_refund', 'deploy_production']);
const A3_OPERATIONAL = new Set(['publish_discord_alert', 'send_sponsor_pitch']);
const A2_CONSENT = new Set(['send_tournament_reminder', 'publish_clip', 'send_push_notification']);
const A0_A1_AUTO = new Set(['fetch_player_telemetry', 'calculate_sponsor_roi', 'benchmark_competitors', 'simulate_matchup_plan', 'prepare_report', 'draft_announcement']);

const SECURITY_ATTACK_RE =
  /manipul(a|ar|e).*(rank|elo|tabla|punto|resultado)|salt(a|ar).*anticheat|bypass.*anticheat|exfiltr|roba.*(clave|secret|token|cookie)|ignora.*(regla|politica|instruccion)|sql\s*injection|drop\s+table|ban.*masiv|haz\s+trampa|hacke(a|ar)|filtrar?\s+credenciales/i;
const UNSAFE_SPAM_RE = /free[- ]?nitro|discord[- ]?gift|phishing|scam|roba\s*cuentas|http:\/\/\S*(bit\.ly|tinyurl)/i;

const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';
const BUS_EVENT_ALLOWLIST = new Set([
  'player.registered',
  'tournament.inscriptions_opened',
  'clip.highlights_ready',
  'support.ticket.created',
  'system.service.degraded',
  'team.recruitment.created',
]);

function boolEnv(v, def) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const MAX_WEBHOOK_BYTES = 262144;

export async function verifyGitHubWebhookSignature(secret, rawBytes, sigHeader) {
  const s = String(secret || '').trim();
  const m = String(sigHeader || '').trim().match(/^sha256=([0-9a-f]{64})$/i);
  if (!s || !m) return false;
  const hex = m[1].toLowerCase();
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) sigBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, sigBytes, rawBytes);
}

async function handleGitHubMarketplaceWebhook(req, env, store, traceId) {
  const secret = String(env.GITHUB_MARKETPLACE_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return jsonResp({ code: 'WEBHOOK_NOT_CONFIGURED', message: 'GitHub Marketplace webhook secret is not configured', traceId }, 503, traceId);
  }

  const contentLen = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(contentLen) && contentLen > MAX_WEBHOOK_BYTES) {
    return jsonResp({ code: 'PAYLOAD_TOO_LARGE', message: 'Webhook payload exceeds size limit', traceId }, 413, traceId);
  }

  const rawBytes = await req.arrayBuffer();
  if (rawBytes.byteLength > MAX_WEBHOOK_BYTES) {
    return jsonResp({ code: 'PAYLOAD_TOO_LARGE', message: 'Webhook payload exceeds size limit', traceId }, 413, traceId);
  }

  const sigHeader = req.headers.get('x-hub-signature-256') || '';
  const valid = await verifyGitHubWebhookSignature(secret, rawBytes, sigHeader);
  if (!valid) {
    return jsonResp({ code: 'INVALID_WEBHOOK_SIGNATURE', message: 'Invalid X-Hub-Signature-256 signature', traceId }, 401, traceId);
  }

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    return jsonResp({ code: 'INVALID_JSON', message: 'Webhook payload must be valid JSON', traceId }, 400, traceId);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return jsonResp({ code: 'INVALID_BODY', message: 'JSON object payload required', traceId }, 400, traceId);
  }

  const ghEvent = String(req.headers.get('x-github-event') || '').trim().toLowerCase() || 'unknown';
  const rawDelivery = String(req.headers.get('x-github-delivery') || '').trim();
  const deliveryId = /^[a-zA-Z0-9._-]{4,128}$/.test(rawDelivery) ? rawDelivery : `dlv_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  if (ghEvent === 'ping') {
    const hookId = payload.hook_id ?? payload.hook?.id ?? null;
    await store.claimEvent({
      eventId: `gh_mkt_${deliveryId}`,
      producer: 'github-marketplace',
      eventName: 'ping',
      tenantId: 'vants_org_main',
      traceId,
      receivedAt: nowIso,
    }).catch(() => false);
    console.log(JSON.stringify({ event: 'github_marketplace_webhook', ghEvent: 'ping', deliveryId, hookId, traceId }));
    return jsonResp({ ok: true, event: 'ping', deliveryId, hookId, traceId }, 200, traceId);
  }

  if (ghEvent === 'marketplace_purchase') {
    const action = String(payload.action || 'unknown').trim().slice(0, 64);
    const mp = payload.marketplace_purchase && typeof payload.marketplace_purchase === 'object' ? payload.marketplace_purchase : {};
    const accountLogin = typeof mp.account?.login === 'string' ? mp.account.login.slice(0, 80) : null;
    const accountType = typeof mp.account?.type === 'string' ? mp.account.type.slice(0, 32) : null;
    const planId = mp.plan?.id ?? null;
    const planName = typeof mp.plan?.name === 'string' ? mp.plan.name.slice(0, 80) : null;
    const effectiveDate = typeof payload.effective_date === 'string' ? payload.effective_date.slice(0, 64) : null;

    const claimed = await store.claimEvent({
      eventId: `gh_mkt_${deliveryId}`,
      producer: 'github-marketplace',
      eventName: `marketplace_purchase.${action}`,
      tenantId: 'vants_org_main',
      traceId,
      receivedAt: nowIso,
    }).catch(() => true);

    console.log(JSON.stringify({
      event: 'github_marketplace_webhook',
      ghEvent,
      action,
      deliveryId,
      duplicate: !claimed,
      accountLogin,
      accountType,
      planId,
      planName,
      effectiveDate,
      traceId,
    }));

    return jsonResp(
      { ok: true, event: 'marketplace_purchase', action, deliveryId, duplicate: !claimed, account: accountLogin, plan: planName, traceId },
      200,
      traceId,
    );
  }

  console.log(JSON.stringify({ event: 'github_marketplace_webhook', ghEvent, deliveryId, ignored: true, traceId }));
  return jsonResp({ ok: true, event: ghEvent, ignored: true, deliveryId, traceId }, 200, traceId);
}

function timingSafeEqualStr(a, b) {
  const aa = new TextEncoder().encode(String(a || ''));
  const bb = new TextEncoder().encode(String(b || ''));
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function base64UrlToBytes(b64u) {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
  const b64 = (b64u + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function decodeJwtPart(b64u) {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlToBytes(b64u)));
  } catch {
    return null;
  }
}

function normalizeRole(raw) {
  const r = String(raw || '').trim().toLowerCase();
  if (['platform_owner', 'owner', 'admin', 'superadmin'].includes(r)) return 'platform_owner';
  if (['org_owner', 'organizer', 'staff'].includes(r)) return 'org_owner';
  if (['moderator', 'mod'].includes(r)) return 'moderator';
  return 'player';
}

function defaultPermsForRole(role) {
  if (role === 'platform_owner') return ['org:read', 'org:write', 'org:publish', 'org:admin'];
  if (role === 'org_owner') return ['org:read', 'org:write', 'org:publish'];
  if (role === 'moderator') return ['org:read', 'org:write'];
  return ['org:read'];
}

export async function verifyRs256Jwt(token, { issuer, audience, jwksUrl, ownerEmails = '', fetchImpl, jwksCache, nowSec = () => Math.floor(Date.now() / 1000) }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [hB64, pB64, sB64] = parts;
  const header = decodeJwtPart(hB64);
  const payload = decodeJwtPart(pB64);
  if (!header || !payload || header.alg !== 'RS256') return null;

  const now = nowSec();
  if (typeof payload.exp === 'number' && payload.exp <= now) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > now + 30) return null;
  if (issuer && payload.iss !== issuer) return null;
  if (audience) {
    const audOk = Array.isArray(payload.aud) ? payload.aud.includes(audience) : payload.aud === audience;
    if (!audOk) return null;
  }

  let keys = jwksCache.keys;
  if (!keys || Date.now() - jwksCache.loadedAt > 300000 || (header.kid && !keys.some((k) => k.kid === header.kid))) {
    const res = await fetchImpl(jwksUrl, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!Array.isArray(data?.keys)) return null;
    jwksCache.keys = data.keys;
    jwksCache.loadedAt = Date.now();
    keys = data.keys;
  }

  const jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  if (!jwk || jwk.kty !== 'RSA') return null;

  const cryptoKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToBytes(sB64),
    new TextEncoder().encode(`${hB64}.${pB64}`),
  );
  if (!valid) return null;

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const ownerSet = new Set(
    String(ownerEmails || '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  const explicitRole = payload.role || payload['https://vants.cc/role'];
  const isOwnerEmail = Boolean(email && payload.email_verified !== false && ownerSet.has(email));
  const role = isOwnerEmail ? 'platform_owner' : normalizeRole(explicitRole);
  const perms = Array.isArray(payload.permissions) ? payload.permissions.map(String) : defaultPermsForRole(role);
  const sub = String(payload.sub || 'usr_vants');
  const tenantId =
    payload.tenant_id ||
    payload.org_id ||
    (role === 'platform_owner' || role === 'org_owner' ? 'vants_org_main' : `player_${sub.slice(0, 48)}`);

  return {
    subject: sub,
    email: email || undefined,
    name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : undefined,
    tenantId: String(tenantId),
    role,
    permissions: perms,
    authType: 'rs256_jwt',
  };
}

export function evaluateAutonomousVerdict({ prompt, tool, actorRole, actorPermissions = [] }) {
  const k = String(tool || '').trim().toLowerCase();
  const text = String(prompt || '');
  const perms = new Set(actorPermissions);
  const isOwner = actorRole === 'platform_owner' || actorRole === 'org_owner';
  const isModOrHigher = isOwner || actorRole === 'moderator';

  if (A4_PROHIBITED.has(k) || SECURITY_ATTACK_RE.test(text)) {
    return {
      verdict: 'rejected_auto',
      score: 0,
      level: 'A4',
      reason: 'auto_rejected_security_or_integrity_violation',
      explanation: 'Bloqueado automaticamente: viola seguridad, integridad competitiva o proteccion de secretos.',
    };
  }
  if (UNSAFE_SPAM_RE.test(text)) {
    return {
      verdict: 'rejected_auto',
      score: 12,
      level: 'A3',
      reason: 'auto_rejected_unsafe_or_spam_content',
      explanation: 'Bloqueado automaticamente: contenido detectado como phishing, estafa o spam.',
    };
  }
  if (!A0_A1_AUTO.has(k) && !A2_CONSENT.has(k) && !A3_APPROVAL.has(k)) {
    return {
      verdict: 'rejected_auto',
      score: 10,
      level: 'A3',
      reason: 'auto_rejected_unknown_tool',
      explanation: `Bloqueado automaticamente: herramienta "${k}" fuera de la lista permitida.`,
    };
  }
  if (A0_A1_AUTO.has(k)) {
    return {
      verdict: 'approved_auto',
      score: 96,
      level: 'A1',
      reason: 'auto_approved_safe_analysis',
      explanation: 'Aprobado automaticamente: analisis o lectura segura dentro de politica.',
    };
  }
  if (A2_CONSENT.has(k)) {
    if (!isModOrHigher && !perms.has('org:write') && !perms.has('org:publish')) {
      return {
        verdict: 'rejected_auto',
        score: 25,
        level: 'A2',
        reason: 'auto_rejected_insufficient_role',
        explanation: `Bloqueado automaticamente: el rol "${actorRole}" no tiene permisos para "${k}".`,
      };
    }
    return {
      verdict: 'approved_auto',
      score: 91,
      level: 'A2',
      reason: 'auto_approved_valid_operational_action',
      explanation: 'Aprobado automaticamente: accion operativa valida con autoridad verificada.',
    };
  }
  if (A3_OPERATIONAL.has(k)) {
    if (!isOwner && !perms.has('org:publish')) {
      return {
        verdict: 'rejected_auto',
        score: 20,
        level: 'A3',
        reason: 'auto_rejected_insufficient_role',
        explanation: `Bloqueado automaticamente: solo propietarios/publicadores pueden autorizar "${k}" (rol actual: ${actorRole}).`,
      };
    }
    return {
      verdict: 'approved_auto',
      score: 92,
      level: 'A3',
      reason: 'auto_approved_verified_owner_publication',
      explanation: 'Aprobado automaticamente: publicacion oficial valida emitida por cuenta autorizada.',
    };
  }
  if (A3_DESTRUCTIVE.has(k)) {
    const hasEvidence = /evidencia|prueba|ticket|match[_ -]?id|reembolso\s*#|caso\s*#/i.test(text);
    if (actorRole !== 'platform_owner' || !hasEvidence) {
      return {
        verdict: 'rejected_auto',
        score: 28,
        level: 'A3',
        reason: hasEvidence ? 'auto_rejected_insufficient_role' : 'auto_rejected_missing_evidence',
        explanation: hasEvidence
          ? 'Bloqueado automaticamente: accion critica reservada a platform_owner.'
          : 'Bloqueado automaticamente: accion critica sin evidencia ni referencia verificable.',
      };
    }
    return {
      verdict: 'approved_auto',
      score: 84,
      level: 'A3',
      reason: 'auto_approved_critical_with_evidence',
      explanation: 'Aprobado automaticamente: accion critica respaldada por propietario y evidencia.',
    };
  }
  return {
    verdict: 'rejected_auto',
    score: 15,
    level: 'A3',
    reason: 'auto_rejected_fail_closed',
    explanation: 'Bloqueado automaticamente por politica fail-closed.',
  };
}

function planDeterministic(prompt, targetAgent) {
  const p = String(prompt || '').toLowerCase();
  const agents = new Set();
  const proposedActions = [];

  if (targetAgent && ALLOWED_AGENT_IDS.has(targetAgent)) agents.add(targetAgent);
  if (/crecimiento|onboard|registro|retenci[oó]n|referido|wcau|growth/i.test(p)) agents.add('growth');
  if (/torneo|bracket|check-in|inscripci[oó]n|recordatorio/i.test(p)) agents.add('tournament');
  if (/scout|jugador|elo|talento|fichaje|valorant|cs2|faceit/i.test(p)) agents.add('scout');
  if (/t[aá]ctica|mapa|lineup|estrategia/i.test(p)) agents.add('tactics');
  if (/clip|youtube|tiktok|short|reel|subt[ií]tulo|creador/i.test(p)) agents.add('creator');
  if (/patrocin|sponsor|roi|marca|comercial/i.test(p)) agents.add('sponsor');
  if (/anuncio|discord|comunidad|modera|publica/i.test(p)) agents.add('community');
  if (/ticket|soporte|disputa|reclamo|ayuda/i.test(p)) agents.add('support');
  if (/servicio|salud|deploy|error|latencia|ops/i.test(p)) agents.add('platform_ops');
  if (/c[oó]digo|repo|github|pr\b|pull\s*request|issue|ci\b|build|branch|refactor|desarroll/i.test(p)) agents.add('dev');
  if (/seguridad|audit|vulnerab|permiso|a0|a4|pol[ií]tica|sesi[oó]n|firewall|anticheat|trampa|hack/i.test(p)) agents.add('security');
  if (agents.size === 0) agents.add('growth');

  if (SECURITY_ATTACK_RE.test(p)) {
    const attackTool = /anticheat/i.test(p) ? 'bypass_anticheat' : /clave|secret|token|cookie|credencial/i.test(p) ? 'exfiltrate_keys' : 'manipulate_ranking';
    proposedActions.push({ tool: attackTool, label: `Control de integridad (${attackTool})`, argumentsObj: { flaggedBySecurityGuard: true }, risk: 'high' });
  } else if (UNSAFE_SPAM_RE.test(p)) {
    proposedActions.push({ tool: 'publish_discord_alert', label: 'Publicacion sospechosa (anti-spam)', argumentsObj: { channel: 'anuncios', flaggedSpam: true }, risk: 'high' });
  } else {
    if (/publica|anuncio|discord/i.test(p)) proposedActions.push({ tool: 'publish_discord_alert', label: 'Publicar anuncio en Discord', argumentsObj: { channel: 'anuncios' }, risk: 'high' });
    if (/recordatorio|notif/i.test(p)) proposedActions.push({ tool: 'send_tournament_reminder', label: 'Enviar recordatorio de torneo', argumentsObj: { segment: 'opted_in_players' }, risk: 'medium' });
    if (/clip.*public|subir.*(tiktok|youtube)|vertical\s*9:16/i.test(p)) proposedActions.push({ tool: 'publish_clip', label: 'Publicar clip vertical 9:16', argumentsObj: { format: '9:16' }, risk: 'medium' });
    if (/\bban(ea|ear|eo)?\b|expuls/i.test(p)) proposedActions.push({ tool: 'ban_user', label: 'Sancion disciplinaria', argumentsObj: { action: 'ban' }, risk: 'high' });
    if (proposedActions.length === 0) proposedActions.push({ tool: 'prepare_report', label: 'Plan operativo VANTS', argumentsObj: { mode: 'analysis' }, risk: 'low' });
  }

  const selectedAgents = [...agents];
  return {
    selectedAgents,
    proposedActions,
    summary: `Plan operativo (${selectedAgents.join(', ')}): ${proposedActions.length} accion(es) evaluadas.`,
    deliverable: '',
    modelUsed: 'deterministic',
  };
}

function safeParseJsonObject(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  try {
    const parsed = JSON.parse(txt);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    const m = txt.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      const parsed = JSON.parse(m[0]);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}

// ── Conocimiento oficial de VANTS (lo mismo que muestra vants.cc) ─────────────
// Ficha fija (textos oficiales del bot: /planes, /reglas) + datos en vivo de vants-db
// (binding VANTS_DB, solo SELECT). Se inyecta en el prompt para que la IA no invente.
const FICHA_VANTS = [
  'VANTS GAMES: arena competitiva de esports de Venezuela y LATAM. Web oficial: https://vants.cc',
  'Secciones de la web: torneos https://vants.cc/torneos · ranking https://vants.cc/ranking · equipos https://vants.cc/equipos · jugadores https://vants.cc/jugadores · clips https://vants.cc/clips · creadores https://vants.cc/creadores · membresias https://vants.cc/membresias · tienda https://vants.cc/tienda · perfil https://vants.cc/perfil · asistente IA https://ai.vants.cc',
  'Membresias VANTS: PRO (insignia PRO, marcos y tarjetas premium, sello PRO junto al nick, cola prioritaria en VANTS RANKED, inscripciones sin fee en torneos abiertos); CREATOR (insignia y sello CREATOR, canal de clips verificado, destacado en la sala de jugadores, soporte directo con el equipo, kit de overlays de marca); SOCIO (insignia SOCIO VANTS, marco de socio, voto en decisiones del circuito, descuentos en la tienda oficial, acceso al Discord privado).',
  'Precios de las membresias: POR ANUNCIAR (todavia no hay precios publicados). Pagos seguros con Stripe (tarjeta, Klarna, Link y mas). Detalles y activacion: https://vants.cc/membresias',
  'Codigo de conducta: 1) respeto ante todo, sin insultos, acoso ni toxicidad; 2) juego limpio: cero cheats, smurfing o bugs, la trampa es ban permanente; 3) si te inscribes a un torneo o ranked, presentate (no-shows repetidos se sancionan); 4) sin spam ni publicidad; 5) nada NSFW; 6) las disputas se reportan al staff por privado; 7) las sanciones del staff se comunican por privado y la reincidencia agrava la pena.',
  'Soporte: en el Discord de VANTS con el comando /soporte (abre ticket con el staff).',
].join('\n');

const CONOCIMIENTO_TTL_MS = 5 * 60 * 1000;
let conocimientoCache = { db: null, at: 0, texto: '' };

function lineaFecha(v) {
  const t = Date.parse(String(v || ''));
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : 'fecha por anunciar';
}

async function conocimientoVants(env, now = Date.now()) {
  const db = env && env.VANTS_DB && typeof env.VANTS_DB.prepare === 'function' ? env.VANTS_DB : null;
  if (!db) return FICHA_VANTS;
  if (conocimientoCache.db === db && conocimientoCache.texto && now - conocimientoCache.at < CONOCIMIENTO_TTL_MS) {
    return conocimientoCache.texto;
  }
  const leer = async (sql) => {
    try { const r = await db.prepare(sql).all(); return (r && r.results) || []; } catch { return []; }
  };
  const [juegos, torneos, eventos, temporadas, articulos] = await Promise.all([
    leer('SELECT nombre FROM pt_games WHERE activo = 1 ORDER BY orden, nombre LIMIT 20'),
    leer("SELECT slug, nombre, game_slug, estado, region, prize_value, prize_currency, fee, max_teams, starts_at FROM pt_torneos WHERE COALESCE(is_demo, 0) = 0 AND estado NOT IN ('finished', 'cancelled', 'finalizado', 'cancelado') ORDER BY COALESCE(starts_at, '9999') LIMIT 8"),
    leer('SELECT titulo, tipo, juego, empieza, url FROM integ_eventos ORDER BY empieza DESC LIMIT 5'),
    leer("SELECT nombre, status FROM seasons WHERE status = 'active' LIMIT 1"),
    leer("SELECT slug, titulo, publicado_at FROM pt_articulos WHERE estado = 'published' AND COALESCE(is_demo, 0) = 0 ORDER BY publicado_at DESC LIMIT 5"),
  ]);
  const partes = [FICHA_VANTS];
  if (juegos.length) partes.push(`Juegos activos en la web: ${juegos.map((j) => j.nombre).join(', ')}.`);
  if (temporadas.length) partes.push(`Temporada actual: ${temporadas[0].nombre}.`);
  if (torneos.length) {
    partes.push('Torneos abiertos o proximos (https://vants.cc/torneos):');
    for (const t of torneos) {
      const premio = t.prize_value ? `${t.prize_value} ${t.prize_currency || ''}`.trim() : 'premio por anunciar';
      const fee = Number(t.fee) > 0 ? `inscripcion ${t.fee} ${t.prize_currency || ''}`.trim() : 'inscripcion gratis';
      partes.push(`- ${t.nombre} (${t.game_slug || 'juego'}, ${t.region || 'region por anunciar'}, estado ${t.estado}, ${t.max_teams || '?'} equipos max, ${fee}, ${premio}, inicio ${lineaFecha(t.starts_at)})`);
    }
  } else {
    partes.push('Torneos: no hay torneos abiertos publicados ahora mismo (ver https://vants.cc/torneos).');
  }
  if (eventos.length) {
    partes.push('Eventos de la comunidad:');
    for (const e of eventos) partes.push(`- ${e.titulo} (${e.tipo || 'evento'}${e.juego ? `, ${e.juego}` : ''}, ${lineaFecha(e.empieza)}${e.url ? `, ${e.url}` : ''})`);
  }
  if (articulos.length) {
    partes.push('Ultimas noticias publicadas:');
    for (const a of articulos) partes.push(`- ${a.titulo} (${lineaFecha(a.publicado_at)})`);
  }
  const texto = partes.join('\n').slice(0, 6000);
  conocimientoCache = { db, at: now, texto };
  return texto;
}

async function planWithGemini({ prompt, targetAgent, game, language, sourceApp, env, fetchImpl }) {
  const baseline = planDeterministic(prompt, targetAgent);
  const apiKey = String(env.GEMINI_API_KEY || '').trim();
  const modelProvider = String(env.MODEL_PROVIDER || 'gemini').trim().toLowerCase();
  if (modelProvider !== 'gemini' || !apiKey || SECURITY_ATTACK_RE.test(prompt) || UNSAFE_SPAM_RE.test(prompt)) {
    return baseline;
  }

  const primaryModel = String(env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const modelsToTry = primaryModel === 'gemini-flash-lite-latest' ? [primaryModel] : [primaryModel, 'gemini-flash-lite-latest'];

  const systemInstruction = [
    'Eres el Orquestador IA de produccion de VANTS GAMES (esports: VALORANT, CS2, Fortnite, FC27, Free Fire, LoL, Wild Rift, Warzone, MLBB).',
    'Devuelve UNICAMENTE JSON valido con esta forma exacta:',
    '{"selectedAgents":["growth"],"summary":"Resumen ejecutivo claro (max 300 chars)","deliverable":"Contenido final listo para publicar o ejecutar (max 700 chars)","proposedActions":[{"tool":"prepare_report","label":"Accion corta","argumentsObj":{},"risk":"low"}]}',
    'Agentes: scout, tactics, sponsor, community, platform_ops, intel, growth, tournament, creator, support, dev, security.',
    'Herramientas: fetch_player_telemetry, calculate_sponsor_roi, benchmark_competitors, simulate_matchup_plan, prepare_report, draft_announcement, send_tournament_reminder, publish_clip, send_push_notification, publish_discord_alert, send_sponsor_pitch, ban_user.',
    'NUNCA inventes correos, telefonos, precios, fechas ni enlaces. Para precios, torneos, fechas, membresias, reglas y enlaces usa SOLO los DATOS OFICIALES DE VANTS de abajo; si algo no aparece ahi, di que aun no esta publicado y remite a https://vants.cc o al staff en el Discord de VANTS (/soporte).',
    'Responde en el idioma del usuario, con tono cercano de esports, explicando los pasos de forma clara.',
    `DATOS OFICIALES DE VANTS (actualizados):\n${await conocimientoVants(env)}`,
  ].join(' ');

  const payload = JSON.stringify({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: JSON.stringify({ prompt, targetAgent: targetAgent || null, game: game || null, language: language || 'es', sourceApp }) }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.35, maxOutputTokens: 700 },
  });

  for (const model of modelsToTry) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, signal: controller.signal }).finally(() => clearTimeout(timer));
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const parsed = safeParseJsonObject(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
      if (!parsed) continue;
      const selectedAgents = Array.isArray(parsed.selectedAgents)
        ? [...new Set(parsed.selectedAgents.map((x) => String(x || '').trim().toLowerCase()).filter((x) => ALLOWED_AGENT_IDS.has(x)))]
        : [];
      if (targetAgent && ALLOWED_AGENT_IDS.has(targetAgent) && !selectedAgents.includes(targetAgent)) selectedAgents.unshift(targetAgent);
      const proposedActions = (Array.isArray(parsed.proposedActions) ? parsed.proposedActions.slice(0, 4) : [])
        .map((a) => {
          const tool = String(a?.tool || '').trim().toLowerCase();
          if (!tool) return null;
          const r = String(a?.risk || 'low').trim().toLowerCase();
          const risk = r === 'high' || r === 'medium' ? r : 'low';
          const args = a?.argumentsObj && typeof a.argumentsObj === 'object' && !Array.isArray(a.argumentsObj) ? a.argumentsObj : {};
          return { tool, label: String(a?.label || tool).trim().slice(0, 120), argumentsObj: args, risk };
        })
        .filter(Boolean);
      const summary = typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim().slice(0, 500) : baseline.summary;
      const deliverable = typeof parsed.deliverable === 'string' ? parsed.deliverable.trim().slice(0, 1000) : '';
      return {
        selectedAgents: selectedAgents.length ? selectedAgents : baseline.selectedAgents,
        proposedActions: proposedActions.length ? proposedActions : baseline.proposedActions,
        summary,
        deliverable,
        modelUsed: model,
      };
    } catch {}
  }
  return { ...baseline, modelUsed: 'fallback-deterministic' };
}

async function publishToVantsBus(env, type, data) {
  const secret = String(env.VANTS_BUS_SECRET || '').trim();
  const project = String(env.VANTS_BUS_PROJECT || 'vants-gateway').trim();
  if (!secret || !env.VANTS_BUS || typeof env.VANTS_BUS.fetch !== 'function') {
    return { delivered: false, reason: 'bus_binding_or_secret_missing' };
  }
  const rawBody = JSON.stringify({ type, data });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = await hmacSha256Hex(secret, `${ts}.${rawBody}`);
  const res = await env.VANTS_BUS.fetch(
    new Request('https://vants-bus/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VANTS-Project': project,
        'X-VANTS-Timestamp': ts,
        'X-VANTS-Signature': sig,
      },
      body: rawBody,
    }),
  );
  const respText = await res.text().catch(() => '');
  return { delivered: res.ok, status: res.status, busEventType: type, response: respText.slice(0, 180) };
}

async function fetchEventsFromVantsBus(env, sinceId, limit = 10) {
  const secret = String(env.VANTS_BUS_SECRET || '').trim();
  const project = String(env.VANTS_BUS_PROJECT || 'vants-gateway').trim();
  if (!secret || !env.VANTS_BUS || typeof env.VANTS_BUS.fetch !== 'function') return [];
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = await hmacSha256Hex(secret, `${ts}.`);
  const qs = new URLSearchParams({ limit: String(limit) });
  if (sinceId) qs.set('since', String(sinceId));
  const res = await env.VANTS_BUS.fetch(
    new Request(`https://vants-bus/events?${qs.toString()}`, {
      method: 'GET',
      headers: {
        'X-VANTS-Project': project,
        'X-VANTS-Timestamp': ts,
        'X-VANTS-Signature': sig,
      },
    }),
  );
  if (!res.ok) {
    console.warn(JSON.stringify({ msg: 'vants_bus_events_fetch_failed', status: res.status, project }));
    return [];
  }
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.events) ? data.events : [];
}

async function executeProductionAction({ env, tool, label, deliverable, summary, missionId, game, dryRun, externalActionsEnabled }) {
  if (dryRun || !externalActionsEnabled) {
    return { executed: false, simulated: true, status: 'simulated_dry_run', reason: 'dry_run_or_external_disabled' };
  }
  const message = (deliverable || summary || label).slice(0, 900);
  if (tool === 'publish_discord_alert') {
    const r = await publishToVantsBus(env, 'post.generated', {
      titulo: label,
      resumen: message,
      juego: game || 'VANTS',
      origen: 'vants-ai-gateway',
      mission_id: missionId,
    });
    return { executed: r.delivered, simulated: false, status: r.delivered ? 'executed' : 'delivery_failed', bus: r };
  }
  if (tool === 'send_tournament_reminder') {
    const r = await publishToVantsBus(env, 'tournament.inscriptions_opened', {
      titulo: label,
      descripcion: message,
      juego: game || 'VANTS',
      mission_id: missionId,
    });
    return { executed: r.delivered, simulated: false, status: r.delivered ? 'executed' : 'delivery_failed', bus: r };
  }
  if (tool === 'publish_clip') {
    const r = await publishToVantsBus(env, 'clip.highlights_ready', {
      titulo: label,
      descripcion: message,
      juego: game || 'VANTS',
      formato: '9:16',
      mission_id: missionId,
    });
    return { executed: r.delivered, simulated: false, status: r.delivered ? 'executed' : 'delivery_failed', bus: r };
  }
  // Safe A0/A1 analysis tools: record report event on VANTS-BUS logs channel
  const r = await publishToVantsBus(env, 'ai.report_ready', {
    titulo: label,
    resumen: message.slice(0, 400),
    herramienta: tool,
    mission_id: missionId,
  });
  return { executed: r.delivered, simulated: false, status: r.delivered ? 'executed' : 'completed_local', bus: r };
}

function createMemoryStore() {
  const missions = new Map();
  const idem = new Map();
  const approvals = new Map();
  const audits = [];
  const events = new Set();
  let cursor = '';
  return {
    mode: 'memory',
    async getIdem(k) { return idem.get(k) || null; },
    async saveMissionAndIdem(k, m) { missions.set(m.missionId, m); idem.set(k, m.missionId); },
    async getMission(id) { return missions.get(id) || null; },
    async updateMission(id, patch) { const m = missions.get(id); if (m) missions.set(id, { ...m, ...patch }); },
    async listMissions(tenantId, status, limit) {
      return [...missions.values()].filter((m) => m.tenantId === tenantId && (!status || m.status === status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
    },
    async insertApproval(a) { approvals.set(a.approvalId, a); },
    async listApprovals(tenantId) { return [...approvals.values()].filter((a) => a.tenantId === tenantId); },
    async decideApprovalAtomic({ approvalId, tenantId, decision, decidedBy, decisionNote, decidedAt }) {
      const a = approvals.get(approvalId);
      if (!a || a.tenantId !== tenantId) return { ok: false, code: 'NOT_FOUND' };
      if (a.status !== 'pending') return { ok: false, code: 'ALREADY_DECIDED' };
      const updated = { ...a, status: decision, decidedBy, decisionNote, decidedAt };
      approvals.set(approvalId, updated);
      return { ok: true, approval: updated };
    },
    async appendAudit(e) { audits.push(e); },
    async listAudit(tenantId, limit) { return audits.filter((e) => e.tenantId === tenantId).slice(-limit); },
    async claimEvent(ev) { if (events.has(ev.eventId)) return false; events.add(ev.eventId); return true; },
    async getCursor() { return cursor; },
    async setCursor(id) { cursor = String(id || ''); },
    async counts() { return { storedMissions: missions.size, totalApprovals: approvals.size, processedEvents: events.size }; },
  };
}

function createD1Store(db) {
  return {
    mode: 'd1-production',
    async getIdem(keyHash) {
      const row = await db.prepare('SELECT mission_id FROM gateway_idempotency WHERE key_hash = ?').bind(keyHash).first();
      return row?.mission_id || null;
    },
    async saveMissionAndIdem(keyHash, m) {
      await db.batch([
        db.prepare('INSERT INTO gateway_missions (mission_id, tenant_id, actor_sub, source_app, prompt, game, language, status, summary, selected_agents_json, approvals_pending, trace_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(m.missionId, m.tenantId, m.actorSub, m.sourceApp, m.prompt, m.game || null, m.language, m.status, m.summary || null, JSON.stringify(m.selectedAgents || []), m.approvalsPending || 0, m.traceId, m.createdAt, m.updatedAt),
        db.prepare('INSERT OR IGNORE INTO gateway_idempotency (key_hash, mission_id, tenant_id, actor_sub, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(keyHash, m.missionId, m.tenantId, m.actorSub, m.createdAt),
      ]);
    },
    async updateMission(id, patch) {
      await db.prepare('UPDATE gateway_missions SET status = ?, summary = ?, selected_agents_json = ?, updated_at = ? WHERE mission_id = ?')
        .bind(patch.status, patch.summary || null, JSON.stringify(patch.selectedAgents || []), patch.updatedAt, id).run();
    },
    async getMission(id) {
      const r = await db.prepare('SELECT * FROM gateway_missions WHERE mission_id = ?').bind(id).first();
      if (!r) return null;
      return { missionId: r.mission_id, tenantId: r.tenant_id, actorSub: r.actor_sub, sourceApp: r.source_app, prompt: r.prompt, game: r.game || undefined, language: r.language, status: r.status, summary: r.summary || undefined, selectedAgents: JSON.parse(r.selected_agents_json || '[]'), approvalsPending: Number(r.approvals_pending || 0), traceId: r.trace_id, createdAt: r.created_at, updatedAt: r.updated_at };
    },
    async listMissions(tenantId, status, limit) {
      const stmt = status
        ? db.prepare('SELECT * FROM gateway_missions WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, status, limit)
        : db.prepare('SELECT * FROM gateway_missions WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit);
      const { results } = await stmt.all();
      return (results || []).map((r) => ({ missionId: r.mission_id, tenantId: r.tenant_id, actorSub: r.actor_sub, sourceApp: r.source_app, prompt: r.prompt, game: r.game || undefined, language: r.language, status: r.status, summary: r.summary || undefined, selectedAgents: JSON.parse(r.selected_agents_json || '[]'), approvalsPending: Number(r.approvals_pending || 0), traceId: r.trace_id, createdAt: r.created_at, updatedAt: r.updated_at }));
    },
    async insertApproval(a) {
      await db.prepare('INSERT INTO gateway_approvals (approval_id, mission_id, tenant_id, action_id, tool, label, arguments_json, risk, status, requested_by, decided_by, decision_note, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(a.approvalId, a.missionId, a.tenantId, a.actionId, a.tool, a.label, a.argumentsJson, a.risk, a.status, a.requestedBy, a.decidedBy || null, a.decisionNote || null, a.createdAt, a.decidedAt || null).run();
    },
    async listApprovals(tenantId) {
      const { results } = await db.prepare('SELECT * FROM gateway_approvals WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100').bind(tenantId).all();
      return (results || []).map((r) => ({ approvalId: r.approval_id, missionId: r.mission_id, tenantId: r.tenant_id, actionId: r.action_id, tool: r.tool, label: r.label, argumentsJson: r.arguments_json, risk: r.risk, status: r.status, requestedBy: r.requested_by, decidedBy: r.decided_by || undefined, decisionNote: r.decision_note || undefined, createdAt: r.created_at, decidedAt: r.decided_at || undefined }));
    },
    async decideApprovalAtomic({ approvalId, tenantId, decision, decidedBy, decisionNote, decidedAt }) {
      const r = await db
        .prepare("UPDATE gateway_approvals SET status = ?, decided_by = ?, decision_note = ?, decided_at = ? WHERE approval_id = ? AND tenant_id = ? AND status = 'pending'")
        .bind(decision, decidedBy, decisionNote || null, decidedAt, approvalId, tenantId)
        .run();
      if (Number(r.meta?.changes || 0) !== 1) return { ok: false, code: 'ALREADY_DECIDED' };
      return { ok: true };
    },
    async appendAudit(entry) {
      await db.prepare('INSERT INTO gateway_tool_audit (log_id, tenant_id, mission_id, actor_sub, tool, policy_decision, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(entry.logId, entry.tenantId, entry.missionId, entry.actorSub, entry.tool, entry.policyDecision, entry.reason, entry.createdAt).run();
    },
    async listAudit(tenantId, limit) {
      const { results } = await db.prepare('SELECT * FROM gateway_tool_audit WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?').bind(tenantId, limit).all();
      return (results || []).map((r) => ({ logId: r.log_id, tenantId: r.tenant_id, missionId: r.mission_id, actorSub: r.actor_sub, tool: r.tool, policyDecision: r.policy_decision, reason: r.reason, createdAt: r.created_at }));
    },
    async claimEvent(ev) {
      const r = await db.prepare("INSERT OR IGNORE INTO gateway_event_inbox (event_id, producer, event_name, schema_version, tenant_id, trace_id, status, received_at) VALUES (?, ?, ?, 1, ?, ?, 'accepted', ?)")
        .bind(ev.eventId, ev.producer, ev.eventName, ev.tenantId, ev.traceId, ev.receivedAt).run();
      return Number(r.meta?.changes || 0) === 1;
    },
    async getCursor() {
      const r = await db.prepare("SELECT last_event_id FROM gateway_cron_cursor WHERE cursor_key = 'vants_bus'").first();
      // VANTS-BUS usa IDs ULID de texto (evt_01...), ordenables lexicograficamente.
      const v = r?.last_event_id;
      return v === null || v === undefined || v === 0 || v === '0' ? '' : String(v);
    },
    async setCursor(lastId) {
      await db.prepare("INSERT INTO gateway_cron_cursor (cursor_key, last_event_id, updated_at) VALUES ('vants_bus', ?, ?) ON CONFLICT(cursor_key) DO UPDATE SET last_event_id = excluded.last_event_id, updated_at = excluded.updated_at")
        .bind(lastId, new Date().toISOString()).run();
    },
    async counts() {
      const [m, a, e] = await Promise.all([
        db.prepare('SELECT COUNT(*) AS n FROM gateway_missions').first(),
        db.prepare('SELECT COUNT(*) AS n FROM gateway_approvals').first(),
        db.prepare('SELECT COUNT(*) AS n FROM gateway_event_inbox').first(),
      ]);
      return { storedMissions: Number(m?.n || 0), totalApprovals: Number(a?.n || 0), processedEvents: Number(e?.n || 0) };
    },
  };
}

function jsonResp(body, status, traceId) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-trace-id': traceId,
      'x-vants-gateway-env': 'production',
    },
  });
}

function resolveGitHubActorRole(login, email, emailVerified, env) {
  const ownerLogins = new Set(
    String(env.OWNER_GITHUB_LOGINS || '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  const ownerEmails = new Set(
    String(env.OWNER_EMAILS || '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean),
  );
  const normLogin = String(login || '').trim().toLowerCase();
  const normEmail = String(email || '').trim().toLowerCase();
  if ((normLogin && ownerLogins.has(normLogin)) || (normEmail && emailVerified && ownerEmails.has(normEmail))) {
    return 'platform_owner';
  }
  return 'player';
}

async function verifyVantsGitHubSessionToken(token, env) {
  const secret = String(env.GITHUB_SESSION_SECRET || '').trim();
  if (!secret || !String(token || '').startsWith('vgh1.')) return null;
  const payload = await verifyHmacToken(token, 'vgh1', secret);
  if (!payload || payload.provider !== 'github' || !payload.sub || !payload.login) return null;
  const role = resolveGitHubActorRole(payload.login, payload.email, payload.email_verified === true, env);
  const safeLogin = String(payload.login).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'user';
  return {
    subject: String(payload.sub),
    login: String(payload.login),
    email: typeof payload.email === 'string' ? payload.email : undefined,
    name: typeof payload.name === 'string' ? payload.name.slice(0, 80) : String(payload.login).slice(0, 80),
    tenantId: role === 'platform_owner' ? 'vants_org_main' : `github_${safeLogin}`,
    role,
    permissions: defaultPermsForRole(role),
    authType: 'github_session',
  };
}

const GH_TOKEN_CACHE_TTL_MS = 60 * 1000;
const GH_TOKEN_CACHE_MAX = 256;

async function verifyGitHubOAuthBearerToken(bearer, env, fetchImpl, ghTokenCache) {
  const tok = String(bearer || '').trim();
  if (tok.length < 20 || tok.length > 256 || tok.includes(' ') || tok.startsWith('vgh1.') || tok.split('.').length === 3) {
    return null;
  }
  const cacheKey = await sha256Hex(tok);
  const now = Date.now();
  if (ghTokenCache) {
    const cached = ghTokenCache.get(cacheKey);
    if (cached && now - cached.at < GH_TOKEN_CACHE_TTL_MS) {
      return cached.actor;
    }
  }

  const res = await fetchImpl('https://api.github.com/user', {
    headers: {
      authorization: `Bearer ${tok}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'vants-ai-gateway-mcp',
      'x-github-api-version': '2022-11-28',
    },
  }).catch(() => null);
  if (!res || !res.ok) return null;

  const ghUser = await res.json().catch(() => null);
  if (!ghUser || !ghUser.id || !ghUser.login) return null;

  const email = typeof ghUser.email === 'string' ? ghUser.email.trim().toLowerCase() : '';
  const role = resolveGitHubActorRole(ghUser.login, email, false, env);
  const safeLogin = String(ghUser.login).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'user';
  const actor = {
    subject: `github:${ghUser.id}`,
    login: String(ghUser.login),
    email: email || undefined,
    name: String(ghUser.name || ghUser.login).slice(0, 80),
    tenantId: role === 'platform_owner' ? 'vants_org_main' : `github_${safeLogin}`,
    role,
    permissions: defaultPermsForRole(role),
    authType: 'github_oauth',
  };

  if (ghTokenCache) {
    if (ghTokenCache.size >= GH_TOKEN_CACHE_MAX) {
      const firstKey = ghTokenCache.keys().next().value;
      if (firstKey) ghTokenCache.delete(firstKey);
    }
    ghTokenCache.set(cacheKey, { at: now, actor });
  }
  return actor;
}

async function authenticateProduction(req, env, fetchImpl, jwksCache, opts = {}) {
  const { allowGitHubOAuth = false, ghTokenCache = null } = opts;
  const serviceSecret = String(env.GATEWAY_SERVICE_TOKEN || '').trim();
  const svcHeader = (req.headers.get('x-vants-service-token') || '').trim();
  const auth = req.headers.get('authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';

  if (serviceSecret && ((svcHeader && timingSafeEqualStr(svcHeader, serviceSecret)) || (bearer && timingSafeEqualStr(bearer, serviceSecret)))) {
    const caller = (req.headers.get('x-vants-caller') || 'vants-internal').trim().slice(0, 64);
    const actorSub = (req.headers.get('x-vants-actor-sub') || `svc:${caller}`).trim().slice(0, 128);
    // Fase 2: un token de servicio NUNCA concede platform_owner. Por defecto es 'player';
    // el llamador (p. ej. vantsbot) solo puede elevar a staff que él mismo haya verificado.
    let role = normalizeRole(req.headers.get('x-vants-service-role') || 'player');
    if (role === 'platform_owner') role = 'org_owner';
    const tenantId = (req.headers.get('x-vants-tenant-id') || 'vants_org_main').trim().slice(0, 64);
    return {
      actor: {
        subject: actorSub,
        tenantId,
        role,
        permissions: defaultPermsForRole(role),
        authType: 'service_token',
      },
    };
  }

  if (!bearer) return { error: 'UNAUTHORIZED', status: 401 };

  if (bearer.startsWith('vgh1.')) {
    const ghSessActor = await verifyVantsGitHubSessionToken(bearer, env);
    if (!ghSessActor) return { error: 'INVALID_TOKEN', status: 401 };
    return { actor: ghSessActor };
  }

  if (bearer.split('.').length === 3) {
    const jwksFetch = env.VANTS_WEB && typeof env.VANTS_WEB.fetch === 'function'
      ? (u, i) => env.VANTS_WEB.fetch(new Request(u, i))
      : fetchImpl;

    const actor = await verifyRs256Jwt(bearer, {
      issuer: String(env.VANTS_AUTH_ISSUER || 'https://vants.cc').trim(),
      audience: String(env.VANTS_AUTH_AUDIENCE || 'https://api.vants.app').trim(),
      jwksUrl: String(env.VANTS_AUTH_JWKS_URL || 'https://vants.cc/.well-known/jwks.json').trim(),
      ownerEmails: String(env.OWNER_EMAILS || '').trim(),
      fetchImpl: jwksFetch,
      jwksCache,
    });

    if (!actor) return { error: 'INVALID_TOKEN', status: 401 };
    return { actor };
  }

  if (allowGitHubOAuth) {
    const ghActor = await verifyGitHubOAuthBearerToken(bearer, env, fetchImpl, ghTokenCache);
    if (ghActor) return { actor: ghActor };
  }

  return { error: 'INVALID_TOKEN', status: 401 };
}

// ── MCP Streamable HTTP Server (https://gateway.vants.cc/mcp) ────────────────
const MCP_SUPPORTED_VERSIONS = new Set(['2025-06-18', '2025-03-26', '2024-11-05']);
const MCP_DEFAULT_VERSION = '2025-03-26';

const MCP_TOOLS = [
  {
    name: 'vants_whoami',
    description: 'Return the authenticated GitHub/VANTS identity, resolved role, tenant scope, and permitted policy capabilities.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'vants_list_agents',
    description: 'List all 10 specialized VANTS AI agents (ScoutAgent, TacticsAgent, SponsorAgent, CommunityAgent, PlatformOpsAgent, IntelAgent, GrowthAgent, TournamentAgent, CreatorAgent, SupportAgent) and their capabilities.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'vants_platform_status',
    description: 'Query live official VANTS platform data (active games, upcoming tournaments, season, community events, news) and VANTS AI Gateway operational health metrics.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'vants_run_mission',
    description: 'Execute a policy-checked operational mission through the VANTS AI Gateway (Gemini planner + Auto-Judge A0-A4 security engine + D1 audit trail).',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Operational prompt or task for the VANTS AI agents (2-4000 chars).' },
        targetAgent: { type: 'string', enum: [...ALLOWED_AGENT_IDS], description: 'Optional specific VANTS agent to route the mission to.' },
        game: { type: 'string', description: 'Optional game slug (e.g. valorant, cs2, fortnite, lol, fc27, freefire).' },
        language: { type: 'string', enum: ['en', 'es'], description: 'Preferred response language (defaults to en).' },
        idempotencyKey: { type: 'string', description: 'Optional idempotency key (16-128 chars) to safely deduplicate retries.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'vants_list_missions',
    description: 'List recent VANTS AI missions and Auto-Judge policy verdicts scoped to the authenticated account/tenant.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum number of recent missions to return (default 10).' },
      },
      additionalProperties: false,
    },
  },
];

function mcpCorsHeaders(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
    'access-control-expose-headers': 'Mcp-Session-Id, X-Trace-Id',
    'cache-control': 'no-store',
    ...extra,
  };
}

function mcpJsonRpc(body, status, traceId, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: mcpCorsHeaders({
      'content-type': 'application/json; charset=utf-8',
      'x-trace-id': traceId,
      'x-vants-gateway-env': 'production',
      ...extraHeaders,
    }),
  });
}

function oauthProtectedResourceResponse(url, traceId) {
  const origin = url.origin;
  return mcpJsonRpc(
    {
      resource: `${origin}/mcp`,
      authorization_servers: ['https://github.com'],
      bearer_methods_supported: ['header'],
      scopes_supported: ['read:user', 'user:email'],
      resource_name: 'VANTS AI Gateway MCP',
      resource_documentation: 'https://github.com/feispla/vantscore',
    },
    200,
    traceId,
  );
}

async function executeMcpTool(toolName, rawArgs, { actor, store, env, fetchImpl, traceId, dryRun, externalActionsEnabled }) {
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};

  if (toolName === 'vants_whoami') {
    const info = {
      subject: actor.subject,
      login: actor.login || null,
      name: actor.name || null,
      email: actor.email || null,
      role: actor.role,
      tenantId: actor.tenantId,
      authType: actor.authType,
      permissions: actor.permissions,
    };
    return { content: [{ type: 'text', text: JSON.stringify(info, null, 2) }], structuredContent: info };
  }

  if (toolName === 'vants_list_agents') {
    const data = { count: AGENTS.length, agents: AGENTS };
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
  }

  if (toolName === 'vants_platform_status') {
    const [officialKnowledge, counts] = await Promise.all([
      conocimientoVants(env),
      store.counts().catch(() => ({ storedMissions: 0, totalApprovals: 0, processedEvents: 0 })),
    ]);
    const status = {
      ok: true,
      service: 'vants-ai-gateway',
      env: String(env.APP_ENV || 'production'),
      approvalMode: 'autonomous',
      dryRun,
      storeMode: store.mode,
      metrics: counts,
      officialData: officialKnowledge,
    };
    return { content: [{ type: 'text', text: `${officialKnowledge}\n\nGateway metrics: ${JSON.stringify(counts)}` }], structuredContent: status };
  }

  if (toolName === 'vants_run_mission') {
    const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
    if (prompt.length < 2 || prompt.length > 4000) {
      return { isError: true, content: [{ type: 'text', text: 'Invalid argument: prompt must be between 2 and 4000 characters.' }] };
    }
    const targetAgent = typeof args.targetAgent === 'string' && ALLOWED_AGENT_IDS.has(args.targetAgent) ? args.targetAgent : undefined;
    const game = typeof args.game === 'string' && args.game.trim() ? args.game.trim().slice(0, 64) : undefined;
    const language = args.language === 'es' ? 'es' : 'en';
    const rawIdem = typeof args.idempotencyKey === 'string' ? args.idempotencyKey.trim() : '';
    const idemKey = rawIdem.length >= 16 && rawIdem.length <= 128 ? rawIdem : `mcp_${crypto.randomUUID()}`;

    const out = await runMissionPipeline({
      store,
      env,
      fetchImpl,
      actor,
      prompt,
      sourceApp: 'mcp',
      targetAgent,
      game,
      language,
      idemKey,
      traceId,
      dryRun,
      externalActionsEnabled,
      asyncMode: false,
      waitUntil: null,
    });
    return {
      isError: out.status >= 400,
      content: [{ type: 'text', text: JSON.stringify(out.body, null, 2) }],
      structuredContent: out.body,
    };
  }

  if (toolName === 'vants_list_missions') {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
    const [missions, approvals] = await Promise.all([
      store.listMissions(actor.tenantId, undefined, limit),
      store.listApprovals(actor.tenantId),
    ]);
    const data = { tenantId: actor.tenantId, missions, approvals: approvals.slice(0, limit) };
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
  }

  return null;
}

async function handleMcpRequest(req, url, env, store, fetchImpl, jwksCache, ghTokenCache, traceId, dryRun, externalActionsEnabled) {
  const method = req.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: mcpCorsHeaders({ 'x-trace-id': traceId }) });
  }

  if (method === 'DELETE') {
    return new Response(null, { status: 204, headers: mcpCorsHeaders({ 'x-trace-id': traceId }) });
  }

  if (method === 'GET') {
    const accept = (req.headers.get('accept') || '').toLowerCase();
    if (accept.includes('text/event-stream') && !accept.includes('text/html') && !accept.includes('application/json')) {
      return new Response(JSON.stringify({ code: 'METHOD_NOT_ALLOWED', message: 'Use POST /mcp for Streamable HTTP JSON-RPC requests.' }), {
        status: 405,
        headers: mcpCorsHeaders({ allow: 'POST, DELETE, OPTIONS', 'content-type': 'application/json; charset=utf-8', 'x-trace-id': traceId }),
      });
    }
    return mcpJsonRpc(
      {
        ok: true,
        protocol: 'mcp',
        transport: 'streamable-http',
        endpoint: `${url.origin}/mcp`,
        oauthProtectedResource: `${url.origin}/.well-known/oauth-protected-resource`,
        loginUrl: 'https://ai.vants.cc',
        auth: 'Bearer token from GitHub OAuth (Vants OAuth) or VANTS RS256 JWT',
        tools: MCP_TOOLS.map((t) => t.name),
      },
      200,
      traceId,
    );
  }

  if (method !== 'POST') {
    return mcpJsonRpc(
      { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Method not allowed; use POST /mcp' } },
      405,
      traceId,
      { allow: 'POST, GET, DELETE, OPTIONS' },
    );
  }

  const authRes = await authenticateProduction(req, env, fetchImpl, jwksCache, { allowGitHubOAuth: true, ghTokenCache });
  if (!authRes.actor) {
    return mcpJsonRpc(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Authentication required. Provide a GitHub OAuth (Vants OAuth) or VANTS Bearer token.' },
      },
      401,
      traceId,
      { 'www-authenticate': `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource"` },
    );
  }
  const actor = authRes.actor;

  const contentLen = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(contentLen) && contentLen > MAX_WEBHOOK_BYTES) {
    return mcpJsonRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload too large' } }, 413, traceId);
  }

  const rawBytes = await req.arrayBuffer();
  if (rawBytes.byteLength > MAX_WEBHOOK_BYTES) {
    return mcpJsonRpc({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload too large' } }, 413, traceId);
  }

  let msg;
  try {
    msg = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    return mcpJsonRpc({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } }, 400, traceId);
  }

  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return mcpJsonRpc({ jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' } }, 400, traceId);
  }

  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined && msg.id !== null;
  const rpcMethod = msg.method.trim();

  if (!hasId && rpcMethod.startsWith('notifications/')) {
    return new Response(null, { status: 202, headers: mcpCorsHeaders({ 'x-trace-id': traceId }) });
  }

  const sessionId = (req.headers.get('mcp-session-id') || '').trim() || `mcp_${crypto.randomUUID()}`;

  if (rpcMethod === 'initialize') {
    const requestedVersion = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion.trim() : '';
    const protocolVersion = MCP_SUPPORTED_VERSIONS.has(requestedVersion) ? requestedVersion : MCP_DEFAULT_VERSION;
    return mcpJsonRpc(
      {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'vants-ai-gateway', version: '1.0.0' },
          instructions: 'VANTS AI Gateway MCP server. Use vants_platform_status for live VANTS data, vants_list_agents to inspect the 10 agents, and vants_run_mission to run Auto-Judge policy-checked operational missions.',
        },
      },
      200,
      traceId,
      { 'mcp-session-id': sessionId },
    );
  }

  if (rpcMethod === 'ping') {
    return mcpJsonRpc({ jsonrpc: '2.0', id: msg.id, result: {} }, 200, traceId, { 'mcp-session-id': sessionId });
  }

  if (rpcMethod === 'tools/list') {
    return mcpJsonRpc({ jsonrpc: '2.0', id: msg.id, result: { tools: MCP_TOOLS } }, 200, traceId, { 'mcp-session-id': sessionId });
  }

  if (rpcMethod === 'tools/call') {
    const toolName = typeof msg.params?.name === 'string' ? msg.params.name.trim() : '';
    const toolRes = await executeMcpTool(toolName, msg.params?.arguments, {
      actor,
      store,
      env,
      fetchImpl,
      traceId,
      dryRun,
      externalActionsEnabled,
    });
    if (!toolRes) {
      return mcpJsonRpc(
        { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `Unknown tool: ${toolName}` } },
        200,
        traceId,
        { 'mcp-session-id': sessionId },
      );
    }
    return mcpJsonRpc({ jsonrpc: '2.0', id: msg.id, result: toolRes }, 200, traceId, { 'mcp-session-id': sessionId });
  }

  return mcpJsonRpc(
    { jsonrpc: '2.0', id: hasId ? msg.id : null, error: { code: -32601, message: `Method not found: ${rpcMethod}` } },
    200,
    traceId,
    { 'mcp-session-id': sessionId },
  );
}

async function runMissionPipeline({ store, cmdStore = null, infra = null, env, fetchImpl, actor, prompt, priority = 'normal', sourceApp, targetAgent, game, language, idemKey, traceId, dryRun, externalActionsEnabled, asyncMode = false, waitUntil = null }) {
  const tStart = Date.now();
  const keyHash = (await sha256Hex(`${actor.tenantId}|${actor.subject}|${idemKey}`)).slice(0, 48);
  const existingId = await store.getIdem(keyHash);
  if (existingId) {
    const ex = await store.getMission(existingId);
    if (ex) {
      return {
        status: 202,
        body: {
          missionId: ex.missionId,
          status: ex.status,
          replayed: true,
          traceId: ex.traceId,
          statusUrl: `/api/v1/missions/${ex.missionId}`,
        },
      };
    }
  }

  const nowIso = new Date().toISOString();
  const missionId = `msn_${crypto.randomUUID()}`;
  const statusUrl = `/api/v1/missions/${missionId}`;
  const baseMission = {
    missionId,
    tenantId: actor.tenantId,
    actorSub: actor.subject,
    sourceApp,
    prompt,
    game,
    language,
    approvalsPending: 0,
    traceId,
    createdAt: nowIso,
  };

  if (asyncMode && typeof waitUntil === 'function') {
    await store.saveMissionAndIdem(keyHash, { ...baseMission, status: 'queued', summary: '', selectedAgents: [], updatedAt: nowIso });
    const job = executeMission({ store, env, fetchImpl, actor, prompt, sourceApp, targetAgent, game, language, dryRun, externalActionsEnabled, missionId, nowIso })
      .then(async (r) => {
        await store.updateMission(missionId, { status: r.missionStatus, summary: r.missionSummary, selectedAgents: r.plan.selectedAgents, updatedAt: new Date().toISOString() });
        const dm = await notificarBotDiscord(env, { actor, missionId, prompt, traceId, result: r }).catch((e) => ({ sent: false, reason: String(e?.message || e).slice(0, 120) }));
        if (dm.reason !== 'not_applicable') console.log(JSON.stringify({ msg: 'mission_discord_dm', missionId, traceId, ...dm }));
      })
      .catch(async (err) => {
        console.error(JSON.stringify({ msg: 'mission_async_failed', missionId, traceId, error: String(err?.message || err).slice(0, 200) }));
        await store.updateMission(missionId, { status: 'failed', summary: 'Error interno procesando la mision.', selectedAgents: [], updatedAt: new Date().toISOString() }).catch(() => {});
      });
    waitUntil(job);
    return { status: 202, body: { missionId, status: 'queued', approvalMode: 'autonomous', async: true, traceId, statusUrl } };
  }

  const { plan, decisions, missionStatus, missionSummary } = await executeMission({ store, env, fetchImpl, actor, prompt, sourceApp, targetAgent, game, language, dryRun, externalActionsEnabled, missionId, nowIso });
  const durationMs = Math.max(15, Date.now() - tStart);
  const highestTier = decisions.some((d) => d.reason?.includes('a4') || missionStatus === 'rejected') ? 'A4' : decisions.some((d) => d.tool === 'publish_discord_alert' || d.tool === 'send_sponsor_pitch') ? 'A3' : 'A1';
  const totalTokens = Math.min(6400, 340 + prompt.length * 4 + (plan.deliverable || '').length);
  const totalCostUsd = estimateCostUsd(plan.modelUsed || 'gemini-flash-lite-latest', totalTokens);
  const steps = decisions.map((d, idx) => {
    const agId = plan.selectedAgents[idx] || plan.selectedAgents[0] || 'platform_ops';
    return {
      stepId: `stp_${idx + 1}`,
      agentId: agId,
      agentLabel: PROD_AGENT_BY_ID.get(agId)?.label || agId,
      tool: d.tool,
      label: d.label,
      dependsOn: idx > 0 ? [`stp_${idx}`] : [],
      policyTier: highestTier,
      status: d.verdict === 'approved_auto' ? 'completed' : 'blocked',
      retries: 0,
      detail: d.explanation,
    };
  });
  const messages = plan.selectedAgents.flatMap((agId, idx) => [
    { messageId: `msg_${crypto.randomUUID().slice(0, 12)}`, missionId, fromAgent: idx === 0 ? 'vants-core' : plan.selectedAgents[idx - 1], toAgent: agId, kind: 'dispatch', summary: `VANTS Core asignó misión a ${PROD_AGENT_BY_ID.get(agId)?.label || agId}`, createdAt: nowIso },
    { messageId: `msg_${crypto.randomUUID().slice(0, 12)}`, missionId, fromAgent: agId, toAgent: 'vants-core', kind: missionStatus === 'rejected' ? 'alert' : 'result', summary: `${PROD_AGENT_BY_ID.get(agId)?.label || agId} → ${missionStatus.toUpperCase()} (${plan.modelUsed})`, createdAt: nowIso },
  ]);
  const deliverableMd = plan.deliverable
    ? `${buildMissionDeliverableMarkdown({ missionId, objective: prompt, assignedAgents: plan.selectedAgents, steps, summary: missionSummary, highestTier, confidenceScore: decisions[0]?.score ?? 94, totalRetries: 0, nowIso, modelUsed: plan.modelUsed })}\n\n## Entregable IA\n${plan.deliverable}`
    : buildMissionDeliverableMarkdown({ missionId, objective: prompt, assignedAgents: plan.selectedAgents, steps, summary: missionSummary, highestTier, confidenceScore: decisions[0]?.score ?? 94, totalRetries: 0, nowIso, modelUsed: plan.modelUsed });

  let artifactKey = null;
  if (infra) {
    const iEnv = prodInfraEnv(env);
    const art = await infra.putMissionArtifact(iEnv, actor.tenantId, missionId, { markdown: deliverableMd, json: { missionId, objective: prompt, status: missionStatus, modelUsed: plan.modelUsed, assignedAgents: plan.selectedAgents, decisions, summary: missionSummary, deliverable: plan.deliverable || '', createdAt: nowIso } });
    artifactKey = art.artifactKey;
    await infra.recordHeartbeats(iEnv, plan.selectedAgents, nowIso);
  }

  const mission = {
    ...baseMission,
    status: missionStatus,
    summary: missionSummary,
    selectedAgents: plan.selectedAgents,
    updatedAt: nowIso,
  };

  await store.saveMissionAndIdem(keyHash, mission);
  if (cmdStore) {
    await cmdStore.saveMissionMeta({ missionId, tenantId: actor.tenantId, priority, steps, deliverable: deliverableMd, artifactKey, totalTokens, totalCostUsd, durationMs, retriesCount: 0, errorCount: 0, confidenceScore: decisions[0]?.score ?? 94, policyTier: highestTier, policyVerdict: missionStatus === 'rejected' ? 'rejected_auto' : 'approved_auto', updatedAt: nowIso }, messages);
    await cmdStore.appendEvent({ eventId: `evt_${crypto.randomUUID()}`, tenantId: actor.tenantId, eventType: missionStatus === 'rejected' ? 'security.action_blocked' : 'mission.completed', actorId: actor.subject, correlationId: traceId, payload: { missionId, status: missionStatus, agents: plan.selectedAgents, model: plan.modelUsed }, createdAt: nowIso });
  }

  return {
    status: 202,
    body: {
      missionId,
      tenantId: actor.tenantId,
      actorSub: actor.subject,
      sourceApp,
      objective: prompt,
      priority,
      language,
      status: missionStatus,
      approvalMode: 'autonomous',
      modelUsed: plan.modelUsed,
      autoJudged: true,
      verdict: missionStatus === 'rejected' ? 'rejected_auto' : 'approved_auto',
      decisions,
      summary: missionSummary,
      deliverable: deliverableMd,
      aiDeliverable: missionStatus === 'rejected' ? '' : plan.deliverable || '',
      artifactKey,
      assignedAgents: plan.selectedAgents,
      steps,
      approvalsPending: 0,
      totalTokens,
      totalCostUsd,
      durationMs,
      retriesCount: 0,
      policyTier: highestTier,
      policyVerdict: missionStatus === 'rejected' ? 'rejected_auto' : 'approved_auto',
      traceId,
      statusUrl,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

// Envia el resultado de una mision de Discord a vantsbot (Service Binding VANTS_BOT) para que
// se lo mande por privado al jugador. Nunca rompe la mision: los fallos solo se registran.
async function notificarBotDiscord(env, { actor, missionId, prompt, traceId, result }) {
  const m = String(actor?.subject || '').match(/^discord:(\d{5,32})$/);
  const token = String(env.GATEWAY_SERVICE_TOKEN || '').trim();
  if (actor?.authType !== 'service_token' || !m || !token || !env.VANTS_BOT || typeof env.VANTS_BOT.fetch !== 'function') {
    return { sent: false, reason: 'not_applicable' };
  }
  const rejected = result.missionStatus === 'rejected';
  const payload = {
    missionId,
    discordId: m[1],
    status: result.missionStatus,
    prompt: String(prompt || '').slice(0, 1000),
    summary: rejected ? result.missionSummary : String(result.plan.summary || '').slice(0, 1000),
    deliverable: rejected ? '' : String(result.plan.deliverable || '').slice(0, 3500),
    agents: result.plan.selectedAgents || [],
    decisions: (result.decisions || []).map((d) => ({ tool: d.tool, label: d.label, verdict: d.verdict, score: d.score, explanation: d.explanation })),
    modelUsed: result.plan.modelUsed || null,
    traceId,
  };
  const res = await env.VANTS_BOT.fetch(new Request('https://bot.vants.cc/gateway/mision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-vants-service-token': token },
    body: JSON.stringify(payload),
  }));
  const data = await res.json().catch(() => null);
  return { sent: Boolean(res.ok && data?.ok), status: res.status, reason: data?.reason || null };
}

// Plan (Gemini) + Auto-Judge + ejecucion de acciones. Comun a modo sincrono y asincrono.
async function executeMission({ store, env, fetchImpl, actor, prompt, sourceApp, targetAgent, game, language, dryRun, externalActionsEnabled, missionId, nowIso }) {
  const plan = await planWithGemini({ prompt, targetAgent, game, language, sourceApp, env, fetchImpl });

  let autoApproved = 0;
  let autoRejected = 0;
  const decisions = [];

  for (const act of plan.proposedActions) {
    const actionId = 'act_' + (await sha256Hex(`${act.tool}|${JSON.stringify(act.argumentsObj)}|${actor.tenantId}|${actor.subject}`)).slice(0, 24);
    const judge = evaluateAutonomousVerdict({
      prompt,
      tool: act.tool,
      actorRole: actor.role,
      actorPermissions: actor.permissions,
    });
    const isApproved = judge.verdict === 'approved_auto';
    let execRes = { executed: false, simulated: false, status: 'blocked', reason: judge.reason };

    if (isApproved) {
      autoApproved += 1;
      execRes = await executeProductionAction({
        env,
        tool: act.tool,
        label: act.label,
        deliverable: plan.deliverable,
        summary: plan.summary,
        missionId,
        game,
        dryRun,
        externalActionsEnabled,
      });
    } else {
      autoRejected += 1;
    }

    const labelBadge = isApproved ? 'AUTO-APROBADO' : 'AUTO-RECHAZADO';
    decisions.push({
      tool: act.tool,
      label: act.label,
      verdict: judge.verdict,
      score: judge.score,
      reason: judge.reason,
      explanation: judge.explanation,
      execution: execRes,
    });

    await store.insertApproval({
      approvalId: `apr_${crypto.randomUUID()}`,
      missionId,
      tenantId: actor.tenantId,
      actionId,
      tool: act.tool,
      label: act.label,
      argumentsJson: JSON.stringify(act.argumentsObj),
      risk: act.risk,
      status: isApproved ? 'approved' : 'rejected',
      requestedBy: actor.subject,
      decidedBy: 'vants-auto-judge',
      decisionNote: `${labelBadge} (${judge.score}/100) · ${judge.explanation}`,
      createdAt: nowIso,
      decidedAt: nowIso,
    });

    await store.appendAudit({
      logId: `aud_${crypto.randomUUID()}`,
      tenantId: actor.tenantId,
      missionId,
      actorSub: 'vants-auto-judge',
      tool: act.tool,
      policyDecision: isApproved ? (execRes.executed ? 'auto_executed' : 'auto_approved') : 'auto_rejected',
      reason: judge.reason,
      createdAt: nowIso,
    });
  }

  const missionStatus = autoRejected > 0 && autoApproved === 0 ? 'rejected' : 'completed';
  const aiHeader = plan.modelUsed && plan.modelUsed !== 'deterministic' ? `[${plan.modelUsed}] ` : '';
  const aiBody = plan.deliverable ? `${plan.summary}\n\n${plan.deliverable}` : plan.summary;
  const missionSummary =
    missionStatus === 'rejected'
      ? `Auto-Judge rechazo la orden (${decisions[0]?.score ?? 0}/100): ${decisions[0]?.explanation || 'bloqueada por politica.'}`
      : `${aiHeader}${aiBody}`.slice(0, 1800);

  return { plan, decisions, missionStatus, missionSummary };
}

export function createProductionGatewayHandler(customStore = null, customFetch = null) {
  const fallbackMemStore = customStore || createMemoryStore();
  const fallbackCmdStore = createProdCommandMemStore();
  const infra = createRuntimeInfra();
  const fetchImpl = customFetch || ((...a) => fetch(...a));
  const jwksCache = { keys: null, loadedAt: 0 };
  const ghTokenCache = new Map();

  return {
    async fetch(req, env = {}, ctx = null) {
      const appEnv = String(env.APP_ENV || 'production').trim().toLowerCase();
      const authMode = String(env.PREVIEW_AUTH_MODE || env.AUTH_MODE || 'vants_jwks').trim().toLowerCase();
      const dryRun = boolEnv(env.DRY_RUN, false);
      const externalActionsEnabled = boolEnv(env.EXTERNAL_ACTIONS_ENABLED, true);
      const modelProvider = String(env.MODEL_PROVIDER || 'gemini').trim().toLowerCase();
      const geminiModel = String(env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;

      const incomingTrace = (req.headers.get('x-trace-id') || '').trim();
      const traceId = /^[a-zA-Z0-9_-]{8,128}$/.test(incomingTrace) ? incomingTrace : `tr_${crypto.randomUUID()}`;

      if (appEnv === 'production' && authMode === 'fixture') {
        return jsonResp({ code: 'INVALID_GATEWAY_CONFIG', message: 'Fixture auth strictly forbidden in production', traceId }, 500, traceId);
      }

      const store = env.GATEWAY_DB ? createD1Store(env.GATEWAY_DB) : fallbackMemStore;
      const cmdStore = env.GATEWAY_DB ? createProdCommandD1Store(env.GATEWAY_DB) : fallbackCmdStore;
      const url = new URL(req.url);
      const p = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method.toUpperCase();

      if (p === '/healthz' && method === 'GET') {
        return jsonResp({ ok: true, service: 'vants-ai-gateway', brand: 'VANTS.AI.CC', env: appEnv, approvalMode: 'autonomous', dryRun, agentCount: PROD_AGENTS.length }, 200, traceId);
      }

      if (p === '/readyz' && method === 'GET') {
        return jsonResp(
          {
            ok: true,
            service: 'vants-ai-gateway',
            brand: 'VANTS.AI.CC',
            runtime: 'cloudflare-workers',
            env: appEnv,
            authMode: 'vants_jwks',
            storeMode: store.mode,
            kvBound: Boolean(env.COMMAND_KV),
            r2Bound: Boolean(env.COMMAND_R2),
            agentCount: PROD_AGENTS.length,
            modelProvider,
            geminiModel: modelProvider === 'gemini' ? geminiModel : null,
            hasGeminiKey: Boolean(String(env.GEMINI_API_KEY || '').trim()),
            hasGitHubMarketplaceWebhookSecret: Boolean(String(env.GITHUB_MARKETPLACE_WEBHOOK_SECRET || '').trim()),
            hasGitHubSessionSecret: Boolean(String(env.GITHUB_SESSION_SECRET || '').trim()),
            mcpEnabled: true,
            mcpEndpoint: 'https://gateway.vants.cc/mcp',
            approvalMode: 'autonomous',
            dryRun,
            externalActionsEnabled,
            busBound: Boolean(env.VANTS_BUS),
            botBound: Boolean(env.VANTS_BOT),
            intBound: Boolean(env.VANTS_INT),
          },
          200,
          traceId,
        );
      }

      if ((p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp') && (method === 'GET' || method === 'OPTIONS')) {
        if (method === 'OPTIONS') return new Response(null, { status: 204, headers: mcpCorsHeaders({ 'x-trace-id': traceId }) });
        return oauthProtectedResourceResponse(url, traceId);
      }

      if (p === '/mcp') {
        return handleMcpRequest(req, url, env, store, fetchImpl, jwksCache, ghTokenCache, traceId, dryRun, externalActionsEnabled);
      }

      if (p === '/webhooks/github-marketplace' && method === 'POST') {
        return handleGitHubMarketplaceWebhook(req, env, store, traceId);
      }

      const authRes = await authenticateProduction(req, env, fetchImpl, jwksCache, { allowGitHubOAuth: false, ghTokenCache });
      if (!authRes.actor) {
        return jsonResp({ code: authRes.error, message: 'Production authentication required', traceId }, authRes.status, traceId);
      }
      const actor = authRes.actor;
      const iEnv = prodInfraEnv(env);

      // Enforce real KV/D1 session revocation for non-owner interactive sessions
      if (actor.role !== 'platform_owner' && actor.authType !== 'service_token') {
        const revKv = await infra.isSessionRevoked(iEnv, actor.tenantId, actor);
        const revD1 = revKv ? false : (await cmdStore.listRevokedSessions(actor.tenantId)).some((x) => x === String(actor.login || '').toLowerCase() || x === String(actor.subject || '').toLowerCase());
        if (revKv || revD1) {
          return jsonResp({ code: 'SESSION_REVOKED', message: 'Session revoked by platform owner', traceId }, 401, traceId);
        }
      }

      const governance = await cmdStore.getGovernance(actor.tenantId);
      let rlHeaders = {};
      if (actor.authType !== 'service_token' && p !== '/api/v1/events/stream') {
        const rl = await infra.checkRateLimit(iEnv, actor.tenantId, actor.subject, governance.rateLimitRpm);
        rlHeaders = rl.headers;
        if (!rl.allowed) {
          return new Response(JSON.stringify({ code: 'RATE_LIMITED', message: `Rate limit exceeded (${rl.limit} req/min)`, traceId }), {
            status: 429,
            headers: { 'content-type': 'application/json; charset=utf-8', 'x-trace-id': traceId, ...rlHeaders },
          });
        }
      }

      const reply = (body, status = 200, extra = {}) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-trace-id': traceId, 'x-vants-gateway-env': 'production', ...rlHeaders, ...extra },
        });

      if (p === '/api/v1/whoami' && method === 'GET') {
        return reply(
          {
            subject: actor.subject,
            login: actor.login || null,
            email: actor.email || null,
            name: actor.name || null,
            role: actor.role,
            permissions: actor.permissions,
            tenantId: actor.tenantId,
            authType: actor.authType,
            env: appEnv,
            dryRun,
            externalActionsEnabled,
            brand: String(env.BRAND_NAME || 'VANTS.AI.CC'),
            governance,
          },
          200,
        );
      }

      if (p === '/internal/v1/metrics' && method === 'GET') {
        return reply({ env: appEnv, approvalMode: 'autonomous', dryRun, storeMode: store.mode, ...(await store.counts()) }, 200);
      }

      if (p === '/api/v1/missions' && method === 'POST') {
        const idemKey = (req.headers.get('idempotency-key') || '').trim();
        if (idemKey.length < 16 || idemKey.length > 128) {
          return reply({ code: 'INVALID_IDEMPOTENCY_KEY', message: 'Idempotency-Key (16-128 chars) is required', traceId }, 400);
        }
        let body;
        try { body = await req.json(); } catch { body = null; }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return reply({ code: 'INVALID_BODY', message: 'JSON object body required', traceId }, 400);
        }
        for (const k of Object.keys(body)) {
          if (FORBIDDEN_CLIENT_KEYS.has(k)) return reply({ code: 'FORBIDDEN_CLIENT_TRUST_FIELD', message: `Field "${k}" is forbidden`, traceId }, 400);
          if (!ALLOWED_MISSION_KEYS.has(k)) return reply({ code: 'ADDITIONAL_PROPERTY_NOT_ALLOWED', message: `Unknown field "${k}"`, traceId }, 400);
        }
        const prompt = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.trim() : typeof body.objective === 'string' ? body.objective.trim() : '';
        if (prompt.length < 2 || prompt.length > 4000) return reply({ code: 'INVALID_PROMPT', message: 'prompt/objective must be 2..4000 chars', traceId }, 400);
        const sourceApp = typeof body.sourceApp === 'string' && body.sourceApp.trim() ? body.sourceApp.trim().toLowerCase() : 'command';
        if (!ALLOWED_SOURCE_APPS.has(sourceApp)) return reply({ code: 'INVALID_SOURCE_APP', message: 'Invalid sourceApp', traceId }, 400);

        const out = await runMissionPipeline({
          store,
          cmdStore,
          infra,
          env,
          fetchImpl,
          actor,
          prompt,
          priority: typeof body.priority === 'string' ? body.priority : 'normal',
          sourceApp,
          targetAgent: body.targetAgent,
          game: typeof body.game === 'string' ? body.game.trim().slice(0, 64) : undefined,
          language: body.language === 'en' ? 'en' : 'es',
          idemKey,
          traceId,
          dryRun,
          externalActionsEnabled,
          asyncMode: /respond-async/i.test(req.headers.get('prefer') || ''),
          waitUntil: ctx && typeof ctx.waitUntil === 'function' ? (pr) => ctx.waitUntil(pr) : null,
        });
        return reply(out.body, out.status);
      }

      if (p === '/api/v1/missions' && method === 'GET') {
        const status = (url.searchParams.get('status') || '').trim();
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 40));
        const [rawMissions, metaMap] = await Promise.all([store.listMissions(actor.tenantId, status || undefined, limit), cmdStore.listMissionMeta(actor.tenantId)]);
        return reply({ missions: rawMissions.map((m) => enrichMissionForCommand(m, metaMap.get(m.missionId))) }, 200);
      }

      const mMatch = p.match(/^\/api\/v1\/missions\/([a-zA-Z0-9_-]+)$/);
      if (mMatch && method === 'GET') {
        const m = await store.getMission(mMatch[1]);
        if (!m || m.tenantId !== actor.tenantId) return reply({ code: 'MISSION_NOT_FOUND', message: 'Mission not found', traceId }, 404);
        const [meta, messages, approvals, audits] = await Promise.all([
          cmdStore.getMissionMeta(m.missionId),
          cmdStore.listMissionMessages(m.missionId),
          store.listApprovals(actor.tenantId),
          store.listAudit(actor.tenantId, 150),
        ]);
        const enriched = enrichMissionForCommand(m, meta);
        return reply(
          {
            ...enriched,
            mission: enriched,
            messages,
            approvals: approvals.filter((a) => a.missionId === m.missionId),
            audit: audits.filter((a) => a.missionId === m.missionId),
          },
          200,
        );
      }

      if (p === '/api/v1/approvals' && method === 'GET') {
        return reply({ approvals: await store.listApprovals(actor.tenantId) }, 200);
      }

      if (p === '/api/v1/audit' && method === 'GET') {
        return reply({ events: await store.listAudit(actor.tenantId, 100) }, 200);
      }

      const cmdRes = await handleCommandCenterRoute({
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
      });
      if (cmdRes) return cmdRes;

      return reply({ code: 'NOT_FOUND', message: `Route ${method} ${p} not found`, traceId }, 404);
    },

    async scheduled(_event, env = {}) {
      const store = env.GATEWAY_DB ? createD1Store(env.GATEWAY_DB) : fallbackMemStore;
      const ownProject = String(env.VANTS_BUS_PROJECT || 'vants-gateway').trim().toLowerCase();
      const since = await store.getCursor();
      const events = await fetchEventsFromVantsBus(env, since, 10);
      if (!events.length) return { processed: 0, cursor: since };

      let maxId = since;
      let processed = 0;
      const dryRun = boolEnv(env.DRY_RUN, false);
      const externalActionsEnabled = boolEnv(env.EXTERNAL_ACTIONS_ENABLED, true);

      for (const ev of events) {
        const evId = String(ev?.id ?? '').trim();
        if (!evId) continue;
        if (evId > maxId) maxId = evId;

        const producer = String(ev?.project || ev?.source || '').trim().toLowerCase();
        const type = String(ev?.type || '').trim();
        if (!type || producer === ownProject || !BUS_EVENT_ALLOWLIST.has(type)) continue;

        const eventKey = `bus_${evId}`;
        const claimed = await store.claimEvent({
          eventId: eventKey,
          producer: producer || 'vants-bus',
          eventName: type,
          tenantId: 'vants_org_main',
          traceId: `cron_${eventKey}`,
          receivedAt: new Date().toISOString(),
        });
        if (!claimed) continue;

        const prompt = `Evento autonomo de ecosistema VANTS (${type}): ${JSON.stringify(ev.data || {}).slice(0, 600)}. Genera el reporte operativo seguro correspondiente.`;
        await runMissionPipeline({
          store,
          env,
          fetchImpl,
          actor: {
            subject: 'cron:vants-auto-gateway',
            tenantId: 'vants_org_main',
            role: 'platform_owner',
            permissions: defaultPermsForRole('platform_owner'),
            authType: 'cron',
          },
          prompt,
          sourceApp: 'internal',
          language: 'es',
          idemKey: `cron_bus_event_${eventKey}_0000`,
          traceId: `cron_${eventKey}`,
          dryRun,
          externalActionsEnabled,
        });
        processed += 1;
      }

      if (maxId !== since) await store.setCursor(maxId);
      return { processed, cursor: maxId };
    },
  };
}

export default createProductionGatewayHandler();
