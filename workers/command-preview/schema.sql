-- VANTS.AI.CC Command Preview — Complete Isolated D1 Schema (20 operational tables)
-- Database: vants-gateway-preview-db (100% isolated from production vants-gateway-db)

CREATE TABLE IF NOT EXISTS preview_organizations (
  organization_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  env TEXT NOT NULL DEFAULT 'preview',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_users_roles (
  user_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  login TEXT NOT NULL,
  role TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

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

CREATE TABLE IF NOT EXISTS preview_agent_config_versions (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  model TEXT NOT NULL,
  instructions TEXT NOT NULL,
  tools_json TEXT NOT NULL,
  status TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  changed_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_agent_versions ON preview_agent_config_versions(agent_id, version DESC);

CREATE TABLE IF NOT EXISTS preview_agent_tools (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  policy_tier TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_governance_settings (
  tenant_id TEXT PRIMARY KEY,
  daily_budget_usd REAL NOT NULL DEFAULT 5.0,
  max_tokens_per_mission INTEGER NOT NULL DEFAULT 12000,
  rate_limit_rpm INTEGER NOT NULL DEFAULT 60,
  approval_mode TEXT NOT NULL DEFAULT 'hitl',
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
  updated_by TEXT NOT NULL,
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
  deliverable TEXT,
  artifact_key TEXT,
  assigned_agents_json TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  approvals_pending INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_usd REAL NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  retries_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  confidence_score INTEGER NOT NULL DEFAULT 0,
  policy_tier TEXT NOT NULL DEFAULT 'A1',
  policy_verdict TEXT NOT NULL DEFAULT 'approved_auto',
  trace_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_missions_tenant ON preview_missions(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS preview_mission_steps (
  id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  depends_on_json TEXT NOT NULL,
  policy_tier TEXT NOT NULL,
  status TEXT NOT NULL,
  retries INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_steps_mission ON preview_mission_steps(mission_id);

CREATE TABLE IF NOT EXISTS preview_mission_runs (
  run_id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  status TEXT NOT NULL,
  retries INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_agent_messages (
  message_id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_agent_msgs_mission ON preview_agent_messages(mission_id, created_at ASC);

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
  schedule_cron TEXT,
  max_retries INTEGER NOT NULL DEFAULT 2,
  notify_on_failure INTEGER NOT NULL DEFAULT 1,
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

CREATE TABLE IF NOT EXISTS preview_integrations (
  integration_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  status TEXT NOT NULL,
  last_event_at TEXT,
  error_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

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

CREATE TABLE IF NOT EXISTS preview_event_dedup (
  event_key TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS preview_dead_letter_events (
  dlq_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  error_reason TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'failed',
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_preview_dlq_tenant ON preview_dead_letter_events(tenant_id, created_at DESC);
