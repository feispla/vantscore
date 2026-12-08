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

/* ============================================================
   Multi-agent engine collections (mirrored rule validators):
   agent_runs, ai_usage, agent_tool_logs, approval_requests
   ============================================================ */

const AGENT_ID_VALUES = ['scout', 'tactics', 'sponsor', 'community', 'platform_ops', 'intel'];

function isValidIdField(value: unknown): boolean {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128 && /^[a-zA-Z0-9_\-]+$/.test(value);
}

function isValidEngineOwner(data: Record<string, unknown>, auth: MockAuth): boolean {
  return isValidIdField(data.ownerUid) && data.ownerUid === auth.uid;
}

function isEngineAgentId(value: unknown): boolean {
  return typeof value === 'string' && AGENT_ID_VALUES.includes(value);
}

function isTokenCount(value: unknown): boolean {
  return value === null || (typeof value === 'number' && value >= 0 && value <= 10_000_000);
}

function isValidAgentRunRule(data: Record<string, unknown>, auth: MockAuth): boolean {
  return (
    hasExactKeys(data, [
      'ownerUid', 'taskId', 'agentId', 'status', 'summary',
      'elapsedMs', 'modelUsed', 'confidence', 'createdAt', 'updatedAt',
    ]) &&
    isValidEngineOwner(data, auth) &&
    isValidIdField(data.taskId) &&
    isEngineAgentId(data.agentId) &&
    (data.status === 'completed' || data.status === 'failed') &&
    typeof data.summary === 'string' &&
    data.summary.length >= 1 &&
    data.summary.length <= 4000 &&
    typeof data.elapsedMs === 'number' &&
    data.elapsedMs >= 0 &&
    data.elapsedMs <= 600000 &&
    typeof data.modelUsed === 'string' &&
    data.modelUsed.length >= 1 &&
    data.modelUsed.length <= 80 &&
    typeof data.confidence === 'number' &&
    data.confidence >= 0 &&
    data.confidence <= 1 &&
    typeof data.createdAt === 'number' &&
    typeof data.updatedAt === 'number'
  );
}

function isValidAiUsageRule(data: Record<string, unknown>, auth: MockAuth): boolean {
  return (
    hasExactKeys(data, [
      'ownerUid', 'taskId', 'agentId', 'model', 'elapsedMs',
      'inputTokens', 'outputTokens', 'fellBackToDeterministic', 'createdAt', 'updatedAt',
    ]) &&
    isValidEngineOwner(data, auth) &&
    isValidIdField(data.taskId) &&
    isEngineAgentId(data.agentId) &&
    typeof data.model === 'string' &&
    data.model.length >= 1 &&
    data.model.length <= 80 &&
    typeof data.elapsedMs === 'number' &&
    data.elapsedMs >= 0 &&
    data.elapsedMs <= 600000 &&
    isTokenCount(data.inputTokens) &&
    isTokenCount(data.outputTokens) &&
    typeof data.fellBackToDeterministic === 'boolean' &&
    typeof data.createdAt === 'number' &&
    typeof data.updatedAt === 'number'
  );
}

function isValidToolLogRule(data: Record<string, unknown>, auth: MockAuth): boolean {
  return (
    hasExactKeys(data, [
      'ownerUid', 'taskId', 'agentId', 'toolName', 'blocked',
      'blockedReason', 'argsJson', 'createdAt', 'updatedAt',
    ]) &&
    isValidEngineOwner(data, auth) &&
    isValidIdField(data.taskId) &&
    isEngineAgentId(data.agentId) &&
    typeof data.toolName === 'string' &&
    data.toolName.length >= 1 &&
    data.toolName.length <= 64 &&
    typeof data.blocked === 'boolean' &&
    typeof data.blockedReason === 'string' &&
    data.blockedReason.length <= 300 &&
    typeof data.argsJson === 'string' &&
    data.argsJson.length >= 1 &&
    data.argsJson.length <= 1500 &&
    typeof data.createdAt === 'number' &&
    typeof data.updatedAt === 'number'
  );
}

function approvalFormIssues(data: Record<string, unknown>, auth: MockAuth, existingStatus?: string): string | null {
  const requiredKeys = [
    'ownerUid', 'taskId', 'actionId', 'tool', 'label',
    'argumentsJson', 'risk', 'status', 'createdAt', 'updatedAt',
  ];
  const allowedKeys = [...requiredKeys, 'decidedByUid', 'decisionNote'];
  // Las reglas usan hasAll(required) + hasOnly(required + opcionales): espejo exacto.
  const dataKeys = Object.keys(data);
  const hasRequired = requiredKeys.every((k) => dataKeys.includes(k));
  const onlyAllowed = dataKeys.every((k) => allowedKeys.includes(k));
  if (!hasRequired || !onlyAllowed) return 'keys';
  if (!isValidEngineOwner(data, auth)) return 'owner';
  if (!isValidIdField(data.taskId)) return 'taskId';
  if (typeof data.actionId !== 'string' || data.actionId.length < 1 || data.actionId.length > 64) return 'actionId';
  if (typeof data.tool !== 'string' || data.tool.length < 1 || data.tool.length > 64) return 'tool';
  if (typeof data.label !== 'string' || data.label.length < 1 || data.label.length > 120) return 'label';
  if (typeof data.argumentsJson !== 'string' || data.argumentsJson.length < 1 || data.argumentsJson.length > 2000) return 'argumentsJson';
  if (typeof data.risk !== 'string' || !['low', 'medium', 'high'].includes(data.risk)) return 'risk';
  if (typeof data.status !== 'string' || !['pending', 'approved', 'rejected'].includes(data.status)) return 'status';
  if ('decidedByUid' in data && (typeof data.decidedByUid !== 'string' || (data.decidedByUid as string).length < 1 || (data.decidedByUid as string).length > 128)) return 'decidedByUid';
  if ('decisionNote' in data && (typeof data.decisionNote !== 'string' || (data.decisionNote as string).length > 500)) return 'decisionNote';
  if (existingStatus !== undefined && existingStatus !== 'pending') return 'already decided (double consume)';
  return null;
}

/** Espejo del allow create de /approval_requests: exige status pendiente. */
function approvalCreateRule(data: Record<string, unknown>, auth: MockAuth): boolean {
  return approvalFormIssues(data, auth) === null && data.status === 'pending';
}

/** Espejo del allow update: transicion unica pending -> approved|rejected por el owner. */
function approvalUpdateRule(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  auth: MockAuth
): boolean {
  if (approvalFormIssues(incoming, auth, existing.status as string) !== null) return false;
  if (incoming.status === 'pending') return false;
  if (incoming.decidedByUid !== auth.uid) return false;
  if (incoming.createdAt !== existing.createdAt) return false;
  const changed = affectedKeys(incoming, existing);
  return changed.every((key) => ['status', 'decidedByUid', 'decisionNote', 'updatedAt'].includes(key));
}

const VALID_AGENT_RUN: Record<string, unknown> = {
  ownerUid: 'user_alice',
  taskId: 'task_001',
  agentId: 'scout',
  status: 'completed',
  summary: 'Informe de scouting con telemetria verificada.',
  elapsedMs: 1840,
  modelUsed: 'gemini-3.1-flash-lite',
  confidence: 0.88,
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

const VALID_APPROVAL_REQUEST: Record<string, unknown> = {
  ownerUid: 'user_alice',
  taskId: 'task_001',
  actionId: 'action-abcd123456789',
  tool: 'publishDiscordAlert',
  label: 'Publicar anuncio en Discord',
  argumentsJson: '{"channel":"anuncios","message":"Inscripciones abiertas"}',
  risk: 'high',
  status: 'pending',
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

test('agent_runs / ai_usage / agent_tool_logs: audit trails create-only y owner-scoped', () => {
  const auth = { uid: 'user_alice', email_verified: true };
  // Creacion valida por el propietario
  assert.equal(isValidAgentRunRule(VALID_AGENT_RUN, auth), true);
  assert.equal(
    isValidAiUsageRule({
      ownerUid: 'user_alice', taskId: 'task_001', agentId: 'scout',
      model: 'mock', elapsedMs: 120, inputTokens: null, outputTokens: 220,
      fellBackToDeterministic: false, createdAt: SERVER_TIME, updatedAt: SERVER_TIME,
    }, auth),
    true
  );
  assert.equal(
    isValidToolLogRule({
      ownerUid: 'user_alice', taskId: 'task_001', agentId: 'community',
      toolName: 'publishDiscordAlert', blocked: true, blockedReason: 'requiere aprobacion',
      argsJson: '{"channel":"anuncios"}', createdAt: SERVER_TIME, updatedAt: SERVER_TIME,
    }, auth),
    true
  );
  // Campo fantasma (shadow field) denegado
  assert.equal(isValidAgentRunRule({ ...VALID_AGENT_RUN, isAdmin: true }, auth), false);
  // Escritura cruzada por otro usuario denegada
  assert.equal(isValidAgentRunRule(VALID_AGENT_RUN, { uid: 'user_attacker', email_verified: true }), false);
  // Resumen desbordado denegado
  assert.equal(isValidAgentRunRule({ ...VALID_AGENT_RUN, summary: 'X'.repeat(4001) }, auth), false);
  // Confianza fuera de rango denegada
  assert.equal(isValidAgentRunRule({ ...VALID_AGENT_RUN, confidence: 1.5 }, auth), false);
  // Agente desconocido denegado
  assert.equal(isValidAgentRunRule({ ...VALID_AGENT_RUN, agentId: 'superadmin' }, auth), false);
  // Tokens con tipo invalido denegados
  assert.equal(
    isValidAiUsageRule({
      ownerUid: 'user_alice', taskId: 'task_001', agentId: 'scout',
      model: 'mock', elapsedMs: 120, inputTokens: '120', outputTokens: 220,
      fellBackToDeterministic: false, createdAt: SERVER_TIME, updatedAt: SERVER_TIME,
    }, auth),
    false
  );
});

test('approval_requests: transicion unica; doble consumo y cross-owner denegados', () => {
  const auth = { uid: 'user_alice', email_verified: true };
  const attacker = { uid: 'user_attacker', email_verified: true };
  // Creacion valida como pendiente
  assert.equal(approvalCreateRule(VALID_APPROVAL_REQUEST, auth), true);
  // Creacion directamente aprobada: DENEGADA por las reglas (solo pending)
  assert.equal(approvalCreateRule({ ...VALID_APPROVAL_REQUEST, status: 'approved' }, auth), false);
  // Primera decision valida (owner decide)
  const existing = VALID_APPROVAL_REQUEST;
  const approved = {
    ...VALID_APPROVAL_REQUEST,
    status: 'approved',
    decidedByUid: 'user_alice',
    decisionNote: 'ok',
    updatedAt: SERVER_TIME + 1,
  };
  assert.equal(approvalUpdateRule(existing, approved, auth), true);
  // Segunda decision sobre el mismo documento: DENEGADA (double consume)
  const second = { ...approved, status: 'rejected', updatedAt: SERVER_TIME + 2 };
  assert.equal(approvalUpdateRule({ ...approved }, second, auth), false);
  // Decision por otro usuario: DENEGADA
  assert.equal(approvalUpdateRule(existing, { ...approved, decidedByUid: 'user_attacker' }, attacker), false);
  // argumentsJson desbordado denegado
  assert.equal(
    approvalCreateRule({ ...VALID_APPROVAL_REQUEST, argumentsJson: 'X'.repeat(2001) }, auth),
    false
  );
  // Campo fantasma en la decision denegado
  assert.equal(
    approvalUpdateRule(existing, { ...approved, isAdmin: true }, auth),
    false
  );
});

test('rules file declara las 4 colecciones del motor multiagente con guardas endurecidas', () => {
  const rulesPath = fs.existsSync(path.resolve('firestore.rules'))
    ? path.resolve('firestore.rules')
    : path.resolve('DRAFT_firestore.rules');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  assert.match(rulesText, /match \/agent_runs\/\{runId\}/);
  assert.match(rulesText, /match \/ai_usage\/\{usageId\}/);
  assert.match(rulesText, /match \/agent_tool_logs\/\{logId\}/);
  assert.match(rulesText, /match \/approval_requests\/\{requestId\}/);
  assert.match(rulesText, /isValidAgentRun\(incoming\(\)\)/);
  assert.match(rulesText, /isValidAiUsage\(incoming\(\)\)/);
  assert.match(rulesText, /isValidToolLog\(incoming\(\)\)/);
  assert.match(rulesText, /isValidApprovalRequest\(incoming\(\)\)/);
  assert.match(rulesText, /incoming\(\)\.status == 'pending'/);
  assert.match(rulesText, /existing\(\)\.status == 'pending'/);
  assert.match(rulesText, /incoming\(\)\.decidedByUid == request\.auth\.uid/);
});

/* ============================================================
   agent_messages y agent_memory (mirrored rule validators)
   ============================================================ */

const ENGINE_ACTORS = [...AGENT_ID_VALUES, 'orchestrator'];

function isEngineActor(value: unknown): boolean {
  return typeof value === 'string' && value.length >= 1 && value.length <= 32 && ENGINE_ACTORS.includes(value);
}

function isValidAgentMessageRule(data: Record<string, unknown>, auth: MockAuth): boolean {
  const requiredKeys = ['ownerUid', 'taskId', 'fromAgentId', 'toAgentId', 'content', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (!requiredKeys.every((k) => keys.includes(k)) || !keys.every((k) => requiredKeys.includes(k))) return false;
  if (!isValidEngineOwner(data, auth)) return false;
  if (!isValidIdField(data.taskId)) return false;
  if (!isEngineActor(data.fromAgentId)) return false;
  if (!isEngineActor(data.toAgentId)) return false;
  if (typeof data.content !== 'string' || data.content.length < 1 || data.content.length > 4000) return false;
  return typeof data.createdAt === 'number' && typeof data.updatedAt === 'number';
}

function isValidAgentMemoryRule(data: Record<string, unknown>, auth: MockAuth): boolean {
  const requiredKeys = ['ownerUid', 'taskId', 'agentId', 'summary', 'confidence', 'createdAt', 'updatedAt'];
  const keys = Object.keys(data);
  if (!requiredKeys.every((k) => keys.includes(k)) || !keys.every((k) => requiredKeys.includes(k))) return false;
  if (!isValidEngineOwner(data, auth)) return false;
  if (!isValidIdField(data.taskId)) return false;
  if (!isEngineAgentId(data.agentId)) return false;
  if (typeof data.summary !== 'string' || data.summary.length < 1 || data.summary.length > 2000) return false;
  if (typeof data.confidence !== 'number' || data.confidence < 0 || data.confidence > 1) return false;
  return typeof data.createdAt === 'number' && typeof data.updatedAt === 'number';
}

const VALID_AGENT_MESSAGE: Record<string, unknown> = {
  ownerUid: 'user_alice',
  taskId: 'task_001',
  fromAgentId: 'scout',
  toAgentId: 'intel',
  content: 'Hallazgos del analisis de talento para el torneo VANTS Masters.',
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

const VALID_AGENT_MEMORY: Record<string, unknown> = {
  ownerUid: 'user_alice',
  taskId: 'task_001',
  agentId: 'scout',
  summary: 'Evaluacion historica: ViperX#LATAM con score 88.5 y riesgo LAN.',
  confidence: 0.88,
  createdAt: SERVER_TIME,
  updatedAt: SERVER_TIME,
};

test('agent_messages / agent_memory: create-only, owner-scoped y actores validos', () => {
  const auth = { uid: 'user_alice', email_verified: true };
  assert.equal(isValidAgentMessageRule(VALID_AGENT_MESSAGE, auth), true);
  assert.equal(isValidAgentMemoryRule(VALID_AGENT_MEMORY, auth), true);
  // Escritura cruzada denegada
  assert.equal(isValidAgentMessageRule(VALID_AGENT_MESSAGE, { uid: 'user_attacker', email_verified: true }), false);
  assert.equal(isValidAgentMemoryRule(VALID_AGENT_MEMORY, { uid: 'user_attacker', email_verified: true }), false);
  // Campo fantasma denegado
  assert.equal(isValidAgentMessageRule({ ...VALID_AGENT_MESSAGE, isAdmin: true }, auth), false);
  // Actor desconocido denegado (solo agentes + orchestrator)
  assert.equal(
    isValidAgentMessageRule({ ...VALID_AGENT_MESSAGE, fromAgentId: 'superadmin' }, auth),
    false
  );
  // Agente desconocido denegado en memoria
  assert.equal(
    isValidAgentMemoryRule({ ...VALID_AGENT_MEMORY, agentId: 'superadmin' }, auth),
    false
  );
  // Contenido desbordado denegado
  assert.equal(
    isValidAgentMessageRule({ ...VALID_AGENT_MESSAGE, content: 'X'.repeat(4001) }, auth),
    false
  );
  // Confianza fuera de rango denegada
  assert.equal(
    isValidAgentMemoryRule({ ...VALID_AGENT_MEMORY, confidence: -0.1 }, auth),
    false
  );
});

test('PR-2: firestore.rules bloquea acceso directo de clientes a las 8 colecciones gateway_*', () => {
  const rulesSrc = fs.readFileSync(path.resolve('./firestore.rules'), 'utf8');
  const gatewayCollections = [
    'gateway_missions',
    'gateway_agent_runs',
    'gateway_approvals',
    'gateway_tool_audit',
    'gateway_usage',
    'gateway_agent_memory',
    'gateway_event_inbox',
    'gateway_idempotency',
  ];
  for (const col of gatewayCollections) {
    const pattern = new RegExp(`match\\s+/${col}/\\{[^}]+\\}\\s*\\{[\\s\\S]*?allow\\s+read,\\s*write:\\s*if\\s+false;`);
    assert.match(rulesSrc, pattern, `firestore.rules debe denegar read/write de clientes en ${col}`);
  }
});