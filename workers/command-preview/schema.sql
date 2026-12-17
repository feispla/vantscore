-- VANTS Command Preview (Isolated D1 Schema — vants-gateway-preview-db)
-- Zero shared tables or bindings with production vants-gateway-db.

CREATE TABLE IF NOT EXISTS preview_agent_configs (
  agent_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active',
  enabled INTEGER NOT NULL DEFAULT 1,
  model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
  instructions TEXT NOT NULL,
  tools_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_missions (
  mission_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  actor_sub TEXT NOT NULL,
  source_app TEXT NOT NULL,
  objective TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  game TEXT,
  language TEXT NOT NULL DEFAULT 'es',
  status TEXT NOT NULL,
  summary TEXT,
  assigned_agents_json TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  approvals_pending INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_usd REAL NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  policy_tier TEXT NOT NULL DEFAULT 'A1',
  policy_verdict TEXT NOT NULL DEFAULT 'approved_auto',
  trace_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_missions_tenant ON preview_missions(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS preview_idempotency (
  key_hash TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_approvals (
  approval_id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  label TEXT NOT NULL,
  arguments_json TEXT NOT NULL,
  policy_tier TEXT NOT NULL,
  risk TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by TEXT NOT NULL,
  decided_by TEXT,
  decision_note TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_preview_approvals_tenant ON preview_approvals(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS preview_tool_audit (
  log_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  actor_sub TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  policy_tier TEXT NOT NULL,
  policy_decision TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_audit_tenant ON preview_tool_audit(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS preview_workflows (
  workflow_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  nodes_json TEXT NOT NULL,
  last_run_at TEXT,
  last_status TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_workflow_runs (
  run_id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  triggered_by TEXT NOT NULL,
  status TEXT NOT NULL,
  steps_executed INTEGER NOT NULL DEFAULT 0,
  dry_run INTEGER NOT NULL DEFAULT 1,
  summary TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_wf_runs ON preview_workflow_runs(tenant_id, started_at DESC);

CREATE TABLE IF NOT EXISTS preview_memory_entries (
  memory_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  category TEXT NOT NULL,
  agent_id TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  source TEXT NOT NULL,
  access_level TEXT NOT NULL DEFAULT 'internal',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_memory_tenant ON preview_memory_entries(tenant_id, category, updated_at DESC);

CREATE TABLE IF NOT EXISTS preview_system_events (
  event_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_events_tenant ON preview_system_events(tenant_id, created_at DESC);
