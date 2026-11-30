import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssessmentEndpointUrl,
  buildCreateAssessmentPayload,
  evaluateAssessmentResponse,
  evaluateLegacySiteVerifyResponse,
  isAllowedRecaptchaAction,
  normalizeMinScore,
} from './recaptchaEnterprise';

const PROJECT_ID = 'semiotic-ion-508913-r1';
const SITE_KEY = '6Le2njQuAAAAAAM1BMEsvi15xBj0d_rTpGuSEAsL';

test('buildAssessmentEndpointUrl validates GCP project ID and constructs official REST URL', () => {
  assert.equal(
    buildAssessmentEndpointUrl(PROJECT_ID),
    'https://recaptchaenterprise.googleapis.com/v1/projects/semiotic-ion-508913-r1/assessments'
  );
  assert.throws(() => buildAssessmentEndpointUrl('../other-project'), /INVALID_GCP_PROJECT_ID/);
  assert.throws(() => buildAssessmentEndpointUrl('https://evil.test'), /INVALID_GCP_PROJECT_ID/);
});

test('buildCreateAssessmentPayload outputs exact Google CreateAssessment JSON contract', () => {
  const payload = buildCreateAssessmentPayload({
    token: 'sample-token-123',
    expectedAction: 'LOGIN',
    siteKey: SITE_KEY,
  });

  assert.deepEqual(payload, {
    event: {
      token: 'sample-token-123',
      expectedAction: 'LOGIN',
      siteKey: SITE_KEY,
    },
  });

  assert.throws(
    () =>
      buildCreateAssessmentPayload({
        token: '   ',
        expectedAction: 'LOGIN',
        siteKey: SITE_KEY,
      }),
    /INVALID_RECAPTCHA_TOKEN/
  );
});

test('isAllowedRecaptchaAction enforces strict action allowlist', () => {
  assert.equal(isAllowedRecaptchaAction('LOGIN'), true);
  assert.equal(isAllowedRecaptchaAction('submit'), true);
  assert.equal(isAllowedRecaptchaAction('WEBHOOK_SIMULATE'), true);
  assert.equal(isAllowedRecaptchaAction('USER_ACTION'), true);
  assert.equal(isAllowedRecaptchaAction('DROP_TABLE'), false);
  assert.equal(isAllowedRecaptchaAction(null), false);
});

test('evaluateAssessmentResponse rejects invalid tokens and preserves invalidReason', () => {
  const verdict = evaluateAssessmentResponse(
    {
      tokenProperties: {
        valid: false,
        invalidReason: 'EXPIRED',
        action: 'LOGIN',
      },
      riskAnalysis: { score: 0.9, reasons: [] },
    },
    'LOGIN'
  );

  assert.equal(verdict.allowed, false);
  assert.equal(verdict.valid, false);
  assert.equal(verdict.invalidReason, 'EXPIRED');
});

test('evaluateAssessmentResponse rejects mismatched action', () => {
  const verdict = evaluateAssessmentResponse(
    {
      tokenProperties: {
        valid: true,
        action: 'submit',
        hostname: 'localhost',
      },
      riskAnalysis: { score: 0.9, reasons: [] },
    },
    'LOGIN'
  );

  assert.equal(verdict.allowed, false);
  assert.equal(verdict.valid, true);
  assert.equal(verdict.actionMatched, false);
  assert.equal(verdict.invalidReason, 'ACTION_MISMATCH');
});

test('evaluateAssessmentResponse rejects scores below threshold and accepts scores at or above threshold', () => {
  const lowScore = evaluateAssessmentResponse(
    {
      tokenProperties: { valid: true, action: 'submit', hostname: 'ais-dev.run.app' },
      riskAnalysis: { score: 0.2, reasons: ['AUTOMATION'] },
    },
    'submit',
    0.5
  );
  assert.equal(lowScore.allowed, false);
  assert.equal(lowScore.invalidReason, 'LOW_SCORE');
  assert.deepEqual(lowScore.reasons, ['AUTOMATION']);

  const passing = evaluateAssessmentResponse(
    {
      name: 'projects/semiotic-ion-508913-r1/assessments/abc123def456',
      tokenProperties: { valid: true, action: 'submit', hostname: 'ais-dev.run.app' },
      riskAnalysis: { score: 0.5, reasons: [] },
    },
    'submit',
    0.5
  );
  assert.equal(passing.allowed, true);
  assert.equal(passing.score, 0.5);
  assert.equal(passing.invalidReason, null);
  assert.equal(passing.assessmentName, 'abc123def456');
});

test('normalizeMinScore clamps bounds safely', () => {
  assert.equal(normalizeMinScore('0.7'), 0.7);
  assert.equal(normalizeMinScore('1.5'), 1);
  assert.equal(normalizeMinScore('-0.2'), 0);
  assert.equal(normalizeMinScore('invalid', 0.5), 0.5);
});

test('evaluateLegacySiteVerifyResponse validates success, action, and score', () => {
  const failed = evaluateLegacySiteVerifyResponse(
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
    'submit'
  );
  assert.equal(failed.allowed, false);
  assert.equal(failed.invalidReason, 'timeout-or-duplicate');

  const wrongAction = evaluateLegacySiteVerifyResponse(
    { success: true, action: 'LOGIN', score: 0.9 },
    'submit'
  );
  assert.equal(wrongAction.allowed, false);
  assert.equal(wrongAction.invalidReason, 'ACTION_MISMATCH');

  const lowScore = evaluateLegacySiteVerifyResponse(
    { success: true, action: 'submit', score: 0.3 },
    'submit',
    0.5
  );
  assert.equal(lowScore.allowed, false);
  assert.equal(lowScore.invalidReason, 'LOW_SCORE');

  const ok = evaluateLegacySiteVerifyResponse(
    { success: true, action: 'submit', score: 0.85, hostname: 'ais-dev.run.app' },
    'submit',
    0.5
  );
  assert.equal(ok.allowed, true);
  assert.equal(ok.score, 0.85);
});
