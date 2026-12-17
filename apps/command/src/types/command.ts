export type NavRouteId =
  | 'command'
  | 'agents'
  | 'orchestrator'
  | 'missions'
  | 'automations'
  | 'workflows'
  | 'memory'
  | 'integrations'
  | 'security'
  | 'monitor'
  | 'analytics'
  | 'settings';

export interface GovernanceSettings {
  tenantId: string;
  dailyBudgetUsd: number;
  maxTokensPerMission: number;
  rateLimitRpm: number;
  approvalMode: 'hitl' | 'auto_judge';
  alertThresholdPct: number;
  updatedBy: string;
  updatedAt: string;
}

export interface AgentConfigVersion {
  agentId: string;
  version: number;
  model: string;
  instructions: string;
  tools: string[];
  status: string;
  enabled: boolean;
  changedBy: string;
  createdAt: string;
}

export interface PreviewActor {
  subject: string;
  login: string;
  name: string;
  email: string;
  tenantId: string;
  role: 'platform_owner' | 'org_owner' | 'player';
  permissions: string[];
  authType: string;
  env: string;
  dryRun: boolean;
  externalActionsEnabled: boolean;
  brand: string;
  governance?: GovernanceSettings;
}

export interface ToolCatalogItem {
  id: string;
  tier: string;
  label: string;
}

export interface AgentRecord {
  id: string;
  codename: string;
  label: string;
  tier: 'core' | 'registered' | 'new';
  domain: string;
  role: string;
  capabilities: string[];
  status: 'active' | 'stopped' | 'disabled';
  enabled: boolean;
  model: string;
  instructions: string;
  tools: string[];
  version: number;
  updatedAt: string | null;
  heartbeatAt?: string | null;
  metrics: {
    missionsAssigned: number;
    missionsCompleted: number;
    actionsBlocked: number;
    successRate?: number | null;
    lastMissionAt: string | null;
  };
}

export interface MissionStep {
  stepId: string;
  agentId: string;
  agentLabel: string;
  tool: string;
  label: string;
  dependsOn?: string[];
  policyTier: string;
  status: 'completed' | 'pending_approval' | 'blocked' | 'rejected' | 'failed';
  retries?: number;
  detail: string;
}

export interface AgentMessageRecord {
  messageId: string;
  missionId: string;
  fromAgent: string;
  toAgent: string;
  kind: 'dispatch' | 'result' | 'approval_request' | 'alert';
  summary: string;
  createdAt: string;
}

export interface MissionRecord {
  missionId: string;
  tenantId: string;
  actorSub: string;
  sourceApp: string;
  objective: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  game?: string;
  language: 'es' | 'en';
  status: 'completed' | 'pending_approval' | 'rejected' | 'cancelled' | 'failed';
  summary: string;
  deliverable?: string;
  artifactKey?: string | null;
  assignedAgents: string[];
  steps: MissionStep[];
  approvalsPending: number;
  totalTokens: number;
  totalCostUsd: number;
  durationMs: number;
  retriesCount?: number;
  errorCount?: number;
  confidenceScore?: number;
  policyTier: string;
  policyVerdict: string;
  traceId: string;
  createdAt: string;
  updatedAt: string;
  replayed?: boolean;
}

export interface ApprovalRecord {
  approvalId: string;
  missionId: string;
  tenantId: string;
  actionId: string;
  agentId: string;
  tool: string;
  label: string;
  argumentsJson: string;
  policyTier: string;
  risk: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: string;
  decidedBy: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface AuditLogRecord {
  logId: string;
  tenantId: string;
  missionId: string;
  actorSub: string;
  agentId: string;
  tool: string;
  policyTier: string;
  policyDecision: string;
  reason: string;
  createdAt: string;
}

export interface SystemHealthResponse {
  status: string;
  brand: string;
  env: string;
  isolatedFromProduction: boolean;
  dryRun: boolean;
  externalActionsEnabled: boolean;
  storeMode: string;
  governance?: GovernanceSettings;
  services: { id: string; name: string; status: string; latencyMs: number | null; detail: string }[];
  counts: {
    totalAgents: number;
    activeAgents: number;
    coreAgents: number;
    missions: number;
    pendingApprovals: number;
    auditLogs: number;
    recentEvents: number;
    dlqFailed?: number;
  };
  timestamp: string;
}

export interface OrchestratorGraphResponse {
  coreStatus: string;
  latestMission: MissionRecord | null;
  messages?: AgentMessageRecord[];
  nodes: {
    id: string;
    label: string;
    codename?: string;
    tier?: string;
    type: 'core' | 'agent';
    status: string;
    detail?: string;
    activeInLatest?: boolean;
    missionsCount?: number;
  }[];
  edges: { from: string; to: string; state: 'active' | 'idle' | 'disconnected'; latestMissionId: string | null }[];
  recentAuditCount: number;
}

export interface WorkflowNode {
  id: string;
  type: 'trigger' | 'condition' | 'agent' | 'tool' | 'approval' | 'delay' | 'webhook' | 'output';
  label: string;
}

export interface WorkflowRecord {
  workflowId: string;
  tenantId: string;
  name: string;
  description: string;
  triggerType: string;
  scheduleCron?: string | null;
  maxRetries?: number;
  notifyOnFailure?: boolean;
  enabled: boolean;
  version: number;
  nodes: WorkflowNode[];
  lastRunAt: string | null;
  lastStatus: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowRunRecord {
  runId: string;
  workflowId: string;
  tenantId: string;
  triggeredBy: string;
  status: string;
  stepsExecuted: number;
  dryRun: boolean;
  summary: string;
  startedAt: string;
  completedAt: string;
}

export interface MemoryEntry {
  memoryId: string;
  tenantId: string;
  category: 'agent' | 'core' | 'project' | 'mission';
  agentId: string | null;
  title: string;
  content: string;
  tags: string[];
  source: string;
  accessLevel: 'internal' | 'owner_only' | 'agent_private';
  updatedAt: string;
}

export interface IntegrationRecord {
  id: string;
  name: string;
  category: string;
  status: string;
  mode: string;
  description: string;
  endpoint: string;
  permissions: string[];
  lastEventAt: string | null;
  errorCount: number;
  lastError?: string | null;
}

export interface DlqEventRecord {
  dlqId: string;
  tenantId: string;
  eventId: string;
  eventType: string;
  source: string;
  errorReason: string;
  retryCount: number;
  status: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityAuditResponse {
  policies: { level: string; name: string; policy: string; tools: string[] }[];
  actor: PreviewActor;
  blockedCount: number;
  revokedSessions?: string[];
  pendingApprovals: ApprovalRecord[];
  approvals: ApprovalRecord[];
  events: AuditLogRecord[];
}

export interface AnalyticsOverviewResponse {
  summary: {
    totalMissions: number;
    completed: number;
    rejected: number;
    pending: number;
    cancelled: number;
    failed?: number;
    successRate: number | null;
    avgDurationMs: number | null;
    totalTokens: number;
    totalCostUsd: number;
    totalRetries?: number;
    totalErrors?: number;
    dlqFailed?: number;
    workflowRuns: number;
    blockedActions: number;
    approvalsPending: number;
  };
  policyDistribution?: Record<string, number>;
  byAgent: {
    agentId: string;
    label: string;
    tier: string;
    missions: number;
    completed: number;
    blocked: number;
    errors?: number;
    tokens: number;
    costUsd?: number;
  }[];
}

export interface SystemEventRecord {
  eventId: string;
  tenantId: string;
  eventType: string;
  actorId: string;
  correlationId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}
