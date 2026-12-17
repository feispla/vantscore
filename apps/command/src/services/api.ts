import type {
  AgentConfigVersion,
  AgentMessageRecord,
  AgentRecord,
  AnalyticsOverviewResponse,
  ApprovalRecord,
  AuditLogRecord,
  DlqEventRecord,
  GovernanceSettings,
  IntegrationRecord,
  MemoryEntry,
  MissionRecord,
  OrchestratorGraphResponse,
  PreviewActor,
  SecurityAuditResponse,
  SystemHealthResponse,
  ToolCatalogItem,
  WorkflowNode,
  WorkflowRecord,
  WorkflowRunRecord,
} from '../types/command';

export const PREVIEW_TOKENS = [
  { id: 'preview-owner-token', label: 'Owner · A0–A4', role: 'platform_owner' },
  { id: 'preview-operator-token', label: 'Operator · A0–A3', role: 'org_owner' },
  { id: 'preview-player-token', label: 'Player · A0–A1', role: 'player' },
] as const;

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function req<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('Accept', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data?.code || `HTTP_${res.status}`, data?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export function createCommandApi(token: string) {
  return {
    whoami: () => req<PreviewActor>(token, '/api/v1/whoami'),
    systemHealth: () => req<SystemHealthResponse>(token, '/api/v1/system/health'),
    listTools: () => req<{ tools: ToolCatalogItem[] }>(token, '/api/v1/tools'),
    listAgents: () => req<{ count: number; agents: AgentRecord[] }>(token, '/api/v1/agents'),
    getAgent: (id: string) =>
      req<{ agent: AgentRecord; availableTools: ToolCatalogItem[]; versions: AgentConfigVersion[]; tasks: MissionRecord[]; logs: AuditLogRecord[]; memories: MemoryEntry[] }>(
        token,
        `/api/v1/agents/${id}`,
      ),
    listAgentVersions: (id: string) => req<{ agentId: string; versions: AgentConfigVersion[] }>(token, `/api/v1/agents/${id}/versions`),
    rollbackAgent: (id: string, version: number) =>
      req<{ ok: boolean; rolledBackFrom: number; agent: AgentRecord }>(token, `/api/v1/agents/${id}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ version }),
      }),
    updateAgent: (id: string, patch: { model?: string; instructions?: string; enabled?: boolean; tools?: string[] }) =>
      req<{ ok: boolean; agent: AgentRecord }>(token, `/api/v1/agents/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    agentAction: (id: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable') =>
      req<{ ok: boolean; action: string; agent: AgentRecord }>(token, `/api/v1/agents/${id}/actions`, { method: 'POST', body: JSON.stringify({ action }) }),
    listMissions: (limit = 50) => req<{ missions: MissionRecord[] }>(token, `/api/v1/missions?limit=${limit}`),
    createMission: (payload: { objective: string; targetAgent?: string; priority?: string; game?: string; language?: 'es' | 'en'; simulateTimeoutOnce?: boolean }) => {
      const idem = `cmd_${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_00000000`}`;
      return req<MissionRecord>(token, '/api/v1/missions', {
        method: 'POST',
        headers: { 'Idempotency-Key': idem },
        body: JSON.stringify({ ...payload, sourceApp: 'command' }),
      });
    },
    getMission: (id: string) =>
      req<{ mission: MissionRecord; messages: AgentMessageRecord[]; approvals: ApprovalRecord[]; audit: AuditLogRecord[] }>(token, `/api/v1/missions/${id}`),
    getMissionArtifact: async (id: string, format: 'md' | 'json' = 'md') => {
      const res = await fetch(`/api/v1/missions/${id}/artifact?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'same-origin',
      });
      if (!res.ok) throw new ApiError(res.status, `HTTP_${res.status}`, 'Artifact unavailable');
      return {
        text: await res.text(),
        storage: res.headers.get('x-artifact-storage') || 'r2-preview',
        key: res.headers.get('x-artifact-key') || '',
      };
    },
    cancelMission: (id: string) => req<{ ok: boolean; mission: MissionRecord }>(token, `/api/v1/missions/${id}/cancel`, { method: 'POST' }),
    orchestratorGraph: (missionId?: string) =>
      req<OrchestratorGraphResponse>(token, missionId ? `/api/v1/orchestrator/graph?missionId=${encodeURIComponent(missionId)}` : '/api/v1/orchestrator/graph'),
    listWorkflows: () => req<{ workflows: WorkflowRecord[]; runs: WorkflowRunRecord[] }>(token, '/api/v1/workflows'),
    createWorkflow: (payload: { name: string; description: string; triggerType: string; scheduleCron?: string | null; maxRetries?: number; notifyOnFailure?: boolean; nodes: WorkflowNode[] }) =>
      req<{ ok: boolean; workflow: WorkflowRecord }>(token, '/api/v1/workflows', { method: 'POST', body: JSON.stringify(payload) }),
    updateWorkflow: (id: string, patch: Partial<Pick<WorkflowRecord, 'name' | 'description' | 'triggerType' | 'scheduleCron' | 'maxRetries' | 'notifyOnFailure' | 'enabled' | 'nodes'>>) =>
      req<{ ok: boolean; workflow: WorkflowRecord }>(token, `/api/v1/workflows/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    runWorkflow: (id: string) => req<{ ok: boolean; run: WorkflowRunRecord }>(token, `/api/v1/workflows/${id}/run`, { method: 'POST' }),
    runSchedulerTick: () =>
      req<{ ok: boolean; executedCount: number; heartbeatsRefreshed: number; runs: WorkflowRunRecord[]; timestamp: string }>(token, '/api/v1/scheduler/tick', {
        method: 'POST',
      }),
    searchMemory: (category?: string, q?: string) => {
      const sp = new URLSearchParams();
      if (category) sp.set('category', category);
      if (q) sp.set('q', q);
      return req<{ entries: MemoryEntry[] }>(token, `/api/v1/memory/search?${sp.toString()}`);
    },
    createMemory: (payload: { category: string; agentId?: string | null; title: string; content: string; tags: string[]; accessLevel?: string }) =>
      req<{ ok: boolean; entry: MemoryEntry }>(token, '/api/v1/memory', { method: 'POST', body: JSON.stringify(payload) }),
    deleteMemory: (memoryId: string) => req<{ ok: boolean; memoryId: string }>(token, `/api/v1/memory/${memoryId}`, { method: 'DELETE' }),
    listIntegrations: () => req<{ env: string; dryRun: boolean; externalActionsEnabled: boolean; integrations: IntegrationRecord[] }>(token, '/api/v1/integrations'),
    testIntegration: (id: string, simulateError = false) =>
      req<{ ok: boolean; integrationId: string; status?: string; dlqId?: string; message: string; checkedAt?: string }>(token, `/api/v1/integrations/${id}/test`, {
        method: 'POST',
        body: JSON.stringify({ simulateError }),
      }),
    listDlq: () => req<{ items: DlqEventRecord[] }>(token, '/api/v1/events/dlq'),
    retryDlq: (dlqId: string) => req<{ ok: boolean; item: DlqEventRecord }>(token, `/api/v1/events/dlq/${dlqId}/retry`, { method: 'POST' }),
    ingestBusEvent: (payload: { event_id: string; event_type: string; payload?: Record<string, unknown>; simulateFailure?: boolean }) =>
      req<{ ok: boolean; duplicate: boolean; routedToDlq?: boolean; dlq?: DlqEventRecord }>(token, '/api/v1/events/ingest', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    securityAudit: () => req<SecurityAuditResponse>(token, '/api/v1/security/audit'),
    decideApproval: (approvalId: string, decision: 'approve' | 'reject', note?: string) =>
      req<{ ok: boolean; approval: ApprovalRecord; dryRun: boolean }>(token, `/api/v1/approvals/${approvalId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
      }),
    revokeSessions: (target: string) =>
      req<{ ok: boolean; target: string; dryRun: boolean; revokedAt: string }>(token, '/api/v1/security/sessions/revoke', {
        method: 'POST',
        body: JSON.stringify({ target }),
      }),
    restoreSession: (target: string) =>
      req<{ ok: boolean; target: string; restoredAt: string }>(token, '/api/v1/security/sessions/restore', {
        method: 'POST',
        body: JSON.stringify({ target }),
      }),
    getGovernance: () => req<{ governance: GovernanceSettings }>(token, '/api/v1/settings/governance'),
    updateGovernance: (patch: Partial<Pick<GovernanceSettings, 'dailyBudgetUsd' | 'maxTokensPerMission' | 'rateLimitRpm' | 'approvalMode' | 'alertThresholdPct'>>) =>
      req<{ ok: boolean; governance: GovernanceSettings }>(token, '/api/v1/settings/governance', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    analyticsOverview: () => req<AnalyticsOverviewResponse>(token, '/api/v1/analytics/overview'),
  };
}
