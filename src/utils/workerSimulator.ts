export type SimulatedAuthState = 'missing' | 'expired' | 'uid_vants_1' | 'uid_vants_2';

export interface SimUserRow {
  uid: string;
  display_name: string;
  created_at: number;
  last_login: number;
  progress: string;
}

export interface SimScoreRow {
  id: number;
  uid: string;
  score: number;
  created_at: number;
}

export interface SimDeviceRow {
  uid: string;
  token: string;
  platform: 'android' | 'ios';
  updated_at: number;
}

export interface WorkerSimState {
  users: SimUserRow[];
  scores: SimScoreRow[];
  devices: SimDeviceRow[];
  scoreRateCountByUid: Record<string, number>;
  leaderboardKvCached: boolean;
  leaderboardKvEntries: Array<{ uid: string; display_name: string; best_score: number }>;
  nextScoreId: number;
}

export interface WorkerSimRequest {
  method: 'GET' | 'POST' | 'PUT';
  path:
    | '/v1/auth/sync'
    | '/v1/profile'
    | '/v1/score'
    | '/v1/leaderboard?limit=50'
    | '/v1/devices';
  authState: SimulatedAuthState;
  body?: Record<string, unknown>;
}

export interface WorkerSimResponse {
  status: number;
  source?: 'kv-cache' | 'd1-origin';
  body: Record<string, unknown>;
  nextState: WorkerSimState;
}

export const MAX_ALLOWED_SCORE = 100_000;
export const SCORE_RATE_LIMIT = 3;

export function createInitialWorkerSimState(): WorkerSimState {
  const now = 1_764_000_000_000;
  return {
    users: [
      {
        uid: 'uid_vants_1',
        display_name: 'Sofía Vants',
        created_at: now - 86_400_000,
        last_login: now - 3_600_000,
        progress: JSON.stringify({ nivel: 7, monedas: 420 }),
      },
      {
        uid: 'uid_vants_2',
        display_name: 'Mateo R.',
        created_at: now - 172_800_000,
        last_login: now - 7_200_000,
        progress: JSON.stringify({ nivel: 5, monedas: 210 }),
      },
    ],
    scores: [
      { id: 1, uid: 'uid_vants_1', score: 14800, created_at: now - 5_000_000 },
      { id: 2, uid: 'uid_vants_2', score: 12150, created_at: now - 4_000_000 },
    ],
    devices: [],
    scoreRateCountByUid: {},
    leaderboardKvCached: false,
    leaderboardKvEntries: [],
    nextScoreId: 3,
  };
}

export function sanitizeDisplayName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 32);
}

export function runWorkerSimulation(
  state: WorkerSimState,
  req: WorkerSimRequest
): WorkerSimResponse {
  // 1. Validate Firebase RS256 ID Token (iss/aud/exp)
  if (req.authState === 'missing') {
    return {
      status: 401,
      body: { error: 'Falta encabezado Authorization: Bearer <Firebase ID Token>.' },
      nextState: state,
    };
  }
  if (req.authState === 'expired') {
    return {
      status: 401,
      body: { error: 'Firebase ID Token expirado (exp < now) o firma RS256 inválida.' },
      nextState: state,
    };
  }

  const uid = req.authState;
  const now = Date.now();
  const next: WorkerSimState = {
    users: state.users.map((u) => ({ ...u })),
    scores: state.scores.map((s) => ({ ...s })),
    devices: state.devices.map((d) => ({ ...d })),
    scoreRateCountByUid: { ...state.scoreRateCountByUid },
    leaderboardKvCached: state.leaderboardKvCached,
    leaderboardKvEntries: state.leaderboardKvEntries.map((e) => ({ ...e })),
    nextScoreId: state.nextScoreId,
  };

  // POST /v1/auth/sync
  if (req.method === 'POST' && req.path === '/v1/auth/sync') {
    const existing = next.users.find((u) => u.uid === uid);
    if (existing) {
      existing.last_login = now;
    } else {
      next.users.push({
        uid,
        display_name: 'Jugador',
        created_at: now,
        last_login: now,
        progress: '{}',
      });
    }
    return {
      status: 200,
      source: 'd1-origin',
      body: {
        ok: true,
        uid,
        iss: 'https://securetoken.google.com/semiotic-ion-508913-r1',
        aud: 'semiotic-ion-508913-r1',
        syncedAt: now,
      },
      nextState: next,
    };
  }

  // GET /v1/profile
  if (req.method === 'GET' && req.path === '/v1/profile') {
    const row = next.users.find((u) => u.uid === uid);
    if (!row) {
      return {
        status: 404,
        source: 'd1-origin',
        body: { error: 'Usuario no sincronizado aún en D1.' },
        nextState: next,
      };
    }
    return {
      status: 200,
      source: 'd1-origin',
      body: { ...row },
      nextState: next,
    };
  }

  // PUT /v1/profile
  if (req.method === 'PUT' && req.path === '/v1/profile') {
    const row = next.users.find((u) => u.uid === uid);
    const cleanName = sanitizeDisplayName(req.body?.displayName) || 'Jugador';
    const progress = req.body?.progress ? JSON.stringify(req.body.progress) : row?.progress ?? '{}';
    if (row) {
      row.display_name = cleanName;
      row.progress = progress;
      row.last_login = now;
    } else {
      next.users.push({
        uid,
        display_name: cleanName,
        created_at: now,
        last_login: now,
        progress,
      });
    }
    next.leaderboardKvCached = false;
    return {
      status: 200,
      source: 'd1-origin',
      body: { ok: true, uid, displayName: cleanName, note: 'displayName sanitizado y guardado solo para tu sub.' },
      nextState: next,
    };
  }

  // POST /v1/score
  if (req.method === 'POST' && req.path === '/v1/score') {
    const currentCount = next.scoreRateCountByUid[uid] ?? 0;
    if (currentCount >= SCORE_RATE_LIMIT) {
      return {
        status: 429,
        body: {
          error: `Rate limit alcanzado (${SCORE_RATE_LIMIT} envíos por ventana para ${uid}).`,
        },
        nextState: next,
      };
    }

    const score = Number(req.body?.score);
    if (!Number.isInteger(score) || score < 0 || score > MAX_ALLOWED_SCORE) {
      return {
        status: 400,
        body: {
          error: `Puntaje rechazado por validación anti-cheat (permitido: entero 0–${MAX_ALLOWED_SCORE}).`,
        },
        nextState: next,
      };
    }

    next.scoreRateCountByUid[uid] = currentCount + 1;
    const entry: SimScoreRow = { id: next.nextScoreId++, uid, score, created_at: now };
    next.scores.push(entry);
    return {
      status: 201,
      source: 'd1-origin',
      body: { ok: true, ...entry },
      nextState: next,
    };
  }

  // GET /v1/leaderboard?limit=50
  if (req.method === 'GET' && req.path === '/v1/leaderboard?limit=50') {
    if (next.leaderboardKvCached) {
      return {
        status: 200,
        source: 'kv-cache',
        body: { source: 'kv-cache', ttlSeconds: 60, entries: next.leaderboardKvEntries },
        nextState: next,
      };
    }

    const bestByUid = new Map<string, number>();
    for (const s of next.scores) {
      const prev = bestByUid.get(s.uid) ?? -1;
      if (s.score > prev) bestByUid.set(s.uid, s.score);
    }

    const entries = Array.from(bestByUid.entries())
      .map(([rowUid, bestScore]) => ({
        uid: rowUid,
        display_name: next.users.find((u) => u.uid === rowUid)?.display_name ?? 'Jugador',
        best_score: bestScore,
      }))
      .sort((a, b) => b.best_score - a.best_score);

    next.leaderboardKvCached = true;
    next.leaderboardKvEntries = entries;

    return {
      status: 200,
      source: 'd1-origin',
      body: { source: 'd1-origin', cachedInKvForSeconds: 60, entries },
      nextState: next,
    };
  }

  // POST /v1/devices
  if (req.method === 'POST' && req.path === '/v1/devices') {
    const token = String(req.body?.token ?? '').trim();
    const platform = req.body?.platform === 'ios' ? 'ios' : 'android';
    if (token.length < 16) {
      return {
        status: 400,
        body: { error: 'Token FCM inválido (mínimo 16 caracteres).' },
        nextState: next,
      };
    }

    const existing = next.devices.find((d) => d.uid === uid && d.token === token);
    if (existing) {
      existing.platform = platform;
      existing.updated_at = now;
    } else {
      next.devices.push({ uid, token, platform, updated_at: now });
    }

    return {
      status: 200,
      source: 'd1-origin',
      body: { ok: true, uid, platform, tokenPreview: `${token.slice(0, 12)}...`, updatedAt: now },
      nextState: next,
    };
  }

  return { status: 404, body: { error: 'Ruta no encontrada.' }, nextState: next };
}
