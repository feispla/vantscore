import assert from 'node:assert/strict';
import { createWorkerHandler, hmacSha256Hex } from './index.js';

const worker = createWorkerHandler();
const env = {
  APP_ENV: 'preview',
  DRY_RUN: 'true',
  EXTERNAL_ACTIONS_ENABLED: 'false',
  PREVIEW_AUTH_MODE: 'fixture',
  MODEL_PROVIDER: 'mock',
  VANTS_BUS_SECRET: 'preview-edge-bus-secret',
};

// 1. Visual Preview Console UI + Health & Readiness
{
  const ui = await worker.fetch(new Request('https://preview.internal/'), env);
  assert.equal(ui.status, 200);
  assert.match(ui.headers.get('content-type') || '', /text\/html/);
  assert.equal(ui.headers.get('x-robots-tag'), 'noindex, nofollow');
  const html = await ui.text();
  assert.match(html, /VANTS Command · AI Gateway Preview/);

  const h = await worker.fetch(new Request('https://preview.internal/healthz'), env);
  assert.equal(h.status, 200);
  const body = await h.json();
  assert.equal(body.ok, true);
  assert.equal(body.dryRun, true);
  assert.equal(h.headers.get('x-robots-tag'), 'noindex, nofollow');
}

// 2. Fail-closed if production tries fixture auth
{
  const fail = await worker.fetch(new Request('https://preview.internal/healthz'), {
    APP_ENV: 'production',
    PREVIEW_AUTH_MODE: 'fixture',
  });
  assert.equal(fail.status, 500);
}

// 3. Agents require auth; returns 10 agents with preview token
{
  const unauth = await worker.fetch(new Request('https://preview.internal/api/v1/agents'), env);
  assert.equal(unauth.status, 401);
  const ok = await worker.fetch(
    new Request('https://preview.internal/api/v1/agents', { headers: { Authorization: 'Bearer preview-owner-token' } }),
    env,
  );
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.agents.length, 10);
}

// 4. Mission creation: blocks client role spoofing, enforces idempotency, creates HITL approval, blocks cross-tenant
{
  const spoof = await worker.fetch(
    new Request('https://preview.internal/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-player-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'edge-idem-spoof-0001',
      },
      body: JSON.stringify({ prompt: 'Publica anuncio en Discord', sourceApp: 'web', userRole: 'platform_owner' }),
    }),
    env,
  );
  assert.equal(spoof.status, 400);

  const reqInit = {
    method: 'POST',
    headers: {
      Authorization: 'Bearer preview-owner-token',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'edge-idem-mission-0001',
    },
    body: JSON.stringify({ prompt: 'Prepara torneo VALORANT y publica anuncio en Discord', sourceApp: 'web', game: 'valorant' }),
  };
  const m1 = await worker.fetch(new Request('https://preview.internal/api/v1/missions', reqInit), env);
  assert.equal(m1.status, 202);
  const m1Body = await m1.json();
  const m2 = await worker.fetch(new Request('https://preview.internal/api/v1/missions', reqInit), env);
  const m2Body = await m2.json();
  assert.equal(m2Body.missionId, m1Body.missionId);

  // Cross-tenant denied (404)
  const cross = await worker.fetch(
    new Request(`https://preview.internal/api/v1/missions/${m1Body.missionId}`, {
      headers: { Authorization: 'Bearer preview-other-tenant-token' },
    }),
    env,
  );
  assert.equal(cross.status, 404);

  // One-shot HITL approval (200 -> 409)
  const aprs = await (
    await worker.fetch(
      new Request('https://preview.internal/api/v1/approvals', { headers: { Authorization: 'Bearer preview-owner-token' } }),
      env,
    )
  ).json();
  assert.ok(aprs.approvals.length >= 1);
  const aprId = aprs.approvals[0].approvalId;
  const d1 = await worker.fetch(
    new Request(`https://preview.internal/api/v1/approvals/${aprId}/decision`, {
      method: 'POST',
      headers: { Authorization: 'Bearer preview-owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', note: 'OK edge' }),
    }),
    env,
  );
  assert.equal(d1.status, 200);
  const d1Body = await d1.json();
  assert.equal(d1Body.execution.simulated, true);

  const d2 = await worker.fetch(
    new Request(`https://preview.internal/api/v1/approvals/${aprId}/decision`, {
      method: 'POST',
      headers: { Authorization: 'Bearer preview-owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'reject' }),
    }),
    env,
  );
  assert.equal(d2.status, 409);
}

// 5. Internal HMAC events + deduplication
{
  const ts = String(Math.floor(Date.now() / 1000));
  const payload = JSON.stringify({
    event_id: 'evt_edge_preview_001',
    event_name: 'player.registered',
    schema_version: 1,
    occurred_at: new Date().toISOString(),
    producer: 'preview-fixture',
    tenant_id: 'tenant_preview_alpha',
    entity: { type: 'player', id: 'p_1' },
    trace_id: 'tr_edge_1',
    idempotency_key: 'idem_edge_1',
    payload: { game: 'valorant' },
  });
  const sig = await hmacSha256Hex(env.VANTS_BUS_SECRET, `${ts}.${payload}`);
  const ok = await worker.fetch(
    new Request('https://preview.internal/internal/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-VANTS-Project': 'vants-preview', 'X-VANTS-Timestamp': ts, 'X-VANTS-Signature': sig },
      body: payload,
    }),
    env,
  );
  assert.equal(ok.status, 202);
  const dup = await worker.fetch(
    new Request('https://preview.internal/internal/v1/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-VANTS-Project': 'vants-preview', 'X-VANTS-Timestamp': ts, 'X-VANTS-Signature': sig },
      body: payload,
    }),
    env,
  );
  assert.equal(dup.status, 409);
}

console.log('OK: Cloudflare Worker vants-ai-gateway-preview tests passed (all 5 suites)');
