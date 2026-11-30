export const ALLOWED_RECAPTCHA_ACTIONS = [
  'LOGIN',
  'submit',
  'WEBHOOK_SIMULATE',
  'USER_ACTION',
] as const;

export type RecaptchaEnterpriseAction = (typeof ALLOWED_RECAPTCHA_ACTIONS)[number];

export interface CreateAssessmentPayload {
  event: {
    token: string;
    expectedAction: RecaptchaEnterpriseAction;
    siteKey: string;
  };
}

export interface GoogleAssessmentApiResponse {
  name?: string;
  tokenProperties?: {
    valid?: boolean;
    invalidReason?: string;
    hostname?: string;
    action?: string;
    createTime?: string;
  };
  riskAnalysis?: {
    score?: number;
    reasons?: string[];
  };
  event?: {
    token?: string;
    siteKey?: string;
    expectedAction?: string;
  };
}

export interface AssessmentEvaluation {
  allowed: boolean;
  valid: boolean;
  actionMatched: boolean;
  score: number | null;
  minScore: number;
  reasons: string[];
  invalidReason: string | null;
  action: string | null;
  hostname: string | null;
  assessmentName: string | null;
  message: string;
}

const GCP_PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const MAX_TOKEN_LENGTH = 4096;

export function isAllowedRecaptchaAction(value: unknown): value is RecaptchaEnterpriseAction {
  return (
    typeof value === 'string' &&
    (ALLOWED_RECAPTCHA_ACTIONS as readonly string[]).includes(value)
  );
}

export function normalizeMinScore(raw: unknown, fallback = 0.5): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(1, Number(parsed.toFixed(2))));
}

export function isValidRecaptchaTokenFormat(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.trim().length > 0 &&
    token.trim().length <= MAX_TOKEN_LENGTH
  );
}

export function buildAssessmentEndpointUrl(projectId: string): string {
  const normalized = projectId.trim();
  if (!GCP_PROJECT_ID_PATTERN.test(normalized)) {
    throw new Error('INVALID_GCP_PROJECT_ID');
  }
  return `https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(normalized)}/assessments`;
}

export function buildCreateAssessmentPayload(params: {
  token: string;
  expectedAction: RecaptchaEnterpriseAction;
  siteKey: string;
}): CreateAssessmentPayload {
  const token = params.token.trim();
  const siteKey = params.siteKey.trim();

  if (!isValidRecaptchaTokenFormat(token)) {
    throw new Error('INVALID_RECAPTCHA_TOKEN');
  }
  if (!siteKey) {
    throw new Error('MISSING_RECAPTCHA_SITE_KEY');
  }
  if (!isAllowedRecaptchaAction(params.expectedAction)) {
    throw new Error('INVALID_RECAPTCHA_ACTION');
  }

  return {
    event: {
      token,
      expectedAction: params.expectedAction,
      siteKey,
    },
  };
}

export function extractAssessmentId(fullResourceName: unknown): string | null {
  if (typeof fullResourceName !== 'string' || !fullResourceName.trim()) {
    return null;
  }
  const parts = fullResourceName.trim().split('/');
  const last = parts[parts.length - 1];
  return last ? last : null;
}

export function evaluateAssessmentResponse(
  response: GoogleAssessmentApiResponse,
  expectedAction: RecaptchaEnterpriseAction,
  minScore = 0.5
): AssessmentEvaluation {
  const threshold = normalizeMinScore(minScore, 0.5);
  const tokenProps = response.tokenProperties ?? {};
  const risk = response.riskAnalysis ?? {};
  const reasons = Array.isArray(risk.reasons) ? risk.reasons.map(String) : [];
  const score =
    typeof risk.score === 'number' && Number.isFinite(risk.score)
      ? Math.max(0, Math.min(1, Number(risk.score.toFixed(3))))
      : null;
  const action = typeof tokenProps.action === 'string' ? tokenProps.action : null;
  const hostname = typeof tokenProps.hostname === 'string' ? tokenProps.hostname : null;
  const assessmentName = extractAssessmentId(response.name);

  if (tokenProps.valid !== true) {
    const invalidReason =
      typeof tokenProps.invalidReason === 'string' && tokenProps.invalidReason.trim()
        ? tokenProps.invalidReason.trim()
        : 'INVALID_TOKEN';
    return {
      allowed: false,
      valid: false,
      actionMatched: false,
      score,
      minScore: threshold,
      reasons,
      invalidReason,
      action,
      hostname,
      assessmentName,
      message: `El token de reCAPTCHA Enterprise no es válido (${invalidReason}).`,
    };
  }

  if (action !== expectedAction) {
    return {
      allowed: false,
      valid: true,
      actionMatched: false,
      score,
      minScore: threshold,
      reasons,
      invalidReason: 'ACTION_MISMATCH',
      action,
      hostname,
      assessmentName,
      message: `La acción del token (${action ?? 'desconocida'}) no coincide con la acción esperada (${expectedAction}).`,
    };
  }

  if (score === null || score < threshold) {
    return {
      allowed: false,
      valid: true,
      actionMatched: true,
      score,
      minScore: threshold,
      reasons,
      invalidReason: 'LOW_SCORE',
      action,
      hostname,
      assessmentName,
      message: `La puntuación de riesgo (${score ?? 0}) está por debajo del umbral mínimo (${threshold}).`,
    };
  }

  return {
    allowed: true,
    valid: true,
    actionMatched: true,
    score,
    minScore: threshold,
    reasons,
    invalidReason: null,
    action,
    hostname,
    assessmentName,
    message: `Evaluación reCAPTCHA Enterprise aprobada (score ${score}).`,
  };
}

export interface GoogleLegacySiteVerifyResponse {
  success?: boolean;
  score?: number;
  action?: string;
  challenge_ts?: string;
  hostname?: string;
  'error-codes'?: string[];
}

export function evaluateLegacySiteVerifyResponse(
  response: GoogleLegacySiteVerifyResponse,
  expectedAction: RecaptchaEnterpriseAction,
  minScore = 0.5
): AssessmentEvaluation {
  const threshold = normalizeMinScore(minScore, 0.5);
  const errorCodes = Array.isArray(response['error-codes'])
    ? response['error-codes'].map(String)
    : [];
  const score =
    typeof response.score === 'number' && Number.isFinite(response.score)
      ? Math.max(0, Math.min(1, Number(response.score.toFixed(3))))
      : null;
  const action = typeof response.action === 'string' ? response.action : null;
  const hostname = typeof response.hostname === 'string' ? response.hostname : null;

  if (response.success !== true) {
    const invalidReason = errorCodes[0] || 'INVALID_TOKEN';
    return {
      allowed: false,
      valid: false,
      actionMatched: false,
      score,
      minScore: threshold,
      reasons: errorCodes,
      invalidReason,
      action,
      hostname,
      assessmentName: null,
      message: `La verificación de reCAPTCHA falló (${invalidReason}).`,
    };
  }

  if (action !== null && action !== expectedAction) {
    return {
      allowed: false,
      valid: true,
      actionMatched: false,
      score,
      minScore: threshold,
      reasons: errorCodes,
      invalidReason: 'ACTION_MISMATCH',
      action,
      hostname,
      assessmentName: null,
      message: `La acción del token (${action}) no coincide con la acción esperada (${expectedAction}).`,
    };
  }

  if (score !== null && score < threshold) {
    return {
      allowed: false,
      valid: true,
      actionMatched: true,
      score,
      minScore: threshold,
      reasons: errorCodes,
      invalidReason: 'LOW_SCORE',
      action,
      hostname,
      assessmentName: null,
      message: `La puntuación de riesgo (${score}) está por debajo del umbral mínimo (${threshold}).`,
    };
  }

  return {
    allowed: true,
    valid: true,
    actionMatched: true,
    score,
    minScore: threshold,
    reasons: errorCodes,
    invalidReason: null,
    action,
    hostname,
    assessmentName: null,
    message:
      score !== null
        ? `Verificación reCAPTCHA aprobada (score ${score}).`
        : 'Verificación reCAPTCHA aprobada.',
  };
}
