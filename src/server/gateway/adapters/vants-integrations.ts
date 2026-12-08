/**
 * Adaptador SSRF-safe para conectores internos de vants-integraciones (PR-3).
 * -----------------------------------------------------------------------------
 * - Aplica allowlist estricta de rutas y hostnames (bloquea SSRF y bloquea hosts
 *   de producción cuando APP_ENV !== 'production').
 * - En DRY_RUN=true devuelve respuestas sintéticas seguras sin red externa.
 */

export interface IntegrationsAdapterConfig {
  baseUrl: string;
  appEnv: 'preview' | 'development' | 'production';
  dryRun: boolean;
  allowedHosts: string[];
  serviceBearerToken?: string;
  fetchImpl?: typeof fetch;
}

const PRODUCTION_HOSTS = new Set(['vants.cc', 'www.vants.cc', 'int.vants.cc', 'fn.vants.cc']);
const ALLOWED_CONNECTOR_PATHS = new Set([
  '/control/estado',
  '/descargas',
  '/salud',
  '/jugadores',
  '/directos',
]);

export function validateConnectorUrl(
  baseUrl: string,
  routePath: string,
  allowedHosts: string[],
  appEnv: 'preview' | 'development' | 'production'
): URL {
  if (!ALLOWED_CONNECTOR_PATHS.has(routePath)) {
    throw new Error(`CONNECTOR_PATH_DENIED: ${routePath}`);
  }
  const url = new URL(routePath, baseUrl);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' && host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error('SSRF_BLOCKED: connector must use https');
  }
  if (appEnv !== 'production' && PRODUCTION_HOSTS.has(host)) {
    throw new Error(`PREVIEW_ISOLATION_VIOLATION: refusing to call production host ${host}`);
  }
  const normalizedAllow = new Set(allowedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean));
  if (!normalizedAllow.has(host)) {
    throw new Error(`SSRF_BLOCKED: host ${host} is not in allowlist`);
  }
  return url;
}

export class VantsIntegrationsAdapter {
  private readonly cfg: IntegrationsAdapterConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(cfg: IntegrationsAdapterConfig) {
    this.cfg = cfg;
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  async getConnectorJson<T = Record<string, unknown>>(routePath: string, traceId: string): Promise<{ ok: boolean; dryRun: boolean; data: T }> {
    if (!ALLOWED_CONNECTOR_PATHS.has(routePath)) {
      throw new Error(`CONNECTOR_PATH_DENIED: ${routePath}`);
    }
    if (this.cfg.dryRun || !this.cfg.baseUrl) {
      return {
        ok: true,
        dryRun: true,
        data: { simulated: true, route: routePath, traceId } as unknown as T,
      };
    }

    const url = validateConnectorUrl(this.cfg.baseUrl, routePath, this.cfg.allowedHosts, this.cfg.appEnv);
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Trace-Id': traceId,
    };
    if (this.cfg.serviceBearerToken) {
      headers.Authorization = `Bearer ${this.cfg.serviceBearerToken}`;
    }

    const res = await this.fetchImpl(url.toString(), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`integrations_connector_http_${res.status}`);
    }
    const data = (await res.json()) as T;
    return { ok: true, dryRun: false, data };
  }
}
