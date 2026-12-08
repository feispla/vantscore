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
import { computeActionId, evaluateActionPolicy } from './policy/policy-engine';
import { createGatewayRouter } from './router';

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

    // Si generó aprobaciones HITL, verifica decisión one-shot (200 -> 409)
    const aprListRes = await fetch(`${gw.baseUrl}/api/v1/approvals`, {
      headers: { Authorization: 'Bearer preview-owner-token' },
    });
    const aprList = (await aprListRes.json()) as { approvals: Array<{ approvalId: string }> };
    if (aprList.approvals.length > 0) {
      const aprId = aprList.approvals[0].approvalId;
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
    }
  } finally {
    await gw.close();
  }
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
