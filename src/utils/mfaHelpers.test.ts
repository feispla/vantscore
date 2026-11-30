import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTotpSecretKey,
  isMultiFactorAuthError,
  isValidTotpCode,
  mapFirebaseMfaError,
  normalizeTotpCode,
} from './mfaHelpers';

test('normalizeTotpCode strips non-digits and enforces 6-digit max length', () => {
  assert.equal(normalizeTotpCode(' 123-456 '), '123456');
  assert.equal(normalizeTotpCode('12ab3456789'), '123456');
  assert.equal(normalizeTotpCode(''), '');
});

test('isValidTotpCode accepts only exact 6-digit numeric codes', () => {
  assert.equal(isValidTotpCode('048291'), true);
  assert.equal(isValidTotpCode('12345'), false);
  assert.equal(isValidTotpCode('1234567'), false);
  assert.equal(isValidTotpCode('12a456'), false);
});

test('formatTotpSecretKey groups Base32 secret in readable 4-character blocks', () => {
  assert.equal(formatTotpSecretKey('jbswy3dpehpk3pxp'), 'JBSW Y3DP EHPK 3PXP');
  assert.equal(formatTotpSecretKey('ABCD EFGH IJKL'), 'ABCD EFGH IJKL');
});

test('isMultiFactorAuthError identifies auth/multi-factor-auth-required safely', () => {
  assert.equal(isMultiFactorAuthError({ code: 'auth/multi-factor-auth-required' }), true);
  assert.equal(isMultiFactorAuthError({ code: 'auth/popup-closed-by-user' }), false);
  assert.equal(isMultiFactorAuthError(null), false);
});

test('mapFirebaseMfaError maps Firebase Auth MFA codes to clear Spanish guidance', () => {
  assert.match(
    mapFirebaseMfaError({ code: 'auth/operation-not-allowed' }),
    /TOTP.*Firebase Console/i
  );
  assert.match(
    mapFirebaseMfaError({ code: 'auth/invalid-verification-code' }),
    /6 dígitos/i
  );
  assert.match(
    mapFirebaseMfaError({ code: 'auth/requires-recent-login' }),
    /vuelve a iniciar/i
  );
});
