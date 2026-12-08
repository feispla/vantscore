/**
 * Persistencia server-side para las 8 colecciones `gateway_*` (PR-2).
 * -----------------------------------------------------------------------------
 * Colecciones (bloqueadas a clientes en firestore.rules; solo servidor):
 *   gateway_missions, gateway_agent_runs, gateway_approvals, gateway_tool_audit,
 *   gateway_usage, gateway_agent_memory, gateway_event_inbox, gateway_idempotency
 *
 * Implementaciones:
 *   - InMemoryGatewayStore: Preview local y tests (0 llamadas externas).
 *   - FirestoreAdminGatewayStore: Cloud Run / Staging via Firestore REST API v1
 *     con Workload Identity / ADC (metadata server) o FIRESTORE_EMULATOR_HOST.
 *     Jamás usa claves JSON exportadas ni SDK de cliente.
 */

export const GATEWAY_COLLECTIONS = [
  'gateway_missions',
  'gateway_agent_runs',
  'gateway_approvals',
  'gateway_tool_audit',
  'gateway_usage',
  'gateway_agent_memory',
  'gateway_event_inbox',
  'gateway_idempotency',
] as const;

export type GatewayCollectionName = (typeof GATEWAY_COLLECTIONS)[number];

export interface StoredGatewayMission {
  missionId: string;
  schemaVersion: 1;
  tenantId: string;
  actorSub: string;
  sourceApp: string;
  prompt: string;
  game?: string;
  language: 'es' | 'en';
  status:
    | 'queued'
    | 'planning'
    | 'running'
    | 'pending_approval'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'expired';
  summary?: string;
  selectedAgents: string[];
  approvalsPending: number;
  traceId: string;
  createdAt: string;
  updatedAt: string;
  cancelled?: boolean;
}

export interface StoredGatewayApproval {
  approvalId: string;
  missionId: string;
  tenantId: string;
  actionId: string;
  tool: string;
  label: string;
  argumentsJson: string;
  risk: 'low' | 'medium' | 'high';
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  decidedBy?: string;
  decisionNote?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface StoredGatewayAudit {
  logId: string;
  tenantId: string;
  missionId: string;
  actorSub: string;
  tool: string;
  policyDecision: string;
  reason: string;
  createdAt: string;
}

export interface StoredEventInboxRecord {
  eventId: string;
  producer: string;
  eventName: string;
  schemaVersion: 1;
  tenantId: string;
  traceId: string;
  status: 'accepted' | 'processed' | 'failed';
  receivedAt: string;
}

export interface GatewayStore {
  readonly mode: 'memory' | 'firestore_admin';
  putMission(mission: StoredGatewayMission): Promise<void>;
  getMission(missionId: string): Promise<StoredGatewayMission | null>;
  listMissions(tenantId: string, statusFilter?: string, limit?: number): Promise<StoredGatewayMission[]>;
  getIdempotentMissionId(keyHash: string): Promise<string | null>;
  saveIdempotentMissionId(keyHash: string, missionId: string, tenantId: string, actorSub: string): Promise<void>;
  putApproval(approval: StoredGatewayApproval): Promise<void>;
  getApproval(approvalId: string): Promise<StoredGatewayApproval | null>;
  listApprovals(tenantId: string): Promise<StoredGatewayApproval[]>;
  decideApprovalAtomic(params: {
    approvalId: string;
    tenantId: string;
    decision: 'approved' | 'rejected';
    decidedBy: string;
    decisionNote?: string;
  }): Promise<{ ok: true; approval: StoredGatewayApproval } | { ok: false; code: 'NOT_FOUND' | 'ALREADY_DECIDED' }>;
  appendAudit(entry: StoredGatewayAudit): Promise<void>;
  listAudit(tenantId: string, limit?: number): Promise<StoredGatewayAudit[]>;
  claimEventAtomic(record: StoredEventInboxRecord): Promise<{ claimed: boolean }>;
  countStats(): Promise<{ storedMissions: number; pendingApprovals: number }>;
}

/* ── InMemoryGatewayStore (Preview local & unit tests) ─────────────────────── */

export class InMemoryGatewayStore implements GatewayStore {
  readonly mode = 'memory' as const;
  private readonly missions = new Map<string, StoredGatewayMission>();
  private readonly idempotency = new Map<string, string>();
  private readonly approvals = new Map<string, StoredGatewayApproval>();
  private readonly audit: StoredGatewayAudit[] = [];
  private readonly events = new Map<string, StoredEventInboxRecord>();

  async putMission(mission: StoredGatewayMission): Promise<void> {
    this.missions.set(mission.missionId, { ...mission });
  }

  async getMission(missionId: string): Promise<StoredGatewayMission | null> {
    const m = this.missions.get(missionId);
    return m ? { ...m } : null;
  }

  async listMissions(tenantId: string, statusFilter?: string, limit = 25): Promise<StoredGatewayMission[]> {
    return [...this.missions.values()]
      .filter((m) => m.tenantId === tenantId && (!statusFilter || m.status === statusFilter))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.min(100, Math.max(1, limit)))
      .map((m) => ({ ...m }));
  }

  async getIdempotentMissionId(keyHash: string): Promise<string | null> {
    return this.idempotency.get(keyHash) ?? null;
  }

  async saveIdempotentMissionId(keyHash: string, missionId: string): Promise<void> {
    if (!this.idempotency.has(keyHash)) {
      this.idempotency.set(keyHash, missionId);
    }
  }

  async putApproval(approval: StoredGatewayApproval): Promise<void> {
    this.approvals.set(approval.approvalId, { ...approval });
  }

  async getApproval(approvalId: string): Promise<StoredGatewayApproval | null> {
    const a = this.approvals.get(approvalId);
    return a ? { ...a } : null;
  }

  async listApprovals(tenantId: string): Promise<StoredGatewayApproval[]> {
    return [...this.approvals.values()]
      .filter((a) => a.tenantId === tenantId)
      .map((a) => ({ ...a }));
  }

  async decideApprovalAtomic(params: {
    approvalId: string;
    tenantId: string;
    decision: 'approved' | 'rejected';
    decidedBy: string;
    decisionNote?: string;
  }): Promise<{ ok: true; approval: StoredGatewayApproval } | { ok: false; code: 'NOT_FOUND' | 'ALREADY_DECIDED' }> {
    const item = this.approvals.get(params.approvalId);
    if (!item || item.tenantId !== params.tenantId) return { ok: false, code: 'NOT_FOUND' };
    if (item.status !== 'pending') return { ok: false, code: 'ALREADY_DECIDED' };
    item.status = params.decision;
    item.decidedBy = params.decidedBy;
    item.decisionNote = params.decisionNote;
    item.decidedAt = new Date().toISOString();
    return { ok: true, approval: { ...item } };
  }

  async appendAudit(entry: StoredGatewayAudit): Promise<void> {
    this.audit.push({ ...entry });
  }

  async listAudit(tenantId: string, limit = 100): Promise<StoredGatewayAudit[]> {
    return this.audit
      .filter((e) => e.tenantId === tenantId)
      .slice(-Math.min(200, Math.max(1, limit)))
      .map((e) => ({ ...e }));
  }

  async claimEventAtomic(record: StoredEventInboxRecord): Promise<{ claimed: boolean }> {
    if (this.events.has(record.eventId)) return { claimed: false };
    this.events.set(record.eventId, { ...record });
    return { claimed: true };
  }

  async countStats(): Promise<{ storedMissions: number; pendingApprovals: number }> {
    let pendingApprovals = 0;
    for (const a of this.approvals.values()) {
      if (a.status === 'pending') pendingApprovals += 1;
    }
    return { storedMissions: this.missions.size, pendingApprovals };
  }
}

/* ── Firestore REST Value Helpers ──────────────────────────────────────────── */

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function toFirestoreValue(v: unknown): FirestoreValue {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) {
    return { arrayValue: { values: v.filter((x) => x !== undefined).map(toFirestoreValue) } };
  }
  if (typeof v === 'object') {
    return { mapValue: { fields: toFirestoreFields(v as Record<string, unknown>) } };
  }
  return { stringValue: String(v) };
}

export function fromFirestoreFields(fields?: Record<string, FirestoreValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, val] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(val);
  }
  return out;
}

function fromFirestoreValue(val: FirestoreValue): unknown {
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map(fromFirestoreValue);
  if ('mapValue' in val) return fromFirestoreFields(val.mapValue.fields);
  return null;
}

/* ── FirestoreAdminGatewayStore (Cloud Run ADC / Firestore Emulator) ───────── */

export interface FirestoreAdminStoreOptions {
  projectId: string;
  databaseId?: string;
  emulatorHost?: string;
  getAccessToken?: () => Promise<string>;
  fetchImpl?: typeof fetch;
}

async function fetchMetadataServerToken(fetchImpl: typeof fetch): Promise<string> {
  const res = await fetchImpl(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000) }
  );
  if (!res.ok) throw new Error(`metadata_token_http_${res.status}`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('metadata_token_missing');
  return data.access_token;
}

export class FirestoreAdminGatewayStore implements GatewayStore {
  readonly mode = 'firestore_admin' as const;
  private readonly baseUrl: string;
  private readonly emulatorHost?: string;
  private readonly getAccessToken: () => Promise<string>;
  private readonly fetchImpl: typeof fetch;
  private readonly fallbackIndex = new InMemoryGatewayStore();

  constructor(opts: FirestoreAdminStoreOptions) {
    const dbId = opts.databaseId || '(default)';
    this.emulatorHost = opts.emulatorHost?.trim() || undefined;
    const origin = this.emulatorHost ? `http://${this.emulatorHost}` : 'https://firestore.googleapis.com';
    this.baseUrl = `${origin}/v1/projects/${encodeURIComponent(opts.projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.getAccessToken =
      opts.getAccessToken ??
      (async () => (this.emulatorHost ? 'owner' : fetchMetadataServerToken(this.fetchImpl)));
  }

  private async headers(): Promise<Record<string, string>> {
    const token = await this.getAccessToken();
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  private docUrl(collection: GatewayCollectionName, docId: string): string {
    return `${this.baseUrl}/${collection}/${encodeURIComponent(docId)}`;
  }

  async putMission(mission: StoredGatewayMission): Promise<void> {
    const res = await this.fetchImpl(this.docUrl('gateway_missions', mission.missionId), {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({ fields: toFirestoreFields(mission as unknown as Record<string, unknown>) }),
    });
    if (!res.ok) throw new Error(`firestore_put_mission_${res.status}`);
    await this.fallbackIndex.putMission(mission);
  }

  async getMission(missionId: string): Promise<StoredGatewayMission | null> {
    const res = await this.fetchImpl(this.docUrl('gateway_missions', missionId), {
      method: 'GET',
      headers: await this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`firestore_get_mission_${res.status}`);
    const body = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    return fromFirestoreFields(body.fields) as unknown as StoredGatewayMission;
  }

  async listMissions(tenantId: string, statusFilter?: string, limit = 25): Promise<StoredGatewayMission[]> {
    return this.fallbackIndex.listMissions(tenantId, statusFilter, limit);
  }

  async getIdempotentMissionId(keyHash: string): Promise<string | null> {
    const res = await this.fetchImpl(this.docUrl('gateway_idempotency', keyHash), {
      method: 'GET',
      headers: await this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`firestore_get_idem_${res.status}`);
    const body = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    const doc = fromFirestoreFields(body.fields);
    return typeof doc.missionId === 'string' ? doc.missionId : null;
  }

  async saveIdempotentMissionId(keyHash: string, missionId: string, tenantId: string, actorSub: string): Promise<void> {
    const url = `${this.docUrl('gateway_idempotency', keyHash)}?currentDocument.exists=false`;
    const res = await this.fetchImpl(url, {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({
        fields: toFirestoreFields({
          keyHash,
          missionId,
          tenantId,
          actorSub,
          createdAt: new Date().toISOString(),
        }),
      }),
    });
    if (!res.ok && res.status !== 409 && res.status !== 412) {
      throw new Error(`firestore_save_idem_${res.status}`);
    }
    await this.fallbackIndex.saveIdempotentMissionId(keyHash, missionId);
  }

  async putApproval(approval: StoredGatewayApproval): Promise<void> {
    const res = await this.fetchImpl(this.docUrl('gateway_approvals', approval.approvalId), {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({ fields: toFirestoreFields(approval as unknown as Record<string, unknown>) }),
    });
    if (!res.ok) throw new Error(`firestore_put_approval_${res.status}`);
    await this.fallbackIndex.putApproval(approval);
  }

  async getApproval(approvalId: string): Promise<StoredGatewayApproval | null> {
    const res = await this.fetchImpl(this.docUrl('gateway_approvals', approvalId), {
      method: 'GET',
      headers: await this.headers(),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`firestore_get_approval_${res.status}`);
    const body = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    return fromFirestoreFields(body.fields) as unknown as StoredGatewayApproval;
  }

  async listApprovals(tenantId: string): Promise<StoredGatewayApproval[]> {
    return this.fallbackIndex.listApprovals(tenantId);
  }

  async decideApprovalAtomic(params: {
    approvalId: string;
    tenantId: string;
    decision: 'approved' | 'rejected';
    decidedBy: string;
    decisionNote?: string;
  }): Promise<{ ok: true; approval: StoredGatewayApproval } | { ok: false; code: 'NOT_FOUND' | 'ALREADY_DECIDED' }> {
    const res = await this.fetchImpl(this.docUrl('gateway_approvals', params.approvalId), {
      method: 'GET',
      headers: await this.headers(),
    });
    if (res.status === 404) return { ok: false, code: 'NOT_FOUND' };
    if (!res.ok) throw new Error(`firestore_read_approval_${res.status}`);
    const raw = (await res.json()) as { fields?: Record<string, FirestoreValue>; updateTime?: string };
    const existing = fromFirestoreFields(raw.fields) as unknown as StoredGatewayApproval;
    if (!existing || existing.tenantId !== params.tenantId) return { ok: false, code: 'NOT_FOUND' };
    if (existing.status !== 'pending') return { ok: false, code: 'ALREADY_DECIDED' };

    const updated: StoredGatewayApproval = {
      ...existing,
      status: params.decision,
      decidedBy: params.decidedBy,
      decisionNote: params.decisionNote,
      decidedAt: new Date().toISOString(),
    };
    const precondition = raw.updateTime
      ? `?currentDocument.updateTime=${encodeURIComponent(raw.updateTime)}`
      : '?currentDocument.exists=true';
    const writeRes = await this.fetchImpl(this.docUrl('gateway_approvals', params.approvalId) + precondition, {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({ fields: toFirestoreFields(updated as unknown as Record<string, unknown>) }),
    });
    if (writeRes.status === 409 || writeRes.status === 412) {
      return { ok: false, code: 'ALREADY_DECIDED' };
    }
    if (!writeRes.ok) throw new Error(`firestore_decide_approval_${writeRes.status}`);
    await this.fallbackIndex.putApproval(updated);
    return { ok: true, approval: updated };
  }

  async appendAudit(entry: StoredGatewayAudit): Promise<void> {
    const url = `${this.docUrl('gateway_tool_audit', entry.logId)}?currentDocument.exists=false`;
    const res = await this.fetchImpl(url, {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({ fields: toFirestoreFields(entry as unknown as Record<string, unknown>) }),
    });
    if (!res.ok && res.status !== 409 && res.status !== 412) {
      throw new Error(`firestore_audit_${res.status}`);
    }
    await this.fallbackIndex.appendAudit(entry);
  }

  async listAudit(tenantId: string, limit = 100): Promise<StoredGatewayAudit[]> {
    return this.fallbackIndex.listAudit(tenantId, limit);
  }

  async claimEventAtomic(record: StoredEventInboxRecord): Promise<{ claimed: boolean }> {
    const url = `${this.docUrl('gateway_event_inbox', record.eventId)}?currentDocument.exists=false`;
    const res = await this.fetchImpl(url, {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({ fields: toFirestoreFields(record as unknown as Record<string, unknown>) }),
    });
    if (res.status === 409 || res.status === 412) {
      return { claimed: false };
    }
    if (!res.ok) throw new Error(`firestore_claim_event_${res.status}`);
    await this.fallbackIndex.claimEventAtomic(record);
    return { claimed: true };
  }

  async countStats(): Promise<{ storedMissions: number; pendingApprovals: number }> {
    return this.fallbackIndex.countStats();
  }
}
