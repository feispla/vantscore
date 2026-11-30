import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  LogIn,
  LogOut,
  Save,
  ShieldCheck,
  Trophy,
  UserCheck,
} from 'lucide-react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  buildLeaderboardPayload,
  buildUserProfilePayload,
  DISPLAY_NAME_MAX_LENGTH,
  MAX_SCORE,
  MIN_SCORE,
  sanitizeDisplayName,
  validateLeaderboardScore,
} from '../utils/firestoreSanitizer';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  platform: 'web' | 'android' | 'ios';
  checkedItems: string[];
  completedSteps: string[];
}

interface LeaderboardRow {
  uid: string;
  displayName: string;
  score: number;
}

interface FirebaseLivePanelProps {
  user: User | null;
  authReady: boolean;
  activePlatform: 'web' | 'android' | 'ios';
  checkedItems: string[];
  completedSteps: string[];
  cloudProfile: CloudUserProfile | null;
  onSyncProfileToCloud: (displayName?: string) => Promise<void>;
  syncingCloud: boolean;
  lastSyncedAt: string | null;
}

export function FirebaseLivePanel({
  user,
  authReady,
  activePlatform,
  checkedItems,
  completedSteps,
  cloudProfile,
  onSyncProfileToCloud,
  syncingCloud,
  lastSyncedAt,
}: FirebaseLivePanelProps) {
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [scoreInput, setScoreInput] = useState('1250');
  const [savingScore, setSavingScore] = useState(false);
  const [scoreFeedback, setScoreFeedback] = useState<string | null>(null);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [hasExistingLeaderboardDoc, setHasExistingLeaderboardDoc] = useState(false);
  const [runtimeBoundaryError, setRuntimeBoundaryError] = useState<Error | null>(null);

  if (runtimeBoundaryError) {
    throw runtimeBoundaryError;
  }

  useEffect(() => {
    if (cloudProfile?.displayName) {
      setDisplayNameInput(cloudProfile.displayName);
    } else if (user?.displayName) {
      setDisplayNameInput(sanitizeDisplayName(user.displayName));
    }
  }, [cloudProfile?.displayName, user?.displayName]);

  useEffect(() => {
    if (!authReady || !user) {
      setLeaderboard([]);
      setHasExistingLeaderboardDoc(false);
      return;
    }

    const leaderboardPath = 'leaderboard';
    const q = query(
      collection(db, leaderboardPath),
      where('visibility', '==', 'public'),
      limit(25)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const rows: LeaderboardRow[] = [];
        let foundMine = false;
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (docSnap.id === user.uid) {
            foundMine = true;
          }
          if (typeof data.displayName === 'string' && typeof data.score === 'number') {
            rows.push({
              uid: docSnap.id,
              displayName: data.displayName,
              score: data.score,
            });
          }
        });
        rows.sort((a, b) => b.score - a.score);
        setLeaderboard(rows.slice(0, 10));
        setHasExistingLeaderboardDoc(foundMine);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, leaderboardPath);
        } catch (wrapped) {
          setRuntimeBoundaryError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    return () => unsubscribe();
  }, [authReady, user]);

  async function handleGoogleSignIn() {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Se cerró la ventana de inicio de sesión antes de completar.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('El navegador bloqueó el popup de Google. Permite ventanas emergentes para continuar.');
      } else {
        setAuthError(
          error instanceof Error ? error.message : 'No se pudo iniciar sesión con Google.'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'No se pudo cerrar sesión.');
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    await onSyncProfileToCloud(displayNameInput);
  }

  async function handleSaveScore(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setScoreError(null);
    setScoreFeedback(null);

    const parsedScore = Number(scoreInput);
    const check = validateLeaderboardScore(parsedScore);
    if (!check.valid) {
      setScoreError(check.error ?? 'Puntaje fuera de rango.');
      return;
    }

    const payload = buildLeaderboardPayload({
      uid: user.uid,
      displayName: displayNameInput || user.displayName || 'Jugador Vants',
      score: check.value,
    });

    const docPath = `leaderboard/${user.uid}`;
    const docRef = doc(db, 'leaderboard', user.uid);
    setSavingScore(true);

    try {
      if (hasExistingLeaderboardDoc) {
        await updateDoc(docRef, {
          displayName: payload.displayName,
          score: payload.score,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(docRef, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setScoreFeedback(`Puntaje ${payload.score.toLocaleString('es-419')} guardado en Firestore.`);
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          hasExistingLeaderboardDoc ? OperationType.UPDATE : OperationType.CREATE,
          docPath
        );
      } catch (wrapped) {
        setRuntimeBoundaryError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    } finally {
      setSavingScore(false);
    }
  }

  const sanitizedPreview = buildUserProfilePayload({
    uid: user?.uid || 'uid_demo_preview',
    displayName: displayNameInput || user?.displayName || 'Jugador Vants',
    platform: activePlatform,
    checkedItems,
    completedSteps,
  });

  return (
    <section
      className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      data-testid="firebase-live-panel"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-emerald-700 font-medium">
            <Database className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Firebase activo en vivo</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-700">{firebaseConfig.projectId}</span>
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            Auth (Google) + Firestore aprovisionados con reglas desplegadas
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            Base Firestore Enterprise conectada (<code className="font-mono text-slate-800">{firebaseConfig.firestoreDatabaseId}</code>) con reglas de seguridad activas para{' '}
            <code className="font-mono text-slate-800">/users/{'{uid}'}</code> y{' '}
            <code className="font-mono text-slate-800">/leaderboard/{'{uid}'}</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!authReady ? (
            <span className="text-xs text-slate-500 font-mono">Conectando Auth...</span>
          ) : user ? (
            <>
              <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                <span className="font-medium text-slate-900 truncate max-w-[160px]">
                  {cloudProfile?.displayName || user.displayName || 'Usuario verificado'}
                </span>
                <span className="font-mono text-slate-500">({user.uid.slice(0, 8)}…)</span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cerrar sesión</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={authLoading}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{authLoading ? 'Abriendo Google...' : 'Iniciar sesión con Google'}</span>
            </button>
          )}
        </div>
      </div>

      {authError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
        >
          {authError}
        </div>
      )}

      {/* Provisioned Status vs External User-Side Steps */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>Aprovisionado en {firebaseConfig.projectId}</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Google Sign-In, base Firestore Enterprise y reglas <code className="font-mono">firestore.rules</code> desplegadas.
          </p>
        </div>

        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>Aislamiento y validación activos</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Solo usuarios verificados escriben su propio <code className="font-mono">uid</code>; <code className="font-mono">/users</code> bloquea <code className="font-mono">list</code>.
          </p>
        </div>

        <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <Cloud className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
            <span>Pendiente fuera de AI Studio</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Registrar SHA-1 de tu keystore Android, subir APNs <code className="font-mono">.p8</code> de Apple y ejecutar <code className="font-mono">wrangler deploy</code> en tu cuenta Cloudflare.
          </p>
        </div>
      </div>

      {/* Live Firestore Read/Write Console when Authenticated */}
      {user ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-slate-200">
          {/* Private Profile & Checklist Cloud Sync */}
          <form
            onSubmit={handleSaveProfile}
            className="border border-slate-200 rounded-lg p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Tu documento privado · /users/{user.uid.slice(0, 8)}…
              </h3>
              {lastSyncedAt && (
                <span className="text-[11px] font-mono text-emerald-700">
                  Guardado {lastSyncedAt}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="vants-display-name"
                className="block text-xs font-medium text-slate-700"
              >
                Nombre visible (1–{DISPLAY_NAME_MAX_LENGTH} caracteres)
              </label>
              <input
                id="vants-display-name"
                type="text"
                maxLength={DISPLAY_NAME_MAX_LENGTH}
                required
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="Ej. Geimer Vants"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-[#C2410C]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="font-mono">
                Unity checklist: {sanitizedPreview.checkedItems.length} · Pasos AI Logic:{' '}
                {sanitizedPreview.completedSteps.length}
              </span>
              <button
                type="submit"
                disabled={syncingCloud}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#C2410C] hover:bg-[#9A3412] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{syncingCloud ? 'Sincronizando...' : 'Guardar en Firestore'}</span>
              </button>
            </div>
          </form>

          {/* Live Public Leaderboard Test */}
          <div className="border border-slate-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[#C2410C] shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Leaderboard en vivo · /leaderboard
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Top {leaderboard.length}
              </span>
            </div>

            <form onSubmit={handleSaveScore} className="flex flex-col sm:flex-row gap-2">
              <label htmlFor="vants-score-input" className="sr-only">
                Puntaje de prueba ({MIN_SCORE} a {MAX_SCORE})
              </label>
              <input
                id="vants-score-input"
                type="number"
                min={MIN_SCORE}
                max={MAX_SCORE}
                step={1}
                required
                value={scoreInput}
                onChange={(e) => setScoreInput(e.target.value)}
                className="flex-1 px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-orange-600/20 focus:border-[#C2410C]"
              />
              <button
                type="submit"
                disabled={savingScore}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>{savingScore ? 'Guardando...' : 'Publicar puntaje'}</span>
              </button>
            </form>

            {scoreError && (
              <p role="alert" className="text-xs text-red-700">
                {scoreError}
              </p>
            )}
            {scoreFeedback && (
              <p className="text-xs text-emerald-700 font-medium">{scoreFeedback}</p>
            )}

            {leaderboard.length > 0 ? (
              <ol className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden text-xs">
                {leaderboard.map((entry, idx) => (
                  <li
                    key={entry.uid}
                    className={`px-3 py-2 flex items-center justify-between gap-2 ${
                      entry.uid === user.uid ? 'bg-orange-50/70' : 'bg-white'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-slate-400 w-4 tabular-nums">
                        {idx + 1}.
                      </span>
                      <span className="font-medium text-slate-900 truncate">
                        {entry.displayName}
                      </span>
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {entry.score.toLocaleString('es-419')}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-slate-500">
                Aún no hay puntajes publicados en <code className="font-mono">/leaderboard</code>. Publica el primero para validar la escritura en vivo.
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-600 pt-3 border-t border-slate-200">
          Inicia sesión con tu cuenta de Google para sincronizar tu lista de verificación de Unity en{' '}
          <code className="font-mono text-slate-800">/users/{'{uid}'}</code> y probar lecturas/escrituras reales en{' '}
          <code className="font-mono text-slate-800">/leaderboard</code> contra{' '}
          <code className="font-mono text-slate-800">{firebaseConfig.projectId}</code>.
        </p>
      )}
    </section>
  );
}
