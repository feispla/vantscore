import { useState, type FormEvent } from 'react';
import {
  multiFactor,
  TotpMultiFactorGenerator,
  type MultiFactorInfo,
  type TotpSecret,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  LogIn,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  formatTotpSecretKey,
  isValidTotpCode,
  mapFirebaseMfaError,
  normalizeTotpCode,
} from '../../utils/mfaHelpers';

interface VantsMfaPanelProps {
  firebaseUser: User | null;
  projectId: string;
  onRequestSignIn: () => void;
}

export function VantsMfaPanel({
  firebaseUser,
  projectId,
  onRequestSignIn,
}: VantsMfaPanelProps) {
  const [enrolledFactors, setEnrolledFactors] = useState<MultiFactorInfo[]>(() =>
    firebaseUser ? [...multiFactor(firebaseUser).enrolledFactors] : []
  );
  const [pendingSecret, setPendingSecret] = useState<TotpSecret | null>(null);
  const [pendingUri, setPendingUri] = useState<string>('');
  const [displayName, setDisplayName] = useState('Google Authenticator');
  const [verificationCode, setVerificationCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmUnenrollUid, setConfirmUnenrollUid] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'secret' | 'uri' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const liveFactors = firebaseUser
    ? [...multiFactor(firebaseUser).enrolledFactors]
    : enrolledFactors;

  async function handleStartEnrollment() {
    if (!firebaseUser) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const mfaUser = multiFactor(firebaseUser);
      const session = await mfaUser.getSession();
      const secret = await TotpMultiFactorGenerator.generateSecret(session);
      const accountName = firebaseUser.email ?? firebaseUser.uid;
      const uri = secret.generateQrCodeUrl(accountName, 'VANTS Core');
      setPendingSecret(secret);
      setPendingUri(uri);
      setVerificationCode('');
    } catch (err) {
      setErrorMessage(mapFirebaseMfaError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFinalizeEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!firebaseUser || !pendingSecret) return;

    const cleanCode = normalizeTotpCode(verificationCode);
    if (!isValidTotpCode(cleanCode)) {
      setErrorMessage('Ingresa el código numérico exacto de 6 dígitos generado por tu app.');
      return;
    }

    setBusy(true);
    setErrorMessage(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForEnrollment(pendingSecret, cleanCode);
      const safeLabel = displayName.trim().slice(0, 48) || 'Google Authenticator';
      await multiFactor(firebaseUser).enroll(assertion, safeLabel);
      setEnrolledFactors([...multiFactor(firebaseUser).enrolledFactors]);
      setPendingSecret(null);
      setPendingUri('');
      setVerificationCode('');
      setStatusMessage(
        'Autenticación multifactor (TOTP) activada. Tu cuenta Web y Android ahora requieren código de 6 dígitos al iniciar sesión.'
      );
    } catch (err) {
      setErrorMessage(mapFirebaseMfaError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleUnenroll(factor: MultiFactorInfo) {
    if (!firebaseUser) return;
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await multiFactor(firebaseUser).unenroll(factor);
      setEnrolledFactors([...multiFactor(firebaseUser).enrolledFactors]);
      setConfirmUnenrollUid(null);
      setStatusMessage(`Segundo factor "${factor.displayName ?? factor.factorId}" eliminado.`);
    } catch (err) {
      setErrorMessage(mapFirebaseMfaError(err));
    } finally {
      setBusy(false);
    }
  }

  function handleCancelEnrollment() {
    setPendingSecret(null);
    setPendingUri('');
    setVerificationCode('');
    setErrorMessage(null);
  }

  async function handleCopy(text: string, target: 'secret' | 'uri') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(target);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setErrorMessage('No se pudo copiar automáticamente; selecciona y copia el texto manualmente.');
    }
  }

  return (
    <section
      aria-labelledby="mfa-heading"
      className="rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="mfa-heading" className="text-base font-semibold text-zinc-100 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
            <span>Autenticación Multifactor (MFA · TOTP sin cobro SMS)</span>
          </h2>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            Protege las cuentas de coaches, directores y administradores en Web y Android con una app
            autenticadora (Google Authenticator, Authy o 1Password). Compatible 1:1 con Firebase
            Identity Platform en <span className="font-mono text-zinc-200">{projectId}</span>.
          </p>
        </div>

        <span
          className={`text-xs font-mono uppercase whitespace-nowrap ${
            liveFactors.length > 0 ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          {liveFactors.length > 0
            ? `${liveFactors.length} factor(es) activo(s)`
            : 'Sin 2FA registrado'}
        </span>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="rounded-md border border-emerald-900/70 bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-200 flex items-start gap-2"
        >
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-red-900/70 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {!firebaseUser ? (
        <div className="rounded-md border border-zinc-800 bg-[#09090B] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-zinc-300 leading-relaxed max-w-xl">
            Inicia sesión con Google para inscribir tu app autenticadora TOTP o gestionar los
            segundos factores compartidos entre Web y tu app Android.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="inline-flex items-center gap-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Conectar Google para configurar 2FA</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Enrolled factors list */}
          {liveFactors.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-mono text-zinc-500 uppercase">
                Factores inscritos en {firebaseUser.email ?? 'tu cuenta'}
              </div>
              <ul className="divide-y divide-zinc-800 rounded-md border border-zinc-800 bg-[#09090B]">
                {liveFactors.map((factor) => (
                  <li
                    key={factor.uid}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-zinc-100">
                        {factor.displayName || 'App autenticadora TOTP'}
                      </div>
                      <div className="mt-0.5 font-mono text-zinc-400">
                        Tipo: {factor.factorId}
                        {factor.enrollmentTime ? ` · Inscrito: ${factor.enrollmentTime}` : ''}
                      </div>
                    </div>

                    {confirmUnenrollUid === factor.uid ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUnenroll(factor)}
                          className="rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          Confirmar retiro
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmUnenrollUid(null)}
                          className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmUnenrollUid(factor.uid)}
                        aria-label={`Eliminar factor ${factor.displayName ?? factor.factorId}`}
                        className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 hover:border-red-600/70 hover:text-red-300 px-3 py-1.5 text-xs text-zinc-300 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Quitar</span>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Enrollment flow */}
          {!pendingSecret ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-800 bg-[#09090B] p-4">
              <div className="text-xs text-zinc-400 max-w-xl leading-relaxed">
                Genera una clave secreta TOTP localmente en Firebase Auth sin enviarla a servicios
                externos ni pagar mensajes SMS.
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartEnrollment()}
                className="inline-flex items-center gap-2 rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{busy ? 'Generando clave TOTP...' : 'Activar 2FA con App Autenticadora'}</span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleFinalizeEnrollment}
              className="rounded-md border border-red-900/60 bg-[#09090B] p-4 space-y-4"
            >
              <div className="space-y-1">
                <div className="text-xs font-semibold text-zinc-100">
                  Paso 1 · Agrega esta clave en Google Authenticator (tipo Basado en tiempo / TOTP)
                </div>
                <p className="text-xs text-zinc-400">
                  Por seguridad, esta clave vive solo en memoria temporal y nunca se envía a
                  generadores QR externos.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-md border border-zinc-800 bg-[#111114] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase text-zinc-500">
                      Clave de configuración (Base32)
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(pendingSecret.secretKey, 'secret')}
                      className="inline-flex items-center gap-1 text-xs text-zinc-300 hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'secret' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedKey === 'secret' ? 'Copiada' : 'Copiar clave'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-sm text-zinc-100 tracking-wider break-all select-all">
                    {formatTotpSecretKey(pendingSecret.secretKey)}
                  </div>
                </div>

                <div className="rounded-md border border-zinc-800 bg-[#111114] p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase text-zinc-500">
                      URI otpauth:// (opcional)
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(pendingUri, 'uri')}
                      className="inline-flex items-center gap-1 text-xs text-zinc-300 hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'uri' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedKey === 'uri' ? 'Copiada' : 'Copiar URI'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-zinc-400 break-all line-clamp-2">
                    {pendingUri}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="mfa-device-label"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Nombre del dispositivo
                  </label>
                  <input
                    id="mfa-device-label"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Google Authenticator"
                    maxLength={48}
                    className="w-full rounded-md border border-zinc-700 bg-[#111114] px-3 py-2 text-xs text-zinc-100 focus:border-red-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mfa-enroll-code"
                    className="block text-xs font-medium text-zinc-300 mb-1"
                  >
                    Paso 2 · Código de 6 dígitos
                  </label>
                  <input
                    id="mfa-enroll-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={verificationCode}
                    onChange={(e) => setVerificationCode(normalizeTotpCode(e.target.value))}
                    placeholder="000000"
                    maxLength={6}
                    className="w-full rounded-md border border-zinc-700 bg-[#111114] px-3 py-2 text-xs font-mono tracking-[0.25em] text-zinc-100 focus:border-red-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelEnrollment}
                  className="rounded-md border border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy || !isValidTotpCode(verificationCode)}
                  className="rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  {busy ? 'Verificando...' : 'Confirmar y activar 2FA'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
