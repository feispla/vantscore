/**
 * Adaptador bidireccional VANTS-BUS ({ type, data } + HMAC-SHA256) <-> gateway-event-v1 (PR-3).
 * -----------------------------------------------------------------------------
 * - Mantiene compatibilidad exacta con el contrato HMAC existente de VANTS-BUS:
 *   cabeceras X-VANTS-Project, X-VANTS-Timestamp, X-VANTS-Signature y cuerpo { type, data }.
 * - En DRY_RUN=true o EXTERNAL_ACTIONS_ENABLED=false registra en outbox local sin
 *   emitir tráfico de red hacia producción.
 */
import crypto from 'node:crypto';
import { signVantsBusPayload } from '../auth/identity-provider';

export interface LegacyBusWireEvent {
  type: string;
  data: Record<string, unknown>;
}

export interface GatewayEventV1 {
  event_id: string;
  event_name: string;
  schema_version: 1;
  occurred_at: string;
  producer: string;
  tenant_id: string;
  entity: { type: string; id: string };
  trace_id: string;
  idempotency_key: string;
  payload: Record<string, unknown>;
}

export interface VantsBusPublisherConfig {
  busUrl: string;
  project: string;
  secret: string;
  appEnv: 'preview' | 'development' | 'production';
  dryRun: boolean;
  externalActionsEnabled: boolean;
  fetchImpl?: typeof fetch;
}

const PROD_FORBIDDEN_HOSTS = new Set(['vants.cc', 'www.vants.cc', 'int.vants.cc', 'fn.vants.cc', 'bus.vants.cc']);

export function assertSafeBusTarget(busUrl: string, appEnv: 'preview' | 'development' | 'production'): URL {
  const parsed = new URL(busUrl);
  if (parsed.protocol !== 'https:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('SSRF_BLOCKED: busUrl must use https');
  }
  if (appEnv !== 'production' && PROD_FORBIDDEN_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`PREVIEW_ISOLATION_VIOLATION: refusing to publish to production host ${parsed.hostname}`);
  }
  return parsed;
}

export function legacyBusToGatewayEvent(
  wire: LegacyBusWireEvent,
  meta: { producer: string; tenantId: string; traceId?: string; eventId?: string }
): GatewayEventV1 {
  const eventName = String(wire.type || '').trim();
  const data = wire.data && typeof wire.data === 'object' && !Array.isArray(wire.data) ? wire.data : {};
  const entityId = String(data.id ?? data.match_id ?? data.tournament_id ?? data.player_id ?? data.clip_id ?? 'unknown');
  const entityType = eventName.split('.')[0] || 'event';
  const eventId = meta.eventId || `evt_${crypto.randomUUID()}`;
  return {
    event_id: eventId,
    event_name: eventName,
    schema_version: 1,
    occurred_at: new Date().toISOString(),
    producer: meta.producer,
    tenant_id: meta.tenantId,
    entity: { type: entityType, id: entityId.slice(0, 128) },
    trace_id: meta.traceId || `tr_${crypto.randomUUID()}`,
    idempotency_key: `idem_${eventId}`,
    payload: data,
  };
}

export function gatewayEventToLegacyBus(ev: GatewayEventV1): LegacyBusWireEvent {
  return {
    type: ev.event_name,
    data: {
      ...ev.payload,
      event_id: ev.event_id,
      tenant_id: ev.tenant_id,
      trace_id: ev.trace_id,
      entity: ev.entity,
    },
  };
}

export class VantsBusAdapter {
  public readonly dryRunSink: Array<{ wire: LegacyBusWireEvent; timestamp: string; signature: string }> = [];
  private readonly cfg: VantsBusPublisherConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(cfg: VantsBusPublisherConfig) {
    this.cfg = cfg;
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  async publish(ev: GatewayEventV1): Promise<{ ok: boolean; dryRun: boolean; status?: number }> {
    const wire = gatewayEventToLegacyBus(ev);
    const rawBody = JSON.stringify(wire);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = this.cfg.secret ? signVantsBusPayload(this.cfg.secret, timestamp, rawBody) : 'unsigned-dry-run';

    if (this.cfg.dryRun || !this.cfg.externalActionsEnabled || !this.cfg.busUrl) {
      this.dryRunSink.push({ wire, timestamp, signature });
      return { ok: true, dryRun: true };
    }

    const target = assertSafeBusTarget(this.cfg.busUrl, this.cfg.appEnv);
    const res = await this.fetchImpl(target.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VANTS-Project': this.cfg.project,
        'X-VANTS-Timestamp': timestamp,
        'X-VANTS-Signature': signature,
      },
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    return { ok: res.ok, dryRun: false, status: res.status };
  }
}
