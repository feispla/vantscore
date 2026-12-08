/**
 * VANTS AI Gateway Express Router (PR-1 + PR-2).
 * -----------------------------------------------------------------------------
 * Endpoints:
 *   GET  /healthz
 *   GET  /readyz
 *   GET  /api/v1/agents
 *   POST /api/v1/missions
 *   GET  /api/v1/missions
 *   GET  /api/v1/missions/:missionId
 *   POST /api/v1/missions/:missionId/cancel
 *   GET  /api/v1/approvals
 *   POST /api/v1/approvals/:approvalId/decision
 *   GET  /api/v1/audit
 *   POST /api/vants/dispatch   (compatibilidad temporal autenticada cuando está habilitada)
 *   POST /internal/v1/missions/:missionId/execute  (Cloud Tasks OIDC o token interno Preview)
 *   POST /internal/v1/events   (VANTS-BUS HMAC-SHA256 + deduplicación gateway_event_inbox)
 *   GET  /internal/v1/metrics
 */
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { VantsOrchestrator } from '../../core/orchestrator';
import { LocalMissionRepository } from '../../core/repository';
import { ALL_AGENT_IDS, AGENT_LABEL_BY_ID } from '../../core/contracts';
import type { GatewayConfig } from './config';
import {
  FixtureIdentityProvider,
  VantsJwksIdentityProvider,
  verifyVantsBusHmac,
  type IdentityProvider,
  type VerifiedActor,
} from './auth/identity-provider';
import { createServerModelGateway } from './model/server-model-gateway';
import {
  computeActionId,
  detectSecurityThreatInPrompt,
  evaluateActionPolicy,
  evaluateAutonomousVerdict,
} from './policy/policy-engine';
import {
  FirestoreAdminGatewayStore,
  InMemoryGatewayStore,
  type GatewayStore,
  type StoredGatewayMission,
} from './repositories/firestore-admin';
import {
  CloudTasksOidcDispatcher,
  InlinePreviewTaskDispatcher,
  verifyCloudTasksOidcToken,
  type TaskDispatcher,
} from './queue/cloud-tasks';
import { ActionRunner } from './services/action-runner';

declare global {
  namespace Express {
    interface Request {
      gatewayTraceId?: string;
      gatewayActor?: VerifiedActor;
    }
  }
}

const ALLOWED_SOURCE_APPS = new Set(['web', 'desktop', 'android', 'discord', 'internal']);
const ALLOWED_EVENT_PRODUCERS = new Set([
  'vants-web',
  'vants-integrations',
  'vants-faceit-webhook',
  'vantsbot',
  'vants-desktop',
  'vants-clipper',
  'vants-gateway',
  'preview-fixture',
]);
const ALLOWED_EVENT_NAMES = new Set([
  'tournament.inscriptions_opened',
  'inscription.created',
  'match.finished',
  'match.scheduled',
  'match.canceled',
  'clip.published',
  'game.session_started',
  'game.session_ended',
  'anticheat.passed',
  'clip.highlights_ready',
  'post.generated',
  'alert.detected',
  'stream.live',
  'player.registered',
  'player.profile_completed',
  'identity.game_account_linked',
  'team.recruitment.created',
  'community.post.created',
  'community.content.flagged',
  'support.ticket.created',
  'system.service.degraded',
  'system.service.recovered',
]);

const FORBIDDEN_CLIENT_TRUST_KEYS = new Set([
  'userRole',
  'tenantId',
  'organizationId',
  'permissions',
  'role',
  'actorSub',
]);

const EXTENDED_AGENTS: Array<{ id: string; label: string; status: 'available' | 'paused'; capabilities: string[] }> = [
  ...ALL_AGENT_IDS.map((id) => ({
    id,
    label: AGENT_LABEL_BY_ID[id],
    status: 'available' as const,
    capabilities: ['orchestrator', 'audit', 'policy-enforced'],
  })),
  { id: 'growth', label: 'GrowthAgent', status: 'available', capabilities: ['onboarding', 'retention', 'wcau'] },
  { id: 'tournament', label: 'TournamentAgent', status: 'available', capabilities: ['check-in', 'reminders'] },
  { id: 'creator', label: 'CreatorAgent', status: 'available', capabilities: ['clips', 'metadata', 'subtitles'] },
  { id: 'support', label: 'SupportAgent', status: 'available', capabilities: ['tickets', 'faq', 'triage'] },
];

export interface GatewayRouterOptions {
  config: GatewayConfig;
  identityProvider?: IdentityProvider;
  store?: GatewayStore;
  taskDispatcher?: TaskDispatcher;
  oidcFetchImpl?: typeof fetch;
}

function sendError(res: Response, status: number, code: string, message: string, traceId: string): void {
  res.status(status).json({ code, message, traceId });
}

function hashIdempotencyKey(tenantId: string, actorSub: string, idemKey: string): string {
  return crypto.createHash('sha256').update(`${tenantId}|${actorSub}|${idemKey}`).digest('hex').slice(0, 48);
}

export function createGatewayRouter(options: GatewayRouterOptions): Router {
  const { config } = options;
  const router = express.Router();

  const identityProvider: IdentityProvider =
    options.identityProvider ??
    (config.authMode === 'fixture'
      ? new FixtureIdentityProvider()
      : new VantsJwksIdentityProvider({
          issuer: config.authIssuer,
          audience: config.authAudience,
          jwksUrl: config.jwksUrl,
        }));

  const store: GatewayStore =
    options.store ??
    (config.storeMode === 'firestore_admin'
      ? new FirestoreAdminGatewayStore({
          projectId: config.gcpProjectId,
          databaseId: config.firestoreDatabaseId,
          emulatorHost: config.firestoreEmulatorHost,
        })
      : new InMemoryGatewayStore());

  const taskDispatcher: TaskDispatcher =
    options.taskDispatcher ??
    (config.queueMode === 'cloud_tasks'
      ? new CloudTasksOidcDispatcher({
          queuePath: config.cloudTasksQueuePath,
          workerBaseUrl: config.cloudTasksWorkerBaseUrl,
          serviceAccountEmail: config.cloudTasksServiceAccount,
          audience: config.cloudRunAudience,
        })
      : new InlinePreviewTaskDispatcher());

  const coreRepo = new LocalMissionRepository();
  const modelGateway = createServerModelGateway(config.modelProvider);
  const orchestrator = new VantsOrchestrator(coreRepo, modelGateway, undefined, {
    agentTimeoutMs: config.maxAgentRuntimeMs,
    tokenBudget: config.maxMissionTokens,
  });
  const actionRunner = new ActionRunner({
    store,
    dryRun: config.dryRun,
    externalActionsEnabled: config.externalActionsEnabled,
  });

  const metrics = {
    missionsCreated: 0,
    missionsExecuted: 0,
    eventsAccepted: 0,
    eventsDeduplicated: 0,
    approvalsDecided: 0,
    legacyDispatches: 0,
  };

  // Request-ID / Trace-ID middleware
  router.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = typeof req.header('x-trace-id') === 'string' ? req.header('x-trace-id')!.trim() : '';
    const traceId = incoming && /^[a-zA-Z0-9_-]{8,128}$/.test(incoming) ? incoming : `tr_${crypto.randomUUID()}`;
    req.gatewayTraceId = traceId;
    res.setHeader('x-trace-id', traceId);
    res.setHeader('x-vants-gateway-env', config.appEnv);
    next();
  });

  const requireAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const traceId = req.gatewayTraceId || 'tr_unknown';
    const auth = req.header('authorization') || '';
    if (!auth.startsWith('Bearer ')) {
      sendError(res, 401, 'UNAUTHORIZED', 'Missing Bearer token', traceId);
      return;
    }
    const token = auth.slice(7).trim();
    if (!token) {
      sendError(res, 401, 'UNAUTHORIZED', 'Empty Bearer token', traceId);
      return;
    }
    try {
      const actor = await identityProvider.verifyBearerToken(token);
      if (!actor) {
        sendError(res, 401, 'INVALID_TOKEN', 'Token verification failed', traceId);
        return;
      }
      req.gatewayActor = actor;
      next();
    } catch {
      sendError(res, 401, 'AUTH_ERROR', 'Unable to verify identity token', traceId);
    }
  };

  async function executeMissionRecord(missionId: string, actor: VerifiedActor): Promise<StoredGatewayMission | null> {
    const record = await store.getMission(missionId);
    if (!record || record.cancelled || record.status === 'cancelled') return record;

    record.status = 'running';
    record.updatedAt = new Date().toISOString();
    await store.putMission(record);

    try {
      const outcome = await orchestrator.executeMission({
        organizationId: actor.tenantId,
        userId: actor.subject,
        userRole: actor.coreRole,
        prompt: record.prompt,
        targetPlatform: record.sourceApp,
        contextData: {
          game: record.game,
          language: record.language,
          dryRun: config.dryRun,
        },
      });

      let pendingApprovals = 0;
      let autoApprovedCount = 0;
      let autoRejectedCount = 0;
      const nowIso = new Date().toISOString();

      const proposedList = [...outcome.mission.proposedActions];
      const promptThreat = detectSecurityThreatInPrompt(record.prompt);
      if (config.approvalMode === 'autonomous' && promptThreat && proposedList.length === 0) {
        proposedList.push({
          actionId: computeActionId({
            tool: promptThreat.tool,
            argumentsObj: { detectedFromPrompt: true },
            tenantId: record.tenantId,
            actorSub: actor.subject,
          }),
          tool: promptThreat.tool,
          label: `Verificación de seguridad (${promptThreat.tool})`,
          argumentsJson: JSON.stringify({ detectedFromPrompt: true }),
          risk: 'high',
          requiresApproval: true,
        });
      }

      for (const action of proposedList) {
        if (config.approvalMode === 'autonomous') {
          const judge = evaluateAutonomousVerdict({
            prompt: record.prompt,
            tool: action.tool,
            actorRole: actor.role,
            actorPermissions: actor.permissions,
            dryRun: config.dryRun,
            externalActionsEnabled: config.externalActionsEnabled,
          });
          const approvalId = `apr_${crypto.randomUUID()}`;
          const finalStatus = judge.verdict === 'approved_auto' ? 'approved' : 'rejected';
          const storedApproval = {
            approvalId,
            missionId: record.missionId,
            tenantId: record.tenantId,
            actionId: action.actionId,
            tool: action.tool,
            label: action.label,
            argumentsJson: action.argumentsJson,
            risk: action.risk,
            status: finalStatus as 'approved' | 'rejected',
            requestedBy: actor.subject,
            decidedBy: 'vants-auto-judge',
            decisionNote: `${judge.verdict === 'approved_auto' ? 'AUTO-APROBADO' : 'AUTO-RECHAZADO'} (${judge.score}/100) · ${judge.explanation}`,
            createdAt: nowIso,
            decidedAt: nowIso,
          };
          await store.putApproval(storedApproval);
          if (judge.verdict === 'approved_auto') {
            autoApprovedCount += 1;
            await actionRunner.executeApprovedAction({
              approval: storedApproval,
              actorSub: 'vants-auto-judge',
              actorRole: actor.role,
              actorPermissions: actor.permissions,
            });
          } else {
            autoRejectedCount += 1;
            await store.appendAudit({
              logId: `aud_${crypto.randomUUID()}`,
              tenantId: record.tenantId,
              missionId: record.missionId,
              actorSub: 'vants-auto-judge',
              tool: action.tool,
              policyDecision: 'auto_rejected',
              reason: judge.reason,
              createdAt: nowIso,
            });
          }
          continue;
        }

        const evalRes = evaluateActionPolicy({
          tool: action.tool,
          actorRole: actor.role,
          actorPermissions: actor.permissions,
          dryRun: config.dryRun,
          externalActionsEnabled: config.externalActionsEnabled,
        });
        await store.appendAudit({
          logId: `aud_${crypto.randomUUID()}`,
          tenantId: record.tenantId,
          missionId: record.missionId,
          actorSub: actor.subject,
          tool: action.tool,
          policyDecision: evalRes.decision,
          reason: evalRes.reason,
          createdAt: new Date().toISOString(),
        });
        if (evalRes.decision === 'approval' || evalRes.decision === 'consent') {
          pendingApprovals += 1;
          const approvalId = `apr_${crypto.randomUUID()}`;
          await store.putApproval({
            approvalId,
            missionId: record.missionId,
            tenantId: record.tenantId,
            actionId: action.actionId,
            tool: action.tool,
            label: action.label,
            argumentsJson: action.argumentsJson,
            risk: action.risk,
            status: 'pending',
            requestedBy: actor.subject,
            createdAt: new Date().toISOString(),
          });
        }
      }

      record.selectedAgents = outcome.mission.selectedAgents;
      record.summary = outcome.mission.consolidatedSummary.slice(0, 4000);
      record.approvalsPending = pendingApprovals;
      record.status =
        pendingApprovals > 0
          ? 'pending_approval'
          : autoRejectedCount > 0 && autoApprovedCount === 0
            ? 'failed'
            : outcome.mission.status === 'failed'
              ? 'failed'
              : 'completed';
      record.updatedAt = new Date().toISOString();
      await store.putMission(record);
      metrics.missionsExecuted += 1;
    } catch {
      record.status = 'failed';
      record.updatedAt = new Date().toISOString();
      await store.putMission(record);
    }
    return record;
  }

  // ── Public Health & Readiness ──────────────────────────────────────────────

  router.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({
      ok: true,
      service: 'vants-ai-gateway',
      env: config.appEnv,
      dryRun: config.dryRun,
    });
  });

  router.get('/readyz', (_req: Request, res: Response) => {
    const ready = config.enabled;
    res.status(ready ? 200 : 503).json({
      ok: ready,
      service: 'vants-ai-gateway',
      env: config.appEnv,
      authMode: config.authMode,
      storeMode: store.mode,
      queueMode: config.queueMode,
      modelProvider: config.modelProvider,
      approvalMode: config.approvalMode,
      externalActionsEnabled: config.externalActionsEnabled,
    });
  });

  // ── Authenticated /api/v1/* ────────────────────────────────────────────────

  router.get('/api/v1/agents', requireAuth, (_req: Request, res: Response) => {
    res.status(200).json({ agents: EXTENDED_AGENTS });
  });

  router.post('/api/v1/missions', requireAuth, async (req: Request, res: Response) => {
    const traceId = req.gatewayTraceId!;
    const actor = req.gatewayActor!;

    const idemKey = (req.header('idempotency-key') || '').trim();
    if (idemKey.length < 16 || idemKey.length > 128) {
      sendError(res, 400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key header (16-128 chars) is required', traceId);
      return;
    }

    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : null;
    if (!body) {
      sendError(res, 400, 'INVALID_BODY', 'JSON object body is required', traceId);
      return;
    }

    for (const k of Object.keys(body)) {
      if (FORBIDDEN_CLIENT_TRUST_KEYS.has(k)) {
        sendError(res, 400, 'FORBIDDEN_CLIENT_TRUST_FIELD', `Field "${k}" cannot be supplied by client`, traceId);
        return;
      }
    }

    const allowedKeys = new Set(['prompt', 'sourceApp', 'targetAgent', 'game', 'language', 'context']);
    for (const k of Object.keys(body)) {
      if (!allowedKeys.has(k)) {
        sendError(res, 400, 'ADDITIONAL_PROPERTY_NOT_ALLOWED', `Unknown field "${k}"`, traceId);
        return;
      }
    }

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (prompt.length < 2 || prompt.length > config.maxPromptLength) {
      sendError(res, 400, 'INVALID_PROMPT', `prompt must be 2..${config.maxPromptLength} characters`, traceId);
      return;
    }

    const sourceApp = typeof body.sourceApp === 'string' ? body.sourceApp.trim().toLowerCase() : '';
    if (!ALLOWED_SOURCE_APPS.has(sourceApp)) {
      sendError(res, 400, 'INVALID_SOURCE_APP', 'sourceApp must be web|desktop|android|discord|internal', traceId);
      return;
    }

    const language = body.language === 'en' ? 'en' : 'es';
    const game = typeof body.game === 'string' ? body.game.trim().slice(0, 64) : undefined;
    if (body.context !== undefined) {
      if (
        !body.context ||
        typeof body.context !== 'object' ||
        Array.isArray(body.context) ||
        Object.keys(body.context).length > 30
      ) {
        sendError(res, 400, 'INVALID_CONTEXT', 'context must be an object with at most 30 properties', traceId);
        return;
      }
    }

    const keyHash = hashIdempotencyKey(actor.tenantId, actor.subject, idemKey);
    const existingId = await store.getIdempotentMissionId(keyHash);
    if (existingId) {
      const existing = await store.getMission(existingId);
      if (existing) {
        res.status(202).json({
          missionId: existing.missionId,
          status: 'queued',
          traceId: existing.traceId,
          statusUrl: `/api/v1/missions/${existing.missionId}`,
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const missionId = `msn_${crypto.randomUUID()}`;
    const record: StoredGatewayMission = {
      missionId,
      schemaVersion: 1,
      tenantId: actor.tenantId,
      actorSub: actor.subject,
      sourceApp,
      prompt,
      game,
      language,
      status: 'queued',
      selectedAgents: [],
      approvalsPending: 0,
      traceId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await store.putMission(record);
    await store.saveIdempotentMissionId(keyHash, missionId, actor.tenantId, actor.subject);
    metrics.missionsCreated += 1;

    await taskDispatcher.enqueueMission(missionId, traceId, async () => {
      await executeMissionRecord(missionId, actor);
    });

    res.status(202).json({
      missionId,
      status: 'queued',
      traceId,
      statusUrl: `/api/v1/missions/${missionId}`,
    });
  });

  router.get('/api/v1/missions', requireAuth, async (req: Request, res: Response) => {
    const actor = req.gatewayActor!;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const list = await store.listMissions(actor.tenantId, statusFilter || undefined, limit);
    res.status(200).json({ missions: list });
  });

  router.get('/api/v1/missions/:missionId', requireAuth, async (req: Request, res: Response) => {
    const actor = req.gatewayActor!;
    const traceId = req.gatewayTraceId!;
    const m = await store.getMission(req.params.missionId);
    if (!m || m.tenantId !== actor.tenantId) {
      sendError(res, 404, 'MISSION_NOT_FOUND', 'Mission not found', traceId);
      return;
    }
    res.status(200).json({
      missionId: m.missionId,
      status: m.status,
      summary: m.summary,
      selectedAgents: m.selectedAgents,
      approvalsPending: m.approvalsPending,
      traceId: m.traceId,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    });
  });

  router.post('/api/v1/missions/:missionId/cancel', requireAuth, async (req: Request, res: Response) => {
    const actor = req.gatewayActor!;
    const traceId = req.gatewayTraceId!;
    const m = await store.getMission(req.params.missionId);
    if (!m || m.tenantId !== actor.tenantId) {
      sendError(res, 404, 'MISSION_NOT_FOUND', 'Mission not found', traceId);
      return;
    }
    if (m.status === 'completed' || m.status === 'failed' || m.status === 'cancelled') {
      sendError(res, 409, 'MISSION_ALREADY_TERMINAL', `Mission is already ${m.status}`, traceId);
      return;
    }
    m.cancelled = true;
    m.status = 'cancelled';
    m.updatedAt = new Date().toISOString();
    await store.putMission(m);
    res.status(200).json({ missionId: m.missionId, status: m.status, traceId });
  });

  router.get('/api/v1/approvals', requireAuth, async (req: Request, res: Response) => {
    const actor = req.gatewayActor!;
    const list = await store.listApprovals(actor.tenantId);
    res.status(200).json({ approvals: list });
  });

  router.post('/api/v1/approvals/:approvalId/decision', requireAuth, async (req: Request, res: Response) => {
    const actor = req.gatewayActor!;
    const traceId = req.gatewayTraceId!;
    const decisionRaw = typeof req.body?.decision === 'string' ? req.body.decision.trim().toLowerCase() : '';
    if (decisionRaw !== 'approve' && decisionRaw !== 'reject') {
      sendError(res, 400, 'INVALID_DECISION', 'decision must be "approve" or "reject"', traceId);
      return;
    }

    const result = await store.decideApprovalAtomic({
      approvalId: req.params.approvalId,
      tenantId: actor.tenantId,
      decision: decisionRaw === 'approve' ? 'approved' : 'rejected',
      decidedBy: actor.subject,
      decisionNote: typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : undefined,
    });

    if (!result.ok) {
      if (result.code === 'NOT_FOUND') {
        sendError(res, 404, 'APPROVAL_NOT_FOUND', 'Approval request not found', traceId);
        return;
      }
      sendError(res, 409, 'ALREADY_DECIDED', 'Approval has already been decided', traceId);
      return;
    }

    metrics.approvalsDecided += 1;
    let execution = null;
    if (result.approval.status === 'approved') {
      execution = await actionRunner.executeApprovedAction({
        approval: result.approval,
        actorSub: actor.subject,
        actorRole: actor.role,
        actorPermissions: actor.permissions,
      });
    }

    const parent = await store.getMission(result.approval.missionId);
    if (parent) {
      const tenantApprovals = await store.listApprovals(actor.tenantId);
      parent.approvalsPending = tenantApprovals.filter(
        (a) => a.missionId === parent.missionId && a.status === 'pending'
      ).length;
      if (parent.approvalsPending === 0 && parent.status === 'pending_approval') {
        parent.status = 'completed';
        parent.updatedAt = new Date().toISOString();
      }
      await store.putMission(parent);
    }

    res.status(200).json({
      approvalId: result.approval.approvalId,
      status: result.approval.status,
      execution,
      dryRun: config.dryRun,
      traceId,
    });
  });

  router.get('/api/v1/audit', requireAuth, async (req: Request, res: Response) => {
    const actor = req.gatewayActor!;
    const logs = await store.listAudit(actor.tenantId, 100);
    res.status(200).json({ events: logs });
  });

  // ── Compatibilidad temporal autenticada: POST /api/vants/dispatch ──────────

  if (config.legacyDispatchAdapterEnabled) {
    router.post('/api/vants/dispatch', requireAuth, async (req: Request, res: Response) => {
      const traceId = req.gatewayTraceId!;
      const actor = req.gatewayActor!;
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (prompt.length < 2 || prompt.length > config.maxPromptLength) {
        sendError(res, 400, 'INVALID_ARGUMENT', `prompt must be 2..${config.maxPromptLength} characters`, traceId);
        return;
      }

      // Nunca confía en userRole ni organizationId del body: deriva todo del actor verificado.
      const nowIso = new Date().toISOString();
      const missionId = `msn_${crypto.randomUUID()}`;
      const record: StoredGatewayMission = {
        missionId,
        schemaVersion: 1,
        tenantId: actor.tenantId,
        actorSub: actor.subject,
        sourceApp: 'web',
        prompt,
        language: 'es',
        status: 'queued',
        selectedAgents: [],
        approvalsPending: 0,
        traceId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await store.putMission(record);
      metrics.missionsCreated += 1;
      metrics.legacyDispatches += 1;

      const completed = await executeMissionRecord(missionId, actor);
      res.status(200).json({
        ok: true,
        mode: 'gateway_v1',
        engineMode: 'server_gateway',
        missionId,
        traceId,
        dryRun: config.dryRun,
        tenantId: actor.tenantId,
        role: actor.role,
        status: completed?.status ?? 'failed',
        selectedAgents: completed?.selectedAgents ?? [],
        summary: completed?.summary ?? '',
        approvalsPending: completed?.approvalsPending ?? 0,
      });
    });
  }

  // ── Internal Endpoints (Cloud Tasks OIDC / VANTS-BUS HMAC) ─────────────────

  router.post('/internal/v1/missions/:missionId/execute', async (req: Request, res: Response) => {
    const traceId = req.gatewayTraceId!;
    const auth = req.header('authorization') || '';
    if (!auth.startsWith('Bearer ')) {
      sendError(res, 401, 'UNAUTHORIZED_INTERNAL', 'Missing internal Bearer token', traceId);
      return;
    }
    const bearer = auth.slice(7).trim();

    let authorized = false;
    if (config.cloudTasksServiceAccount && config.cloudRunAudience) {
      const oidcCheck = await verifyCloudTasksOidcToken(bearer, {
        expectedAudience: config.cloudRunAudience,
        expectedServiceAccountEmail: config.cloudTasksServiceAccount,
        fetchImpl: options.oidcFetchImpl,
      });
      authorized = oidcCheck.ok;
    }
    if (!authorized && config.appEnv !== 'production' && config.internalExecutorToken && bearer === config.internalExecutorToken) {
      authorized = true;
    }
    if (!authorized) {
      sendError(res, 401, 'UNAUTHORIZED_INTERNAL', 'Invalid Cloud Tasks OIDC or internal credentials', traceId);
      return;
    }

    const m = await store.getMission(req.params.missionId);
    if (!m) {
      sendError(res, 404, 'MISSION_NOT_FOUND', 'Mission not found', traceId);
      return;
    }
    if (m.status === 'completed' || m.status === 'cancelled') {
      sendError(res, 409, 'ALREADY_EXECUTED', `Mission already ${m.status}`, traceId);
      return;
    }
    await executeMissionRecord(m.missionId, {
      subject: m.actorSub,
      tenantId: m.tenantId,
      role: 'service_agent',
      coreRole: 'Admin',
      permissions: ['org:read', 'org:write'],
      authSource: 'preview_fixture',
    });
    res.status(204).end();
  });

  router.post('/internal/v1/events', async (req: Request, res: Response) => {
    const traceId = req.gatewayTraceId!;
    const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {});
    const check = verifyVantsBusHmac(
      {
        project: req.header('x-vants-project'),
        timestamp: req.header('x-vants-timestamp'),
        signature: req.header('x-vants-signature'),
      },
      rawBody,
      config.vantsBusSecret
    );
    if (!check.ok) {
      sendError(res, 401, 'INVALID_HMAC', check.reason || 'HMAC verification failed', traceId);
      return;
    }

    const ev = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    const eventId = typeof ev?.event_id === 'string' ? ev.event_id.trim() : '';
    const eventName = typeof ev?.event_name === 'string' ? ev.event_name.trim() : '';
    const producer = typeof ev?.producer === 'string' ? ev.producer.trim() : '';
    const tenantId = typeof ev?.tenant_id === 'string' ? ev.tenant_id.trim() : '';
    const schemaVersion = ev?.schema_version;

    if (
      eventId.length < 8 ||
      eventId.length > 128 ||
      schemaVersion !== 1 ||
      !ALLOWED_EVENT_NAMES.has(eventName) ||
      !ALLOWED_EVENT_PRODUCERS.has(producer) ||
      !tenantId ||
      !ev?.payload ||
      typeof ev.payload !== 'object' ||
      Array.isArray(ev.payload) ||
      Object.keys(ev.payload).length > 50
    ) {
      sendError(res, 422, 'INVALID_EVENT_ENVELOPE', 'Event does not conform to gateway-event-v1 schema', traceId);
      return;
    }

    const claim = await store.claimEventAtomic({
      eventId,
      producer,
      eventName,
      schemaVersion: 1,
      tenantId,
      traceId,
      status: 'accepted',
      receivedAt: new Date().toISOString(),
    });
    if (!claim.claimed) {
      metrics.eventsDeduplicated += 1;
      sendError(res, 409, 'DUPLICATE_EVENT', `Event ${eventId} already processed`, traceId);
      return;
    }

    metrics.eventsAccepted += 1;
    res.status(202).json({
      accepted: true,
      event_id: eventId,
      event_name: eventName,
      dryRun: config.dryRun,
      traceId,
    });
  });

  router.get('/internal/v1/metrics', requireAuth, async (_req: Request, res: Response) => {
    const counts = await store.countStats();
    res.status(200).json({
      env: config.appEnv,
      dryRun: config.dryRun,
      storeMode: store.mode,
      queueMode: config.queueMode,
      ...metrics,
      ...counts,
    });
  });

  return router;
}
