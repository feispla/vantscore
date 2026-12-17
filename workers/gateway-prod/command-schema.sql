-- VANTS.AI.CC Command Center — Additive Production D1 Tables on vants-gateway-db
-- ZERO alterations to existing gateway_* tables (gateway_missions, gateway_approvals, gateway_tool_audit, etc.)

CREATE TABLE IF NOT EXISTS cmd_agent_configs (
  agent_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active',
  enabled INTEGER NOT NULL DEFAULT 1,
  model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
  instructions TEXT NOT NULL,
  tools_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cmd_agent_config_versions (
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
CREATE INDEX IF NOT EXISTS idx_cmd_agent_versions ON cmd_agent_config_versions(agent_id, version DESC);

CREATE TABLE IF NOT EXISTS cmd_governance_settings (
  tenant_id TEXT PRIMARY KEY,
  daily_budget_usd REAL NOT NULL DEFAULT 10.0,
  max_tokens_per_mission INTEGER NOT NULL DEFAULT 16000,
  rate_limit_rpm INTEGER NOT NULL DEFAULT 90,
  approval_mode TEXT NOT NULL DEFAULT 'auto_judge',
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cmd_mission_meta (
  mission_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  steps_json TEXT NOT NULL DEFAULT '[]',
  deliverable TEXT,
  artifact_key TEXT,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  total_cost_usd REAL NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  retries_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  confidence_score INTEGER NOT NULL DEFAULT 92,
  policy_tier TEXT NOT NULL DEFAULT 'A1',
  policy_verdict TEXT NOT NULL DEFAULT 'approved_auto',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cmd_agent_messages (
  message_id TEXT PRIMARY KEY,
  mission_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  kind TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cmd_agent_msgs_mission ON cmd_agent_messages(mission_id, created_at ASC);

CREATE TABLE IF NOT EXISTS cmd_workflows (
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

CREATE TABLE IF NOT EXISTS cmd_workflow_runs (
  run_id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  triggered_by TEXT NOT NULL,
  status TEXT NOT NULL,
  steps_executed INTEGER NOT NULL DEFAULT 0,
  dry_run INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cmd_wf_runs ON cmd_workflow_runs(tenant_id, started_at DESC);

CREATE TABLE IF NOT EXISTS cmd_memory_entries (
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
CREATE INDEX IF NOT EXISTS idx_cmd_memory_tenant ON cmd_memory_entries(tenant_id, category, updated_at DESC);

CREATE TABLE IF NOT EXISTS cmd_integrations (
  integration_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  status TEXT NOT NULL,
  last_event_at TEXT,
  error_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cmd_system_events (
  event_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cmd_events_tenant ON cmd_system_events(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cmd_dead_letter_events (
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
CREATE INDEX IF NOT EXISTS idx_cmd_dlq_tenant ON cmd_dead_letter_events(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cmd_revoked_sessions (
  rev_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  target TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
