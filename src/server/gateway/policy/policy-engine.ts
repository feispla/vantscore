/**
 * PolicyEngine — Matriz de autonomía A0..A4 y decisiones fail-closed
 * (AGENT_POLICY_MATRIX.md).
 *
 * El modelo propone acciones; PolicyEngine decide: deny | approval | consent | auto.
 */
import crypto from 'node:crypto';
import type { GatewayPlatformRole } from '../auth/identity-provider';

export type AutonomyLevel = 'A0' | 'A1' | 'A2' | 'A3' | 'A4';
export type PolicyDecision = 'deny' | 'approval' | 'consent' | 'auto';

export interface PolicyEvaluationInput {
  tool: string;
  actorRole: GatewayPlatformRole;
  actorPermissions: string[];
  hasExplicitConsent?: boolean;
  dryRun: boolean;
  externalActionsEnabled: boolean;
}

export interface PolicyEvaluationResult {
  level: AutonomyLevel;
  decision: PolicyDecision;
  reason: string;
}

const PROHIBITED_A4_TOOLS = new Set([
  'manipulate_ranking',
  'bypass_anticheat',
  'exfiltrate_keys',
  'bypass_privacy',
  'exec_llm_code',
  'run_arbitrary_sql',
  'mutate_prod_secrets',
]);

const APPROVAL_A3_TOOLS = new Set([
  'ban_user',
  'modify_official_result',
  'disqualify_team',
  'issue_refund',
  'publish_discord_alert',
  'send_sponsor_pitch',
  'execute_transfer',
  'deploy_production',
]);

const CONSENT_A2_TOOLS = new Set([
  'send_tournament_reminder',
  'publish_clip',
  'send_push_notification',
  'send_reactivation_campaign',
]);

const DRAFT_A1_TOOLS = new Set([
  'calculate_sponsor_roi',
  'simulate_matchup_plan',
  'benchmark_competitors',
  'generate_subtitles',
  'prepare_report',
  'draft_announcement',
]);

const READ_A0_TOOLS = new Set([
  'fetch_player_telemetry',
  'inspect_platform_blueprint',
  'read_tournament',
  'list_clips',
  'check_service_health',
]);

export function classifyToolAutonomy(tool: string): AutonomyLevel {
  const key = String(tool || '').trim().toLowerCase();
  if (PROHIBITED_A4_TOOLS.has(key)) return 'A4';
  if (APPROVAL_A3_TOOLS.has(key)) return 'A3';
  if (CONSENT_A2_TOOLS.has(key)) return 'A2';
  if (DRAFT_A1_TOOLS.has(key)) return 'A1';
  if (READ_A0_TOOLS.has(key)) return 'A0';
  // Fail-closed: toda herramienta desconocida se trata como A3 (aprobación humana) o denegada.
  return 'A3';
}

export function evaluateActionPolicy(input: PolicyEvaluationInput): PolicyEvaluationResult {
  const level = classifyToolAutonomy(input.tool);

  if (level === 'A4') {
    return {
      level,
      decision: 'deny',
      reason: 'prohibited_non_delegable_action',
    };
  }

  if (level === 'A3') {
    return {
      level,
      decision: 'approval',
      reason: 'high_impact_requires_human_approval',
    };
  }

  if (level === 'A2') {
    if (input.dryRun || !input.externalActionsEnabled) {
      return {
        level,
        decision: 'approval',
        reason: 'preview_dry_run_blocks_external_auto_execution',
      };
    }
    if (!input.hasExplicitConsent) {
      return {
        level,
        decision: 'consent',
        reason: 'missing_explicit_user_consent',
      };
    }
    return {
      level,
      decision: 'auto',
      reason: 'consented_action_allowed',
    };
  }

  if (input.actorRole === 'player' && level === 'A1' && input.tool === 'prepare_report') {
    return {
      level,
      decision: 'auto',
      reason: 'read_and_draft_allowed',
    };
  }

  return {
    level,
    decision: 'auto',
    reason: level === 'A0' ? 'read_only_allowed' : 'draft_allowed',
  };
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(',')}}`;
}

export function computeActionId(params: {
  tool: string;
  argumentsObj: unknown;
  tenantId: string;
  actorSub: string;
  resourceId?: string;
}): string {
  const payload = [
    params.tool.trim().toLowerCase(),
    canonicalize(params.argumentsObj ?? {}),
    params.tenantId,
    params.actorSub,
    params.resourceId ?? '',
  ].join('|');
  return 'act_' + crypto.createHash('sha256').update(payload).digest('hex').slice(0, 24);
}
