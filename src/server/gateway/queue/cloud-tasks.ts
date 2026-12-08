/**
 * Adaptador Cloud Tasks OIDC para ejecución asíncrona de misiones (PR-2).
 * -----------------------------------------------------------------------------
 * Reglas de seguridad:
 *   - El payload de Cloud Tasks solo transporta { missionId } — jamás prompts,
 *     secretos ni PII.
 *   - Usa OIDC con Service Account dedicada + audiencia exacta del servicio
 *     privado de Cloud Run.
 *   - En Preview local/tests usa InlinePreviewTaskDispatcher sin tráfico GCP.
 */
import crypto from 'node:crypto';

export interface TaskDispatchResult {
  dispatched: boolean;
  mode: 'inline' | 'cloud_tasks';
  taskName?: string;
}

export interface TaskDispatcher {
  enqueueMission(missionId: string, traceId: string, runInline: () => Promise<void>): Promise<TaskDispatchResult>;
}

export class InlinePreviewTaskDispatcher implements TaskDispatcher {
  async enqueueMission(
    missionId: string,
    _traceId: string,
    runInline: () => Promise<void>
  ): Promise<TaskDispatchResult> {
    setImmediate(() => {
      void runInline();
    });
    return { dispatched: true, mode: 'inline', taskName: `inline/${missionId}` };
  }
}

export interface CloudTasksConfig {
  /** Ruta completa: projects/{project}/locations/{location}/queues/{queue} */
  queuePath: string;
  /** URL base privada de Cloud Run: https://vants-ai-worker-preview-xxx.run.app */
  workerBaseUrl: string;
  /** Service account dedicada para OIDC: vants-ai-preview-task-invoker@... */
  serviceAccountEmail: string;
  /** Audiencia exacta esperada en el token OIDC (por defecto workerBaseUrl). */
  audience?: string;
  getAccessToken?: () => Promise<string>;
  fetchImpl?: typeof fetch;
}

export function buildCloudTasksHttpBody(config: CloudTasksConfig, missionId: string, traceId: string) {
  const safeBase = config.workerBaseUrl.replace(/\/$/, '');
  const targetUrl = `${safeBase}/internal/v1/missions/${encodeURIComponent(missionId)}/execute`;
  const minimalPayload = JSON.stringify({ missionId });
  return {
    task: {
      httpRequest: {
        httpMethod: 'POST',
        url: targetUrl,
        headers: {
          'Content-Type': 'application/json',
          'X-Trace-Id': traceId,
        },
        body: Buffer.from(minimalPayload, 'utf8').toString('base64'),
        oidcToken: {
          serviceAccountEmail: config.serviceAccountEmail,
          audience: config.audience || safeBase,
        },
      },
    },
  };
}

async function fetchMetadataAccessToken(fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000) }
  );
  if (!res.ok) throw new Error(`metadata_token_http_${res.status}`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('metadata_token_empty');
  return data.access_token;
}

export class CloudTasksOidcDispatcher implements TaskDispatcher {
  private readonly cfg: CloudTasksConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly getAccessToken: () => Promise<string>;

  constructor(cfg: CloudTasksConfig) {
    this.cfg = cfg;
    this.fetchImpl = cfg.fetchImpl ?? fetch;
    this.getAccessToken = cfg.getAccessToken ?? (() => fetchMetadataAccessToken(this.fetchImpl));
  }

  async enqueueMission(missionId: string, traceId: string): Promise<TaskDispatchResult> {
    const token = await this.getAccessToken();
    const endpoint = `https://cloudtasks.googleapis.com/v2/${this.cfg.queuePath}/tasks`;
    const body = buildCloudTasksHttpBody(this.cfg, missionId, traceId);

    const res = await this.fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`cloud_tasks_enqueue_http_${res.status}`);
    }
    const created = (await res.json().catch(() => ({}))) as { name?: string };
    return { dispatched: true, mode: 'cloud_tasks', taskName: created.name };
  }
}

/* ── Verificación OIDC RS256 para /internal/v1/missions/:id/execute ────────── */

export interface OidcVerifyOptions {
  expectedAudience: string;
  expectedServiceAccountEmail: string;
  jwksUrl?: string;
  fetchImpl?: typeof fetch;
  nowSec?: () => number;
}

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export async function verifyCloudTasksOidcToken(
  token: string,
  opts: OidcVerifyOptions
): Promise<{ ok: boolean; reason?: string; email?: string }> {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed_jwt' };
  const [rawHeader, rawPayload, rawSig] = parts;

  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(rawHeader, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(rawPayload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalid_jwt_json' };
  }

  if (header.alg !== 'RS256') return { ok: false, reason: 'unsupported_alg' };
  if (typeof payload.iss !== 'string' || !VALID_GOOGLE_ISSUERS.has(payload.iss)) {
    return { ok: false, reason: 'invalid_issuer' };
  }
  if (payload.aud !== opts.expectedAudience) {
    return { ok: false, reason: 'invalid_audience' };
  }
  const now = (opts.nowSec ?? (() => Math.floor(Date.now() / 1000)))();
  const exp = Number(payload.exp);
  if (!Number.isFinite(exp) || exp <= now - 30) {
    return { ok: false, reason: 'token_expired' };
  }
  if (payload.email !== opts.expectedServiceAccountEmail || payload.email_verified !== true) {
    return { ok: false, reason: 'invalid_service_account' };
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  const jwksRes = await fetchImpl(opts.jwksUrl || GOOGLE_JWKS_URL, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!jwksRes.ok) return { ok: false, reason: `jwks_http_${jwksRes.status}` };
  const jwks = (await jwksRes.json()) as { keys?: Array<{ kid?: string; [k: string]: unknown }> };
  const key = header.kid ? jwks.keys?.find((k) => k.kid === header.kid) : jwks.keys?.[0];
  if (!key) return { ok: false, reason: 'jwks_key_not_found' };

  try {
    const pubKey = crypto.createPublicKey({ key: key as crypto.JsonWebKey, format: 'jwk' });
    const valid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${rawHeader}.${rawPayload}`),
      pubKey,
      Buffer.from(rawSig, 'base64url')
    );
    if (!valid) return { ok: false, reason: 'signature_invalid' };
    return { ok: true, email: String(payload.email) };
  } catch {
    return { ok: false, reason: 'signature_error' };
  }
}
