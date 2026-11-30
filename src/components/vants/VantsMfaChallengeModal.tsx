import { useState, type FormEvent } from 'react';
import {
  TotpMultiFactorGenerator,
  type MultiFactorResolver,
} from 'firebase/auth';
import { AlertTriangle, KeyRound, X } from 'lucide-react';
import {
  isValidTotpCode,
  mapFirebaseMfaError,
  normalizeTotpCode,
} from '../../utils/mfaHelpers';

interface VantsMfaChallengeModalProps {
  resolver: MultiFactorResolver;
  onSuccess: () => void;
  onCancel: () => void;
}

export function VantsMfaChallengeModal({
  resolver,
  onSuccess,
  onCancel,
}: VantsMfaChallengeModalProps) {
  const totpHints = resolver.hints.filter(
    (h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID
  );
  const [selectedUid, setSelectedUid] = useState<string>(
    totpHints[0]?.uid ?? resolver.hints[0]?.uid ?? ''
  );
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanCode = normalizeTotpCode(code);
    if (!isValidTotpCode(cleanCode)) {
      setError('Ingresa el código numérico exacto de 6 dígitos de tu app autenticadora.');
      return;
    }

    if (!selectedUid) {
      setError('No se encontró un factor TOTP compatible en esta cuenta.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(selectedUid, cleanCode);
      await resolver.resolveSignIn(assertion);
      onSuccess();
    } catch (err) {
      setError(mapFirebaseMfaError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mfa-challenge-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-md rounded-lg border border-zinc-800 bg-[#111114] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="mfa-challenge-title"
              className="text-base font-semibold text-zinc-100 flex items-center gap-2"
            >
              <KeyRound className="w-4 h-4 text-red-500 shrink-0" aria-hidden="true" />
              <span>Verificación en dos pasos (MFA)</span>
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Ingresa el código de 6 dígitos de tu app autenticadora para completar el inicio de
              sesión en VANTS Core.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cerrar verificación MFA"
            onClick={onCancel}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {totpHints.length === 0 ? (
          <div
            role="alert"
            className="rounded-md border border-amber-900/70 bg-amber-950/30 p-3 text-xs text-amber-200"
          >
            Esta cuenta tiene un segundo factor que no es TOTP (por ejemplo SMS). Registra un
            factor TOTP o inicia sesión desde tu dispositivo móvil.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {totpHints.length > 1 && (
              <div>
                <label
                  htmlFor="mfa-hint-select"
                  className="block text-xs font-medium text-zinc-300 mb-1"
                >
                  Dispositivo autenticador
                </label>
                <select
                  id="mfa-hint-select"
                  value={selectedUid}
                  onChange={(e) => setSelectedUid(e.target.value)}
                  className="w-full rounded-md border border-zinc-700 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 focus:border-red-500 focus:outline-none"
                >
                  {totpHints.map((hint) => (
                    <option key={hint.uid} value={hint.uid}>
                      {hint.displayName || 'App autenticadora TOTP'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="mfa-signin-code"
                className="block text-xs font-medium text-zinc-300 mb-1"
              >
                Código de 6 dígitos
              </label>
              <input
                id="mfa-signin-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={code}
                onChange={(e) => setCode(normalizeTotpCode(e.target.value))}
                placeholder="000000"
                maxLength={6}
                className="w-full rounded-md border border-zinc-700 bg-[#09090B] px-3 py-2.5 text-sm font-mono tracking-[0.3em] text-zinc-100 focus:border-red-500 focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-900/70 bg-red-950/35 px-3 py-2 text-xs text-red-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                className="rounded-md border border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || !isValidTotpCode(code)}
                className="rounded-md bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {busy ? 'Validando...' : 'Verificar e ingresar'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
