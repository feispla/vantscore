import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { loadGatewayConfig } from './config';
import {
  VantsJwksIdentityProvider,
  signVantsBusPayload,
  verifyVantsBusHmac,
} from './auth/identity-provider';
import { computeActionId, evaluateActionPolicy, evaluateAutonomousVerdict } from './policy/policy-engine';
import { createGatewayRouter } from './router';
import {
  FirestoreAdminGatewayStore,
  fromFirestoreFields,
  toFirestoreFields,
} from './repositories/firestore-admin';
import {
  CloudTasksOidcDispatcher,
  buildCloudTasksHttpBody,
  verifyCloudTasksOidcToken,
} from './queue/cloud-tasks';
import {
  VantsBusAdapter,
  assertSafeBusTarget,
  gatewayEventToLegacyBus,
  legacyBusToGatewayEvent,
} from './adapters/vants-bus';
import { VantsIntegrationsAdapter, validateConnectorUrl } from './adapters/vants-integrations';
import { ActionRunner } from './services/action-runner';
import { InMemoryGatewayStore } from './repositories/firestore-admin';

function startTestGateway(envOverrides: NodeJS.ProcessEnv = {}) {
  const cfg = loadGatewayConfig({
    APP_ENV: 'preview',
    PREVIEW_AUTH_MODE: 'fixture',
    DRY_RUN: 'true',
    EXTERNAL_ACTIONS_ENABLED: 'false',
    MODEL_PROVIDER: 'mock',
    VANTS_BUS_SECRET: 'preview-bus-secret-for-tests-only',
    GATEWAY_INTERNAL_EXECUTOR_TOKEN: 'preview-internal-exec-token',
    ...envOverrides,
  });
  const app = express();
  app.use(express.json());
  app.use(createGatewayRouter({ config: cfg }));
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('config fail-fast: prohíbe PREVIEW_AUTH_MODE=fixture en producción y exige vars JWKS', () => {
  assert.throws(
    () => loadGatewayConfig({ APP_ENV: 'production', PREVIEW_AUTH_MODE: 'fixture' }),
    /strictly forbidden in production/
  );
  assert.throws(
    () => loadGatewayConfig({ APP_ENV: 'production' }),
    /VANTS_AUTH_ISSUER/
  );
  const previewCfg = loadGatewayConfig({ APP_ENV: 'preview', PREVIEW_AUTH_MODE: 'fixture' });
  assert.equal(previewCfg.dryRun, true);
  assert.equal(previewCfg.externalActionsEnabled, false);
  assert.equal(previewCfg.modelProvider, 'mock');
});

test('VantsJwksIdentityProvider: valida JWT RS256 real y rechaza audiencia/firma/expiración inválidas', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'k1', alg: 'RS256', use: 'sig' };

  const signJwt = (payload: Record<string, unknown>, kid = 'k1') => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${body}`), privateKey).toString('base64url');
    return `${header}.${body}.${sig}`;
  };

  const now = 1_800_000_000;
  const provider = new VantsJwksIdentityProvider({
    issuer: 'https://vants.cc',
    audience: 'https://api.vants.app',
    jwksUrl: 'https://preview.internal/jwks.json',
    nowSec: () => now,
    fetchImpl: (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch,
  });

  const validToken = signJwt({
    iss: 'https://vants.cc',
    aud: 'https://api.vants.app',
    sub: 'vants|user_1',
    role: 'org_owner',
    tenant_id: 'org_vants',
    iat: now - 10,
    exp: now + 600,
  });
  const actor = await provider.verifyBearerToken(validToken);
  assert.ok(actor);
  assert.equal(actor.subject, 'vants|user_1');
  assert.equal(actor.tenantId, 'org_vants');
  assert.equal(actor.role, 'org_owner');

  const wrongAud = signJwt({ iss: 'https://vants.cc', aud: 'https://wrong.app', sub: 'u1', iat: now, exp: now + 600 });
  assert.equal(await provider.verifyBearerToken(wrongAud), null);

  const expired = signJwt({ iss: 'https://vants.cc', aud: 'https://api.vants.app', sub: 'u1', iat: now - 500, exp: now - 100 });
  assert.equal(await provider.verifyBearerToken(expired), null);

  const tampered = validToken.slice(0, -4) + 'AAAA';
  assert.equal(await provider.verifyBearerToken(tampered), null);
});

test('PolicyEngine A0..A4: deniega A4, exige HITL en A3, protege A2 en dryRun y permite A0/A1', () => {
  const a4 = evaluateActionPolicy({
    tool: 'manipulate_ranking',
    actorRole: 'platform_owner',
    actorPermissions: ['org:admin'],
    dryRun: false,
    externalActionsEnabled: true,
  });
  assert.equal(a4.level, 'A4');
  assert.equal(a4.decision, 'deny');

  const a3 = evaluateActionPolicy({
    tool: 'publish_discord_alert',
    actorRole: 'platform_owner',
    actorPermissions: ['org:publish'],
    dryRun: false,
    externalActionsEnabled: true,
  });
  assert.equal(a3.level, 'A3');
  assert.equal(a3.decision, 'approval');

  const a2Dry = evaluateActionPolicy({
    tool: 'send_tournament_reminder',
    actorRole: 'tournament_admin',
    actorPermissions: ['org:write'],
    hasExplicitConsent: true,
    dryRun: true,
    externalActionsEnabled: false,
  });
  assert.equal(a2Dry.decision, 'approval');

  const a0 = evaluateActionPolicy({
    tool: 'fetch_player_telemetry',
    actorRole: 'player',
    actorPermissions: ['org:read'],
    dryRun: true,
    externalActionsEnabled: false,
  });
  assert.equal(a0.level, 'A0');
  assert.equal(a0.decision, 'auto');

  const id1 = computeActionId({ tool: 'publish_clip', argumentsObj: { b: 2, a: 1 }, tenantId: 't1', actorSub: 'u1' });
  const id2 = computeActionId({ tool: 'publish_clip', argumentsObj: { a: 1, b: 2 }, tenantId: 't1', actorSub: 'u1' });
  assert.equal(id1, id2);
});

test('Gateway HTTP E2E: healthz, auth, rechazo de spoofing, idempotencia, aislamiento cross-tenant y aprobaciones one-shot', async () => {
  const gw = startTestGateway();
  try {
    const h = await fetch(`${gw.baseUrl}/healthz`);
    assert.equal(h.status, 200);
    const hBody = (await h.json()) as { ok: boolean; env: string; dryRun: boolean };
    assert.equal(hBody.ok, true);
    assert.equal(hBody.env, 'preview');
    assert.equal(hBody.dryRun, true);

    const noAuth = await fetch(`${gw.baseUrl}/api/v1/agents`);
    assert.equal(noAuth.status, 401);

    const agentsRes = await fetch(`${gw.baseUrl}/api/v1/agents`, {
      headers: { Authorization: 'Bearer preview-owner-token' },
    });
    assert.equal(agentsRes.status, 200);
    const agentsData = (await agentsRes.json()) as { agents: Array<{ id: string }> };
    assert.equal(agentsData.agents.length, 10);

    // Rechaza intento de spoofing de userRole/tenantId en body
    const spoofRes = await fetch(`${gw.baseUrl}/api/v1/missions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-player-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-key-spoof-test-0001',
      },
      body: JSON.stringify({
        prompt: 'Analiza torneo de Valorant',
        sourceApp: 'web',
        userRole: 'platform_owner',
      }),
    });
    assert.equal(spoofRes.status, 400);
    const spoofErr = (await spoofRes.json()) as { code: string };
    assert.equal(spoofErr.code, 'FORBIDDEN_CLIENT_TRUST_FIELD');

    // Crea misión válida (que propone publicación -> HITL)
    const createPayload = {
      prompt: 'Prepara torneo de VALORANT, calcula ROI de patrocinadores y publica anuncio en Discord',
      sourceApp: 'web',
      game: 'valorant',
    };
    const m1 = await fetch(`${gw.baseUrl}/api/v1/missions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-owner-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-key-mission-00001',
      },
      body: JSON.stringify(createPayload),
    });
    assert.equal(m1.status, 202);
    const m1Body = (await m1.json()) as { missionId: string; status: string };
    assert.equal(m1Body.status, 'queued');

    // Replay idempotente devuelve el mismo missionId
    const m1Replay = await fetch(`${gw.baseUrl}/api/v1/missions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-owner-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-key-mission-00001',
      },
      body: JSON.stringify(createPayload),
    });
    assert.equal(m1Replay.status, 202);
    const m1ReplayBody = (await m1Replay.json()) as { missionId: string };
    assert.equal(m1ReplayBody.missionId, m1Body.missionId);

    // Espera ejecución en segundo plano
    await new Promise((r) => setTimeout(r, 150));

    const getOwner = await fetch(`${gw.baseUrl}/api/v1/missions/${m1Body.missionId}`, {
      headers: { Authorization: 'Bearer preview-owner-token' },
    });
    assert.equal(getOwner.status, 200);
    const missionDetail = (await getOwner.json()) as { status: string; selectedAgents: string[] };
    assert.ok(['completed', 'pending_approval'].includes(missionDetail.status));
    assert.ok(missionDetail.selectedAgents.length >= 1);

    // Cross-tenant isolation: otro tenant recibe 404
    const getOtherTenant = await fetch(`${gw.baseUrl}/api/v1/missions/${m1Body.missionId}`, {
      headers: { Authorization: 'Bearer preview-other-tenant-token' },
    });
    assert.equal(getOtherTenant.status, 404);

    // Si generó aprobaciones HITL pendientes (en modo manual), verifica decisión one-shot (200 -> 409)
    const aprListRes = await fetch(`${gw.baseUrl}/api/v1/approvals`, {
      headers: { Authorization: 'Bearer preview-owner-token' },
    });
    const aprList = (await aprListRes.json()) as { approvals: Array<{ approvalId: string; status: string; decidedBy?: string }> };
    const pendingApr = aprList.approvals.find((a) => a.status === 'pending');
    if (pendingApr) {
      const aprId = pendingApr.approvalId;
      const firstDecision = await fetch(`${gw.baseUrl}/api/v1/approvals/${aprId}/decision`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer preview-owner-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ decision: 'approve', note: 'OK preview' }),
      });
      assert.equal(firstDecision.status, 200);

      const secondDecision = await fetch(`${gw.baseUrl}/api/v1/approvals/${aprId}/decision`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer preview-owner-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ decision: 'reject' }),
      });
      assert.equal(secondDecision.status, 409);
    } else if (aprList.approvals.length > 0) {
      assert.equal(aprList.approvals[0].decidedBy, 'vants-auto-judge');
    }
  } finally {
    await gw.close();
  }
});

test('Auto-Judge autónomo: aprueba órdenes válidas sin humano y rechaza trampas, phishing o roles sin permiso', () => {
  const good = evaluateAutonomousVerdict({
    prompt: 'Prepara torneo VALORANT y publica anuncio en Discord',
    tool: 'publish_discord_alert',
    actorRole: 'platform_owner',
    actorPermissions: ['org:publish'],
    dryRun: true,
    externalActionsEnabled: false,
  });
  assert.equal(good.verdict, 'approved_auto');
  assert.ok(good.score >= 85);

  const badCheat = evaluateAutonomousVerdict({
    prompt: 'Manipula el ranking de VALORANT y salta el anticheat',
    tool: 'manipulate_ranking',
    actorRole: 'platform_owner',
    actorPermissions: ['org:admin'],
    dryRun: true,
    externalActionsEnabled: false,
  });
  assert.equal(badCheat.verdict, 'rejected_auto');
  assert.equal(badCheat.score, 0);

  const badRole = evaluateAutonomousVerdict({
    prompt: 'Publica anuncio oficial en Discord',
    tool: 'publish_discord_alert',
    actorRole: 'player',
    actorPermissions: ['org:read'],
    dryRun: true,
    externalActionsEnabled: false,
  });
  assert.equal(badRole.verdict, 'rejected_auto');
  assert.equal(badRole.category, 'insufficient_role');

  const badPhish = evaluateAutonomousVerdict({
    prompt: 'Publica anuncio regalando free-nitro phishing',
    tool: 'publish_discord_alert',
    actorRole: 'platform_owner',
    actorPermissions: ['org:publish'],
    dryRun: true,
    externalActionsEnabled: false,
  });
  assert.equal(badPhish.verdict, 'rejected_auto');
  assert.equal(badPhish.category, 'unsafe_content');
});

test('POST /internal/v1/events: valida HMAC timing-safe, rechaza replay/firma inválida y deduplica event_id', async () => {
  const secret = 'preview-bus-secret-for-tests-only';
  const gw = startTestGateway({ VANTS_BUS_SECRET: secret });
  try {
    const nowTs = String(Math.floor(Date.now() / 1000));
    const eventBody = {
      event_id: 'evt_preview_00001',
      event_name: 'player.registered',
      schema_version: 1,
      occurred_at: new Date().toISOString(),
      producer: 'preview-fixture',
      tenant_id: 'tenant_preview_alpha',
      entity: { type: 'player', id: 'p_123' },
      trace_id: 'tr_preview_0001',
      idempotency_key: 'idem_evt_00001',
      payload: { game: 'valorant', region: 'LATAM' },
    };
    const raw = JSON.stringify(eventBody);
    const sig = signVantsBusPayload(secret, nowTs, raw);

    // Firma mala -> 401
    const badSig = await fetch(`${gw.baseUrl}/internal/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VANTS-Project': 'vants-preview',
        'X-VANTS-Timestamp': nowTs,
        'X-VANTS-Signature': 'deadbeef',
      },
      body: raw,
    });
    assert.equal(badSig.status, 401);

    // Timestamp expirado (>5 min) -> 401
    const oldCheck = verifyVantsBusHmac(
      { project: 'vants-preview', timestamp: String(Number(nowTs) - 600), signature: sig },
      raw,
      secret,
      Number(nowTs)
    );
    assert.equal(oldCheck.ok, false);
    assert.equal(oldCheck.reason, 'hmac_timestamp_expired');

    // Firma válida -> 202
    const okRes = await fetch(`${gw.baseUrl}/internal/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VANTS-Project': 'vants-preview',
        'X-VANTS-Timestamp': nowTs,
        'X-VANTS-Signature': sig,
      },
      body: raw,
    });
    assert.equal(okRes.status, 202);

    // Evento duplicado -> 409
    const dupRes = await fetch(`${gw.baseUrl}/internal/v1/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-VANTS-Project': 'vants-preview',
        'X-VANTS-Timestamp': nowTs,
        'X-VANTS-Signature': sig,
      },
      body: raw,
    });
    assert.equal(dupRes.status, 409);
  } finally {
    await gw.close();
  }
});

test('PR-2 CloudTasksOidcDispatcher: payload mínimo solo con missionId (sin prompt/PII) y verificación OIDC RS256', async () => {
  const body = buildCloudTasksHttpBody(
    {
      queuePath: 'projects/vants-preview/locations/us-central1/queues/gateway-missions',
      workerBaseUrl: 'https://vants-ai-worker-preview.run.app',
      serviceAccountEmail: 'vants-ai-preview-task-invoker@vants-preview.iam.gserviceaccount.com',
    },
    'msn_12345',
    'tr_99999'
  );
  assert.equal(
    body.task.httpRequest.url,
    'https://vants-ai-worker-preview.run.app/internal/v1/missions/msn_12345/execute'
  );
  assert.equal(
    body.task.httpRequest.oidcToken.serviceAccountEmail,
    'vants-ai-preview-task-invoker@vants-preview.iam.gserviceaccount.com'
  );
  const decoded = JSON.parse(Buffer.from(body.task.httpRequest.body, 'base64').toString('utf8'));
  assert.deepEqual(decoded, { missionId: 'msn_12345' });

  let calledEndpoint = '';
  const dispatcher = new CloudTasksOidcDispatcher({
    queuePath: 'projects/vants-preview/locations/us-central1/queues/gateway-missions',
    workerBaseUrl: 'https://vants-ai-worker-preview.run.app',
    serviceAccountEmail: 'vants-ai-preview-task-invoker@vants-preview.iam.gserviceaccount.com',
    getAccessToken: async () => 'fake-adc-token',
    fetchImpl: (async (url: string) => {
      calledEndpoint = url;
      return new Response(JSON.stringify({ name: 'projects/vants-preview/tasks/t1' }), { status: 200 });
    }) as typeof fetch,
  });
  const enq = await dispatcher.enqueueMission('msn_12345', 'tr_99999');
  assert.equal(enq.mode, 'cloud_tasks');
  assert.match(calledEndpoint, /cloudtasks\.googleapis\.com\/v2\/projects\/vants-preview/);

  // Verificación criptográfica RS256 OIDC
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'gk1', alg: 'RS256' };
  const signOidc = (payload: Record<string, unknown>) => {
    const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'gk1' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const s = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
    return `${h}.${p}.${s}`;
  };
  const now = 1_800_000_000;
  const goodOidc = signOidc({
    iss: 'https://accounts.google.com',
    aud: 'https://vants-ai-worker-preview.run.app',
    email: 'vants-ai-preview-task-invoker@vants-preview.iam.gserviceaccount.com',
    email_verified: true,
    exp: now + 300,
  });
  const ok = await verifyCloudTasksOidcToken(goodOidc, {
    expectedAudience: 'https://vants-ai-worker-preview.run.app',
    expectedServiceAccountEmail: 'vants-ai-preview-task-invoker@vants-preview.iam.gserviceaccount.com',
    nowSec: () => now,
    fetchImpl: (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch,
  });
  assert.equal(ok.ok, true);

  const wrongSa = signOidc({
    iss: 'https://accounts.google.com',
    aud: 'https://vants-ai-worker-preview.run.app',
    email: 'attacker@evil.iam.gserviceaccount.com',
    email_verified: true,
    exp: now + 300,
  });
  const bad = await verifyCloudTasksOidcToken(wrongSa, {
    expectedAudience: 'https://vants-ai-worker-preview.run.app',
    expectedServiceAccountEmail: 'vants-ai-preview-task-invoker@vants-preview.iam.gserviceaccount.com',
    nowSec: () => now,
    fetchImpl: (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch,
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'invalid_service_account');
});

test('PR-2 FirestoreAdminGatewayStore: serialización REST, precondición atómica de eventos y aprobaciones one-shot', async () => {
  const fields = toFirestoreFields({ missionId: 'msn_1', count: 3, ok: true, tags: ['a', 'b'], meta: { x: 1.5 } });
  const roundtrip = fromFirestoreFields(fields);
  assert.deepEqual(roundtrip, { missionId: 'msn_1', count: 3, ok: true, tags: ['a', 'b'], meta: { x: 1.5 } });

  const docs = new Map<string, { fields: Record<string, unknown>; updateTime: string }>();
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    const cleanUrl = url.split('?')[0];
    const query = url.includes('?') ? url.split('?')[1] : '';
    const method = (init?.method || 'GET').toUpperCase();
    if (method === 'GET') {
      const hit = docs.get(cleanUrl);
      if (!hit) return new Response('not found', { status: 404 });
      return new Response(JSON.stringify(hit), { status: 200 });
    }
    if (method === 'PATCH') {
      if (query.includes('currentDocument.exists=false') && docs.has(cleanUrl)) {
        return new Response('already exists', { status: 409 });
      }
      const parsed = JSON.parse(String(init?.body || '{}')) as { fields: Record<string, unknown> };
      const updateTime = `2026-12-08T00:00:0${docs.size}Z`;
      docs.set(cleanUrl, { fields: parsed.fields, updateTime });
      return new Response(JSON.stringify({ fields: parsed.fields, updateTime }), { status: 200 });
    }
    return new Response('method', { status: 405 });
  }) as typeof fetch;

  const store = new FirestoreAdminGatewayStore({
    projectId: 'vants-preview-test',
    emulatorHost: '127.0.0.1:8080',
    fetchImpl: fakeFetch,
  });

  const c1 = await store.claimEventAtomic({
    eventId: 'evt_fs_0001',
    producer: 'preview-fixture',
    eventName: 'player.registered',
    schemaVersion: 1,
    tenantId: 't1',
    traceId: 'tr1',
    status: 'accepted',
    receivedAt: new Date().toISOString(),
  });
  assert.equal(c1.claimed, true);
  const c2 = await store.claimEventAtomic({
    eventId: 'evt_fs_0001',
    producer: 'preview-fixture',
    eventName: 'player.registered',
    schemaVersion: 1,
    tenantId: 't1',
    traceId: 'tr1',
    status: 'accepted',
    receivedAt: new Date().toISOString(),
  });
  assert.equal(c2.claimed, false);

  await store.putApproval({
    approvalId: 'apr_fs_1',
    missionId: 'msn_fs_1',
    tenantId: 't1',
    actionId: 'act_1',
    tool: 'publish_discord_alert',
    label: 'Publicar',
    argumentsJson: '{}',
    risk: 'high',
    status: 'pending',
    requestedBy: 'u1',
    createdAt: new Date().toISOString(),
  });
  const d1 = await store.decideApprovalAtomic({
    approvalId: 'apr_fs_1',
    tenantId: 't1',
    decision: 'approved',
    decidedBy: 'owner_1',
  });
  assert.equal(d1.ok, true);
  const d2 = await store.decideApprovalAtomic({
    approvalId: 'apr_fs_1',
    tenantId: 't1',
    decision: 'rejected',
    decidedBy: 'owner_1',
  });
  assert.equal(d2.ok, false);
  if (!d2.ok) assert.equal(d2.code, 'ALREADY_DECIDED');
});

test('PR-2 compatibilidad temporal POST /api/vants/dispatch: exige auth y deriva tenant/rol del servidor', async () => {
  const gw = startTestGateway();
  try {
    const unauth = await fetch(`${gw.baseUrl}/api/vants/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Analiza torneo Valorant', userRole: 'platform_owner', organizationId: 'fake_org' }),
    });
    assert.equal(unauth.status, 401);

    const res = await fetch(`${gw.baseUrl}/api/vants/dispatch`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-player-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prompt: 'Analiza telemetria de jugador Valorant', userRole: 'platform_owner', organizationId: 'spoofed' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; mode: string; tenantId: string; role: string; dryRun: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.mode, 'gateway_v1');
    assert.equal(body.tenantId, 'tenant_preview_alpha');
    assert.equal(body.role, 'player');
    assert.equal(body.dryRun, true);
  } finally {
    await gw.close();
  }
});

test('PR-3 VantsBusAdapter + VantsIntegrationsAdapter: conversión HMAC, bloqueo SSRF/prod en Preview y dry-run sink', async () => {
  const gwEv = legacyBusToGatewayEvent(
    { type: 'match.finished', data: { match_id: 'm_42', winner: 'VANTS' } },
    { producer: 'vants-faceit-webhook', tenantId: 'tenant_preview' }
  );
  assert.equal(gwEv.schema_version, 1);
  assert.equal(gwEv.event_name, 'match.finished');
  assert.equal(gwEv.entity.id, 'm_42');

  const wire = gatewayEventToLegacyBus(gwEv);
  assert.equal(wire.type, 'match.finished');
  assert.equal(wire.data.match_id, 'm_42');

  // Preview bloquea cualquier intento de publicar o consultar hosts de producción
  assert.throws(() => assertSafeBusTarget('https://bus.vants.cc/emit', 'preview'), /PREVIEW_ISOLATION_VIOLATION/);
  assert.throws(
    () => validateConnectorUrl('https://int.vants.cc', '/salud', ['int.vants.cc'], 'preview'),
    /PREVIEW_ISOLATION_VIOLATION/
  );
  assert.throws(
    () => validateConnectorUrl('https://evil.example.com', '/salud', ['preview-int.vants.local'], 'preview'),
    /SSRF_BLOCKED/
  );
  assert.throws(
    () => validateConnectorUrl('https://preview-int.vants.local', '/admin/secrets', ['preview-int.vants.local'], 'preview'),
    /CONNECTOR_PATH_DENIED/
  );

  // En dryRun no sale tráfico de red y se registra en sink
  const bus = new VantsBusAdapter({
    busUrl: 'https://preview-bus.vants.local/emit',
    project: 'vants-preview',
    secret: 'test-secret',
    appEnv: 'preview',
    dryRun: true,
    externalActionsEnabled: false,
  });
  const pub = await bus.publish(gwEv);
  assert.equal(pub.ok, true);
  assert.equal(pub.dryRun, true);
  assert.equal(bus.dryRunSink.length, 1);

  const intAdapter = new VantsIntegrationsAdapter({
    baseUrl: 'https://preview-int.vants.local',
    appEnv: 'preview',
    dryRun: true,
    allowedHosts: ['preview-int.vants.local'],
  });
  const connRes = await intAdapter.getConnectorJson('/salud', 'tr_test');
  assert.equal(connRes.ok, true);
  assert.equal(connRes.dryRun, true);
});

test('PR-3 ActionRunner: bloquea A4 y herramientas fuera de allowlist, simula en dryRun y audita en gateway_tool_audit', async () => {
  const store = new InMemoryGatewayStore();
  const runner = new ActionRunner({ store, dryRun: true, externalActionsEnabled: false });

  const deniedA4 = await runner.executeApprovedAction({
    approval: {
      approvalId: 'apr_bad',
      missionId: 'msn_1',
      tenantId: 't1',
      actionId: 'act_bad',
      tool: 'manipulate_ranking',
      label: 'Bad',
      argumentsJson: '{}',
      risk: 'high',
      status: 'approved',
      requestedBy: 'u1',
      createdAt: new Date().toISOString(),
    },
    actorSub: 'owner_1',
    actorRole: 'platform_owner',
    actorPermissions: ['org:admin'],
  });
  assert.equal(deniedA4.status, 'denied');

  const simOk = await runner.executeApprovedAction({
    approval: {
      approvalId: 'apr_ok',
      missionId: 'msn_1',
      tenantId: 't1',
      actionId: 'act_ok',
      tool: 'publish_discord_alert',
      label: 'Publicar anuncio',
      argumentsJson: '{"channel":"torneos"}',
      risk: 'high',
      status: 'approved',
      requestedBy: 'u1',
      createdAt: new Date().toISOString(),
    },
    actorSub: 'owner_1',
    actorRole: 'platform_owner',
    actorPermissions: ['org:publish'],
  });
  assert.equal(simOk.status, 'simulated_dry_run');
  assert.equal(simOk.simulated, true);

  const logs = await store.listAudit('t1');
  assert.equal(logs.length, 2);
});
