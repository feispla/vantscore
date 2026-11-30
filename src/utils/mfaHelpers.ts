export function normalizeTotpCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function isValidTotpCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

export function formatTotpSecretKey(secretKey: string): string {
  const cleaned = secretKey.replace(/\s+/g, '').toUpperCase();
  const chunks: string[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    chunks.push(cleaned.slice(i, i + 4));
  }
  return chunks.join(' ');
}

export function isMultiFactorAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return (error as { code?: unknown }).code === 'auth/multi-factor-auth-required';
}

export function mapFirebaseMfaError(error: unknown): string {
  const code =
    error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';

  switch (code) {
    case 'auth/invalid-verification-code':
      return 'El código de 6 dígitos es inválido o expiró. Espera al siguiente código en tu app autenticadora e inténtalo de nuevo.';
    case 'auth/requires-recent-login':
      return 'Por seguridad, cierra sesión y vuelve a iniciar con Google antes de activar o quitar el segundo factor (MFA).';
    case 'auth/unverified-email':
      return 'Tu cuenta necesita tener el correo electrónico verificado para habilitar la autenticación multifactor (MFA).';
    case 'auth/operation-not-allowed':
      return 'MFA con TOTP todavía no está habilitado en Firebase Console (Authentication → Configuración → Autenticación multifactor → TOTP).';
    case 'auth/second-factor-already-in-use':
      return 'Este segundo factor ya está registrado en tu cuenta.';
    case 'auth/maximum-second-factor-count-exceeded':
      return 'Alcanzaste el límite máximo de segundos factores permitidos en esta cuenta.';
    case 'auth/totp-challenge-timeout':
      return 'La sesión de verificación expiró. Vuelve a iniciar sesión con Google para generar un nuevo desafío.';
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'No se pudo completar la operación de autenticación multifactor (MFA).';
  }
}
