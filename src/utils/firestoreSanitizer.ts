import blueprint from '../../firebase-blueprint.json';

export type ProfilePlatform = 'web' | 'android' | 'ios';

// Verbatim constraints synchronized with firebase-blueprint.json
export const UID_MAX_LENGTH = blueprint.entities.UserProfile.properties.uid.maxLength ?? 128;
export const UID_PATTERN = new RegExp(
  blueprint.entities.UserProfile.properties.uid.pattern ?? '^[a-zA-Z0-9_\\-]+$'
);
export const DISPLAY_NAME_MIN_LENGTH =
  blueprint.entities.UserProfile.properties.displayName.minLength ?? 1;
export const DISPLAY_NAME_MAX_LENGTH =
  blueprint.entities.UserProfile.properties.displayName.maxLength ?? 48;
export const ALLOWED_PLATFORMS: readonly ProfilePlatform[] = ['web', 'android', 'ios'];
export const MAX_CHECKED_ITEMS = 30;
export const MAX_COMPLETED_STEPS = 20;
export const MAX_ITEM_ID_LENGTH = 64;
export const MIN_SCORE = 0;
export const MAX_SCORE = 1_000_000;

export function isValidFirestoreId(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= UID_MAX_LENGTH &&
    UID_PATTERN.test(value)
  );
}

export function sanitizeDisplayName(raw: string, fallback = 'Jugador Vants'): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  const safe = cleaned.length >= DISPLAY_NAME_MIN_LENGTH ? cleaned : fallback;
  return safe.slice(0, DISPLAY_NAME_MAX_LENGTH);
}

export function sanitizePlatform(value: string): ProfilePlatform {
  if (ALLOWED_PLATFORMS.includes(value as ProfilePlatform)) {
    return value as ProfilePlatform;
  }
  return 'web';
}

export function sanitizeIdArray(items: readonly string[], maxLen: number): string[] {
  const unique: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, MAX_ITEM_ID_LENGTH);
    if (!trimmed) continue;
    if (!unique.includes(trimmed)) {
      unique.push(trimmed);
    }
    if (unique.length >= maxLen) break;
  }
  return unique;
}

export function validateLeaderboardScore(raw: number): { valid: boolean; value: number; error?: string } {
  if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
    return { valid: false, value: 0, error: 'El puntaje debe ser un número entero válido.' };
  }
  if (raw < MIN_SCORE || raw > MAX_SCORE) {
    return {
      valid: false,
      value: Math.max(MIN_SCORE, Math.min(MAX_SCORE, Math.trunc(raw))),
      error: `El puntaje debe estar entre ${MIN_SCORE} y ${MAX_SCORE.toLocaleString('es-419')}.`,
    };
  }
  return { valid: true, value: raw };
}

export interface SanitizedUserProfilePayload {
  uid: string;
  displayName: string;
  platform: ProfilePlatform;
  checkedItems: string[];
  completedSteps: string[];
}

export function buildUserProfilePayload(input: {
  uid: string;
  displayName: string;
  platform: string;
  checkedItems: readonly string[];
  completedSteps: readonly string[];
}): SanitizedUserProfilePayload {
  if (!isValidFirestoreId(input.uid)) {
    throw new Error('UID de usuario inválido para Firestore.');
  }
  return {
    uid: input.uid,
    displayName: sanitizeDisplayName(input.displayName),
    platform: sanitizePlatform(input.platform),
    checkedItems: sanitizeIdArray(input.checkedItems, MAX_CHECKED_ITEMS),
    completedSteps: sanitizeIdArray(input.completedSteps, MAX_COMPLETED_STEPS),
  };
}

export interface SanitizedLeaderboardPayload {
  uid: string;
  displayName: string;
  score: number;
  visibility: 'public';
}

export function buildLeaderboardPayload(input: {
  uid: string;
  displayName: string;
  score: number;
}): SanitizedLeaderboardPayload {
  if (!isValidFirestoreId(input.uid)) {
    throw new Error('UID de usuario inválido para leaderboard.');
  }
  const scoreCheck = validateLeaderboardScore(input.score);
  if (!scoreCheck.valid) {
    throw new Error(scoreCheck.error ?? 'Puntaje inválido.');
  }
  return {
    uid: input.uid,
    displayName: sanitizeDisplayName(input.displayName),
    score: scoreCheck.value,
    visibility: 'public',
  };
}
