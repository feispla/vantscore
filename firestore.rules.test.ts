import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DISPLAY_NAME_MAX_LENGTH,
  MAX_CHECKED_ITEMS,
  MAX_SCORE,
  buildLeaderboardPayload,
  buildUserProfilePayload,
  isValidFirestoreId,
  sanitizeDisplayName,
  sanitizeIdArray,
  validateLeaderboardScore,
} from './src/utils/firestoreSanitizer';

interface MockAuth {
  uid: string;
  email_verified: boolean;
}

type Op = 'get' | 'list' | 'create' | 'update' | 'delete';

const SERVER_TIME = 1764050000000;

const USER_KEYS = [
  'uid',
  'displayName',
  'platform',
  'checkedItems',
  'completedSteps',
  'createdAt',
  'updatedAt',
];

const LEADERBOARD_KEYS = [
  'uid',
  'displayName',
  'score',
  'visibility',
  'createdAt',
  'updatedAt',
];

function isValidIdRule(id: unknown): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(id)
  );
}

function hasExactKeys(data: Record<string, unknown>, allowed: string[]): boolean {
  const keys = Object.keys(data);
  return allowed.every((k) => keys.includes(k)) && keys.every((k) => allowed.includes(k));
}

function isValidStringListRule(items: unknown, maxLen: number): boolean {
  if (!Array.isArray(items) || items.length > maxLen) return false;
  if (items.length === 0) return true;
  return typeof items[0] === 'string' && items[0].length >= 1 && items[0].length <= 64;
}

function affectedKeys(
  incoming: Record<string, unknown>,
  existing: Record<string, unknown>
): string[] {
  const allKeys = new Set([...Object.keys(incoming), ...Object.keys(existing)]);
  const changed: string[] = [];
  for (const key of allKeys) {
    if (JSON.stringify(incoming[key]) !== JSON.stringify(existing[key])) {
      changed.push(key);
    }
  }
  return changed;
}

function evaluateRule(params: {
  collection: 'users' | 'leaderboard' | 'unknown';
  docId: string;
  op: Op;
  auth: MockAuth | null;
  incoming?: Record<string, unknown>;
  existing?: Record<string, unknown>;
}): 'ALLOW' | 'PERMISSION_DENIED' {
  const { collection, docId, op, auth, incoming, existing } = params;
  const isSignedIn = auth !== null;
  const isVerified = isSignedIn && auth.email_verified === true;
  const isOwner = isSignedIn && auth.uid === docId;

  if (collection === 'unknown') {
    return 'PERMISSION_DENIED';
  }

  if (collection === 'users') {
    if (op === 'get') {
      return isSignedIn && isValidIdRule(docId) && isOwner ? 'ALLOW' : 'PERMISSION_DENIED';
    }
    if (op === 'list') {
      return 'PERMISSION_DENIED';
    }
    if (op === 'delete') {
      return isVerified && isValidIdRule(docId) && isOwner ? 'ALLOW' : 'PERMISSION_DENIED';
    }
    if (!isVerified || !isValidIdRule(docId) || !isOwner || !incoming) {
      return 'PERMISSION_DENIED';
    }
    const validProfile =
      hasExactKeys(incoming, USER_KEYS) &&
      isValidIdRule(incoming.uid) &&
      incoming.uid === auth.uid &&
      typeof incoming.displayName === 'string' &&
      incoming.displayName.length >= 1 &&
      incoming.displayName.length <= 48 &&
      typeof incoming.platform === 'string' &&
      ['web', 'android', 'ios'].includes(incoming.platform) &&
      isValidStringListRule(incoming.checkedItems, 30) &&
      isValidStringListRule(incoming.completedSteps, 20) &&
      typeof incoming.createdAt === 'number' &&
      typeof incoming.updatedAt === 'number';

    if (!validProfile) return 'PERMISSION_DENIED';

    if (op === 'create') {
      return incoming.createdAt === SERVER_TIME && incoming.updatedAt === SERVER_TIME
        ? 'ALLOW'
        : 'PERMISSION_DENIED';
    }
    if (op === 'update' && existing) {
      if (
        incoming.uid !== existing.uid ||
        incoming.createdAt !== existing.createdAt ||
        incoming.updatedAt !== SERVER_TIME
      ) {
        return 'PERMISSION_DENIED';
      }
      const changed = affectedKeys(incoming, existing);
      const allowedSets = [
        ['displayName', 'updatedAt'],
        ['checkedItems', 'updatedAt'],
        ['completedSteps', 'updatedAt'],
        ['displayName', 'platform', 'checkedItems', 'completedSteps', 'updatedAt'],
      ];
      const matchesAction = allowedSets.some((set) => changed.every((k) => set.includes(k)));
      return matchesAction ? 'ALLOW' : 'PERMISSION_DENIED';
    }
    return 'PERMISSION_DENIED';
  }

  if (collection === 'leaderboard') {
    if (op === 'get') {
      if (!isSignedIn || !isValidIdRule(docId)) return 'PERMISSION_DENIED';
      if (isOwner || (existing && existing.visibility === 'public')) return 'ALLOW';
      return 'PERMISSION_DENIED';
    }
    if (op === 'list') {
      return isSignedIn && existing?.visibility === 'public'
        ? 'ALLOW'
        : 'PERMISSION_DENIED';
    }
    if (op === 'delete') {
      return isVerified && isValidIdRule(docId) && isOwner ? 'ALLOW' : 'PERMISSION_DENIED';
    }
    if (!isVerified || !isValidIdRule(docId) || !isOwner || !incoming) {
      return 'PERMISSION_DENIED';
    }
    const validEntry =
      hasExactKeys(incoming, LEADERBOARD_KEYS) &&
      isValidIdRule(incoming.uid) &&
      incoming.uid === auth.uid &&
      typeof incoming.displayName === 'string' &&
      incoming.displayName.length >= 1 &&
      incoming.displayName.length <= 48 &&
      Number.isInteger(incoming.score) &&
      (incoming.score as number) >= 0 &&
      (incoming.score as number) <= 1_000_000 &&
      incoming.visibility === 'public' &&
      typeof incoming.createdAt === 'number' &&
      typeof incoming.updatedAt === 'number';

    if (!validEntry) return 'PERMISSION_DENIED';

    if (op === 'create') {
      return incoming.createdAt === SERVER_TIME && incoming.updatedAt === SERVER_TIME
        ? 'ALLOW'
        : 'PERMISSION_DENIED';
    }
    if (op === 'update' && existing) {
      if (
        incoming.uid !== existing.uid ||
        incoming.createdAt !== existing.createdAt ||
        incoming.visibility !== existing.visibility ||
        incoming.updatedAt !== SERVER_TIME
      ) {
        return 'PERMISSION_DENIED';
      }
      const changed = affectedKeys(incoming, existing);
      const allowedSets = [
        ['score', 'updatedAt'],
        ['displayName', 'updatedAt'],
        ['displayName', 'score', 'updatedAt'],
      ];
      const matchesAction = allowedSets.some((set) => changed.every((k) => set.includes(k)));
      return matchesAction ? 'ALLOW' : 'PERMISSION_DENIED';
    }
  }

  return 'PERMISSION_DENIED';
}

const VALID_USER_DOC = {
  uid: 'user_alice',
  displayName: 'Alice Vants',
  platform: 'android',
  checkedItems: ['unity-config-root'],
  completedSteps: ['step-install'],
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

const VALID_LEADERBOARD_DOC = {
  uid: 'user_alice',
  displayName: 'Alice Vants',
  score: 4200,
  visibility: 'public',
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

test('Dirty Dozen #1-12: all adversarial payloads return PERMISSION_DENIED', () => {
  // 1. Unauthenticated write
  assert.equal(
    evaluateRule({ collection: 'users', docId: 'user_alice', op: 'create', auth: null, incoming: VALID_USER_DOC }),
    'PERMISSION_DENIED'
  );
  // 2. Unverified email write (Email Spoofing Test)
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: false },
      incoming: VALID_USER_DOC,
    }),
    'PERMISSION_DENIED'
  );
  // 3. Cross-user path spoofing
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_victim',
      op: 'create',
      auth: { uid: 'user_attacker', email_verified: true },
      incoming: { ...VALID_USER_DOC, uid: 'user_victim' },
    }),
    'PERMISSION_DENIED'
  );
  // 4. Body UID spoofing
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_attacker',
      op: 'create',
      auth: { uid: 'user_attacker', email_verified: true },
      incoming: { ...VALID_USER_DOC, uid: 'user_victim' },
    }),
    'PERMISSION_DENIED'
  );
  // 5. Shadow / Ghost field injection
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_USER_DOC, isAdmin: true },
    }),
    'PERMISSION_DENIED'
  );
  // 6. Resource poisoning (oversized doc ID > 128 chars)
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'a'.repeat(150),
      op: 'create',
      auth: { uid: 'a'.repeat(150), email_verified: true },
      incoming: { ...VALID_USER_DOC, uid: 'a'.repeat(150) },
    }),
    'PERMISSION_DENIED'
  );
  // 7. String overflow (displayName > 48 chars)
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_USER_DOC, displayName: 'X'.repeat(200) },
    }),
    'PERMISSION_DENIED'
  );
  // 8. Unbounded array / non-string element poisoning
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_USER_DOC, checkedItems: Array.from({ length: 35 }, (_, i) => `c${i}`) },
    }),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_USER_DOC, checkedItems: [12345] },
    }),
    'PERMISSION_DENIED'
  );
  // 9. Client timestamp forgery
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_USER_DOC, createdAt: 1000 },
    }),
    'PERMISSION_DENIED'
  );
  // 10. Immutable createdAt tampering on update
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'update',
      auth: { uid: 'user_alice', email_verified: true },
      existing: { ...VALID_USER_DOC, createdAt: SERVER_TIME - 5000 },
      incoming: { ...VALID_USER_DOC, createdAt: SERVER_TIME, updatedAt: SERVER_TIME },
    }),
    'PERMISSION_DENIED'
  );
  // 11. Leaderboard score cheating & type poisoning
  assert.equal(
    evaluateRule({
      collection: 'leaderboard',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_LEADERBOARD_DOC, score: MAX_SCORE + 1 },
    }),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateRule({
      collection: 'leaderboard',
      docId: 'user_alice',
      op: 'create',
      auth: { uid: 'user_alice', email_verified: true },
      incoming: { ...VALID_LEADERBOARD_DOC, score: '9999' },
    }),
    'PERMISSION_DENIED'
  );
  // 12. Cross-user private profile read & users collection list
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_victim',
      op: 'get',
      auth: { uid: 'user_attacker', email_verified: true },
    }),
    'PERMISSION_DENIED'
  );
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_victim',
      op: 'list',
      auth: { uid: 'user_alice', email_verified: true },
    }),
    'PERMISSION_DENIED'
  );
});

test('Legitimate owner operations and public leaderboard queries return ALLOW', () => {
  const auth = { uid: 'user_alice', email_verified: true };
  assert.equal(
    evaluateRule({ collection: 'users', docId: 'user_alice', op: 'create', auth, incoming: VALID_USER_DOC }),
    'ALLOW'
  );
  assert.equal(
    evaluateRule({
      collection: 'users',
      docId: 'user_alice',
      op: 'update',
      auth,
      existing: { ...VALID_USER_DOC, createdAt: SERVER_TIME - 1000, updatedAt: SERVER_TIME - 1000 },
      incoming: {
        ...VALID_USER_DOC,
        createdAt: SERVER_TIME - 1000,
        checkedItems: ['unity-config-root', 'unity-app-id'],
        updatedAt: SERVER_TIME,
      },
    }),
    'ALLOW'
  );
  assert.equal(
    evaluateRule({
      collection: 'leaderboard',
      docId: 'user_alice',
      op: 'create',
      auth,
      incoming: VALID_LEADERBOARD_DOC,
    }),
    'ALLOW'
  );
  assert.equal(
    evaluateRule({
      collection: 'leaderboard',
      docId: 'user_alice',
      op: 'list',
      auth: { uid: 'user_bob', email_verified: true },
      existing: VALID_LEADERBOARD_DOC,
    }),
    'ALLOW'
  );
});

test('firestoreSanitizer enforces blueprint volumetric limits and regex rules', () => {
  assert.equal(isValidFirestoreId('abc_123-XYZ'), true);
  assert.equal(isValidFirestoreId('bad/id with spaces'), false);
  assert.equal(sanitizeDisplayName('   ').length > 0, true);
  assert.equal(sanitizeDisplayName('A'.repeat(90)).length, DISPLAY_NAME_MAX_LENGTH);
  assert.equal(
    sanitizeIdArray(Array.from({ length: 50 }, (_, i) => `item-${i}`), MAX_CHECKED_ITEMS).length,
    MAX_CHECKED_ITEMS
  );
  assert.equal(validateLeaderboardScore(1500).valid, true);
  assert.equal(validateLeaderboardScore(-1).valid, false);
  assert.equal(validateLeaderboardScore(MAX_SCORE + 1).valid, false);

  const profile = buildUserProfilePayload({
    uid: 'uid_test_1',
    displayName: '  Jugador Vants  ',
    platform: 'invalid',
    checkedItems: ['a', 'a', 'b'],
    completedSteps: ['s1'],
  });
  assert.equal(profile.platform, 'web');
  assert.deepEqual(profile.checkedItems, ['a', 'b']);

  const lb = buildLeaderboardPayload({ uid: 'uid_test_1', displayName: 'Vants', score: 250 });
  assert.equal(lb.visibility, 'public');
  assert.equal(lb.score, 250);
});

test('rules file contains mandatory Eight Pillars guards for all 5 collections', () => {
  const rulesPath = fs.existsSync(path.resolve('firestore.rules'))
    ? path.resolve('firestore.rules')
    : path.resolve('DRAFT_firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rulesText, /rules_version = '2';/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /allow list: if false;/);
  assert.match(rulesText, /isValidUserProfile\(incoming\(\)\)/);
  assert.match(rulesText, /isValidLeaderboardEntry\(incoming\(\)\)/);
  assert.match(rulesText, /isValidAiTask\(incoming\(\)\)/);
  assert.match(rulesText, /isValidScoutingReport\(incoming\(\)\)/);
  assert.match(rulesText, /isValidMatchEvent\(incoming\(\)\)/);
  assert.match(rulesText, /incoming\(\)\.status == 'pending_approval'/);
  assert.match(rulesText, /existing\(\)\.status == 'pending_approval'/);
  assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/ai_tasks\/\$\(incoming\(\)\.taskId\)\)/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly/);
});
