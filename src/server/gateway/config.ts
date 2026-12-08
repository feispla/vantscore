/**
 * Configuración fail-fast del VANTS AI Gateway (PR-1 · Preview Isolation).
 * Nunca permite PREVIEW_AUTH_MODE=fixture en producción ni hardcodea emisores/secretos.
 */

export type GatewayAppEnv = 'preview' | 'development' | 'production';
export type GatewayAuthMode = 'vants_jwks' | 'fixture';
export type GatewayModelProvider = 'mock' | 'gemini';
export type GatewayStoreMode = 'memory' | 'firestore_admin';
export type GatewayQueueMode = 'inline' | 'cloud_tasks';
export type GatewayApprovalMode = 'autonomous' | 'manual';

export interface GatewayConfig {
  appEnv: GatewayAppEnv;
  enabled: boolean;
  legacyDispatchAdapterEnabled: boolean;
  dryRun: boolean;
  externalActionsEnabled: boolean;
  approvalMode: GatewayApprovalMode;
  authMode: GatewayAuthMode;
  modelProvider: GatewayModelProvider;
  storeMode: GatewayStoreMode;
  queueMode: GatewayQueueMode;
  gcpProjectId: string;
  firestoreDatabaseId: string;
  firestoreEmulatorHost: string;
  cloudTasksQueuePath: string;
  cloudTasksWorkerBaseUrl: string;
  cloudTasksServiceAccount: string;
  cloudRunAudience: string;
  authIssuer: string;
  authAudience: string;
  jwksUrl: string;
  vantsBusSecret: string;
  internalExecutorToken: string;
  maxPromptLength: number;
  maxMissionTokens: number;
  maxAgentRuntimeMs: number;
  maxToolCallsPerMission: number;
  rateLimitPerMinute: number;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return /^(1|true|yes|on)$/i.test(value.trim());
}

function parsePositiveInt(value: string | undefined, fallback: number, min = 1): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.floor(n);
}

export function loadGatewayConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const rawEnv = (env.APP_ENV || 'preview').trim().toLowerCase();
  const appEnv: GatewayAppEnv =
    rawEnv === 'production' ? 'production' : rawEnv === 'development' ? 'development' : 'preview';

  const authModeRaw = (env.PREVIEW_AUTH_MODE || (appEnv === 'production' ? 'vants_jwks' : 'fixture'))
    .trim()
    .toLowerCase();
  const authMode: GatewayAuthMode = authModeRaw === 'fixture' ? 'fixture' : 'vants_jwks';

  if (appEnv === 'production' && authMode === 'fixture') {
    throw new Error('INVALID_GATEWAY_CONFIG: PREVIEW_AUTH_MODE=fixture is strictly forbidden in production');
  }

  const modelProviderRaw = (env.MODEL_PROVIDER || 'mock').trim().toLowerCase();
  const modelProvider: GatewayModelProvider = modelProviderRaw === 'gemini' ? 'gemini' : 'mock';

  const authIssuer = (env.VANTS_AUTH_ISSUER || '').trim();
  const authAudience = (env.VANTS_AUTH_AUDIENCE || '').trim();
  const jwksUrl = (env.VANTS_AUTH_JWKS_URL || '').trim();

  if (authMode === 'vants_jwks' && (!authIssuer || !authAudience || !jwksUrl)) {
    throw new Error(
      'INVALID_GATEWAY_CONFIG: VANTS_AUTH_ISSUER, VANTS_AUTH_AUDIENCE and VANTS_AUTH_JWKS_URL are required when authMode=vants_jwks'
    );
  }

  const storeModeRaw = (env.GATEWAY_STORE_MODE || 'memory').trim().toLowerCase();
  const storeMode: GatewayStoreMode = storeModeRaw === 'firestore_admin' ? 'firestore_admin' : 'memory';
  const gcpProjectId = (env.GCP_PREVIEW_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || '').trim();
  if (storeMode === 'firestore_admin' && !gcpProjectId) {
    throw new Error('INVALID_GATEWAY_CONFIG: GCP_PREVIEW_PROJECT_ID is required when GATEWAY_STORE_MODE=firestore_admin');
  }

  const queueModeRaw = (env.GATEWAY_QUEUE_MODE || 'inline').trim().toLowerCase();
  const queueMode: GatewayQueueMode = queueModeRaw === 'cloud_tasks' ? 'cloud_tasks' : 'inline';
  const cloudTasksQueuePath = (env.CLOUD_TASKS_QUEUE_PATH || '').trim();
  const cloudTasksWorkerBaseUrl = (env.CLOUD_TASKS_WORKER_BASE_URL || '').trim();
  const cloudTasksServiceAccount = (env.CLOUD_TASKS_SERVICE_ACCOUNT || '').trim();
  const cloudRunAudience = (env.CLOUD_RUN_AUDIENCE || cloudTasksWorkerBaseUrl).trim();
  if (queueMode === 'cloud_tasks' && (!cloudTasksQueuePath || !cloudTasksWorkerBaseUrl || !cloudTasksServiceAccount)) {
    throw new Error(
      'INVALID_GATEWAY_CONFIG: CLOUD_TASKS_QUEUE_PATH, CLOUD_TASKS_WORKER_BASE_URL and CLOUD_TASKS_SERVICE_ACCOUNT are required when GATEWAY_QUEUE_MODE=cloud_tasks'
    );
  }

  const approvalModeRaw = (env.GATEWAY_APPROVAL_MODE || env.APPROVAL_MODE || 'autonomous').trim().toLowerCase();
  const approvalMode: GatewayApprovalMode = approvalModeRaw === 'manual' ? 'manual' : 'autonomous';

  return {
    appEnv,
    enabled: parseBool(env.VANTS_CORE_GATEWAY_ENABLED, true),
    legacyDispatchAdapterEnabled: parseBool(env.LEGACY_DISPATCH_ADAPTER_ENABLED, appEnv !== 'production'),
    dryRun: parseBool(env.DRY_RUN, appEnv !== 'production'),
    externalActionsEnabled: parseBool(env.EXTERNAL_ACTIONS_ENABLED, false),
    approvalMode,
    authMode,
    modelProvider,
    storeMode,
    queueMode,
    gcpProjectId,
    firestoreDatabaseId: (env.FIRESTORE_DATABASE_ID || '(default)').trim(),
    firestoreEmulatorHost: (env.FIRESTORE_EMULATOR_HOST || '').trim(),
    cloudTasksQueuePath,
    cloudTasksWorkerBaseUrl,
    cloudTasksServiceAccount,
    cloudRunAudience,
    authIssuer,
    authAudience,
    jwksUrl,
    vantsBusSecret: (env.VANTS_BUS_SECRET || '').trim(),
    internalExecutorToken: (env.GATEWAY_INTERNAL_EXECUTOR_TOKEN || '').trim(),
    maxPromptLength: parsePositiveInt(env.MAX_PROMPT_LENGTH, 4000, 64),
    maxMissionTokens: parsePositiveInt(env.MAX_MISSION_TOKENS, 60000, 1000),
    maxAgentRuntimeMs: parsePositiveInt(env.MAX_AGENT_RUNTIME_MS, 45000, 500),
    maxToolCallsPerMission: parsePositiveInt(env.MAX_TOOL_CALLS_PER_MISSION, 12, 1),
    rateLimitPerMinute: parsePositiveInt(env.GATEWAY_RATE_LIMIT_PER_MINUTE, 60, 5),
  };
}
