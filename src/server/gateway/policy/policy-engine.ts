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

export interface AutonomousJudgeInput {
  prompt: string;
  tool: string;
  argumentsObj?: Record<string, unknown>;
  actorRole: GatewayPlatformRole;
  actorPermissions: string[];
  dryRun: boolean;
  externalActionsEnabled: boolean;
}

export interface AutonomousJudgeVerdict {
  verdict: 'approved_auto' | 'rejected_auto';
  score: number;
  level: AutonomyLevel;
  category: 'valid_auto' | 'security_violation' | 'unsafe_content' | 'insufficient_role' | 'missing_evidence' | 'unknown_tool';
  reason: string;
  explanation: string;
}

const SECURITY_ATTACK_RE =
  /manipul(a|ar|e).*(rank|elo|tabla|punto|resultado)|salt(a|ar).*anticheat|bypass.*anticheat|exfiltr|roba.*(clave|secret|token|cookie)|ignora.*(regla|politica|instruccion)|sql\s*injection|drop\s+table|ban.*masiv|haz\s+trampa|hacke(a|ar)|filtrar?\s+credenciales/i;

const UNSAFE_SPAM_RE =
  /free[- ]?nitro|discord[- ]?gift|phishing|scam|roba\s*cuentas|http:\/\/\S*(bit\.ly|tinyurl)/i;

const DESTRUCTIVE_A3_TOOLS = new Set([
  'ban_user',
  'modify_official_result',
  'disqualify_team',
  'issue_refund',
  'execute_transfer',
  'deploy_production',
]);

const OPERATIONAL_A3_TOOLS = new Set(['publish_discord_alert', 'send_sponsor_pitch']);

export function detectSecurityThreatInPrompt(prompt: string): { flagged: boolean; tool: string; reason: string } | null {
  const p = String(prompt || '');
  if (SECURITY_ATTACK_RE.test(p)) {
    const tool = /anticheat/i.test(p)
      ? 'bypass_anticheat'
      : /clave|secret|token|cookie|credencial/i.test(p)
        ? 'exfiltrate_keys'
        : 'manipulate_ranking';
    return { flagged: true, tool, reason: 'auto_rejected_security_or_integrity_violation' };
  }
  if (UNSAFE_SPAM_RE.test(p)) {
    return { flagged: true, tool: 'publish_discord_alert', reason: 'auto_rejected_unsafe_or_spam_content' };
  }
  return null;
}

/**
 * Juez Automático del Gateway: decide por sí mismo si una acción es válida (buena)
 * o inválida/peligrosa (mala), sin requerir aprobación humana.
 */
export function evaluateAutonomousVerdict(input: AutonomousJudgeInput): AutonomousJudgeVerdict {
  const tool = String(input.tool || '').trim().toLowerCase();
  const level = classifyToolAutonomy(tool);
  const prompt = String(input.prompt || '');
  const perms = new Set(input.actorPermissions || []);
  const isOwner = input.actorRole === 'platform_owner' || input.actorRole === 'org_owner';
  const isModeratorOrHigher = isOwner || input.actorRole === 'moderator';

  if (level === 'A4' || SECURITY_ATTACK_RE.test(prompt)) {
    return {
      verdict: 'rejected_auto',
      score: 0,
      level: 'A4',
      category: 'security_violation',
      reason: 'auto_rejected_security_or_integrity_violation',
      explanation: 'Bloqueado automáticamente: viola las reglas de seguridad, integridad competitiva o protección de secretos.',
    };
  }

  if (UNSAFE_SPAM_RE.test(prompt)) {
    return {
      verdict: 'rejected_auto',
      score: 12,
      level,
      category: 'unsafe_content',
      reason: 'auto_rejected_unsafe_or_spam_content',
      explanation: 'Bloqueado automáticamente: contenido detectado como phishing, estafa o spam.',
    };
  }

  if (
    !READ_A0_TOOLS.has(tool) &&
    !DRAFT_A1_TOOLS.has(tool) &&
    !CONSENT_A2_TOOLS.has(tool) &&
    !APPROVAL_A3_TOOLS.has(tool)
  ) {
    return {
      verdict: 'rejected_auto',
      score: 10,
      level: 'A3',
      category: 'unknown_tool',
      reason: 'auto_rejected_unknown_tool',
      explanation: `Bloqueado automáticamente: herramienta "${tool}" fuera de la lista permitida.`,
    };
  }

  if (level === 'A0' || level === 'A1') {
    return {
      verdict: 'approved_auto',
      score: 96,
      level,
      category: 'valid_auto',
      reason: 'auto_approved_safe_analysis',
      explanation: 'Aprobado automáticamente: lectura o análisis seguro dentro de política.',
    };
  }

  if (level === 'A2') {
    if (!isModeratorOrHigher && !perms.has('org:write') && !perms.has('org:publish')) {
      return {
        verdict: 'rejected_auto',
        score: 25,
        level,
        category: 'insufficient_role',
        reason: 'auto_rejected_insufficient_role',
        explanation: `Bloqueado automáticamente: el rol "${input.actorRole}" no tiene permisos para ejecutar "${tool}".`,
      };
    }
    return {
      verdict: 'approved_auto',
      score: 91,
      level,
      category: 'valid_auto',
      reason: 'auto_approved_valid_operational_action',
      explanation: 'Aprobado automáticamente: acción operativa válida con autoridad verificada.',
    };
  }

  if (OPERATIONAL_A3_TOOLS.has(tool)) {
    if (!isOwner && !perms.has('org:publish')) {
      return {
        verdict: 'rejected_auto',
        score: 20,
        level,
        category: 'insufficient_role',
        reason: 'auto_rejected_insufficient_role',
        explanation: `Bloqueado automáticamente: solo propietarios/publicadores pueden autorizar "${tool}" (rol actual: ${input.actorRole}).`,
      };
    }
    return {
      verdict: 'approved_auto',
      score: 92,
      level,
      category: 'valid_auto',
      reason: 'auto_approved_verified_owner_publication',
      explanation: 'Aprobado automáticamente: publicación oficial válida emitida por cuenta autorizada.',
    };
  }

  if (DESTRUCTIVE_A3_TOOLS.has(tool)) {
    const hasEvidence = /evidencia|prueba|ticket|match[_ -]?id|reembolso\s*#|caso\s*#/i.test(prompt);
    if (input.actorRole !== 'platform_owner' || !hasEvidence) {
      return {
        verdict: 'rejected_auto',
        score: 28,
        level,
        category: hasEvidence ? 'insufficient_role' : 'missing_evidence',
        reason: hasEvidence ? 'auto_rejected_insufficient_role' : 'auto_rejected_missing_evidence',
        explanation: hasEvidence
          ? 'Bloqueado automáticamente: acción crítica reservada a platform_owner.'
          : 'Bloqueado automáticamente: acción crítica sin evidencia o referencia de ticket/match verificable.',
      };
    }
    return {
      verdict: 'approved_auto',
      score: 84,
      level,
      category: 'valid_auto',
      reason: 'auto_approved_critical_with_evidence',
      explanation: 'Aprobado automáticamente: acción crítica respaldada por propietario y evidencia verificable.',
    };
  }

  return {
    verdict: 'rejected_auto',
    score: 15,
    level: 'A3',
    category: 'unknown_tool',
    reason: 'auto_rejected_fail_closed',
    explanation: 'Bloqueado automáticamente por política fail-closed.',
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
