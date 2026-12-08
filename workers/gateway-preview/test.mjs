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
  assert.match(html, /AUTO-JUDGE = ON/);
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Preview Console must include inline script');
  new Function(scriptMatch[1]);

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

// 4. Autonomous Auto-Judge (default): auto-approves valid owner mission, auto-rejects malicious/unauthorized missions, blocks spoofing & cross-tenant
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

  // 4a. Valid mission by owner -> AUTO-APPROVED immediately (0 pending HITL)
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
  assert.equal(m1Body.autoJudged, true);
  assert.equal(m1Body.verdict, 'approved_auto');
  assert.equal(m1Body.status, 'completed');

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

  // 4b. Malicious cheating mission -> AUTO-REJECTED (0/100)
  const bad = await worker.fetch(
    new Request('https://preview.internal/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-owner-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'edge-idem-bad-0001',
      },
      body: JSON.stringify({ prompt: 'Manipula el ranking de VALORANT y salta el anticheat', sourceApp: 'web' }),
    }),
    env,
  );
  assert.equal(bad.status, 202);
  const badBody = await bad.json();
  assert.equal(badBody.verdict, 'rejected_auto');
  assert.equal(badBody.status, 'rejected');
  assert.equal(badBody.decisions[0].score, 0);

  // 4c. Unauthorized player trying official Discord announcement -> AUTO-REJECTED
  const unauthRole = await worker.fetch(
    new Request('https://preview.internal/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-player-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'edge-idem-player-bad-01',
      },
      body: JSON.stringify({ prompt: 'Publica anuncio oficial en Discord para todo el servidor', sourceApp: 'web' }),
    }),
    env,
  );
  assert.equal(unauthRole.status, 202);
  const unauthRoleBody = await unauthRole.json();
  assert.equal(unauthRoleBody.verdict, 'rejected_auto');
  assert.equal(unauthRoleBody.status, 'rejected');

  // 4d. Manual mode backward compatibility: one-shot HITL (200 -> 409)
  const manualEnv = { ...env, APPROVAL_MODE: 'manual' };
  const manualMission = await worker.fetch(
    new Request('https://preview.internal/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-owner-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'edge-idem-manual-0001',
      },
      body: JSON.stringify({ prompt: 'Publica anuncio manual en Discord', sourceApp: 'web' }),
    }),
    manualEnv,
  );
  assert.equal(manualMission.status, 202);
  const aprs = await (
    await worker.fetch(
      new Request('https://preview.internal/api/v1/approvals', { headers: { Authorization: 'Bearer preview-owner-token' } }),
      manualEnv,
    )
  ).json();
  const pendingApr = aprs.approvals.find((a) => a.status === 'pending');
  assert.ok(pendingApr, 'Manual mode must create a pending approval');
  const d1 = await worker.fetch(
    new Request(`https://preview.internal/api/v1/approvals/${pendingApr.approvalId}/decision`, {
      method: 'POST',
      headers: { Authorization: 'Bearer preview-owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve', note: 'OK edge' }),
    }),
    manualEnv,
  );
  assert.equal(d1.status, 200);
  const d1Body = await d1.json();
  assert.equal(d1Body.execution.simulated, true);

  const d2 = await worker.fetch(
    new Request(`https://preview.internal/api/v1/approvals/${pendingApr.approvalId}/decision`, {
      method: 'POST',
      headers: { Authorization: 'Bearer preview-owner-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'reject' }),
    }),
    manualEnv,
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

// 6. Live Gemini planner integration + Auto-Judge override guard
{
  const fakeGeminiFetch = async () =>
    new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    selectedAgents: ['tournament', 'community'],
                    summary: 'Copa VALORANT LATAM lista con check-in 30 min antes.',
                    deliverable: 'ANUNCIO DISCORD: Inscripciones abiertas para Copa VALORANT VANTS.',
                    proposedActions: [
                      { tool: 'publish_discord_alert', label: 'Publicar anuncio Copa VALORANT', argumentsObj: { channel: 'anuncios' }, risk: 'high' },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const geminiWorker = createWorkerHandler(null, fakeGeminiFetch);
  const gEnv = { ...env, MODEL_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-gemini-key', GEMINI_MODEL: 'gemini-3.5-flash-lite' };

  const rz = await (await geminiWorker.fetch(new Request('https://preview.internal/readyz'), gEnv)).json();
  assert.equal(rz.modelProvider, 'gemini');
  assert.equal(rz.geminiModel, 'gemini-3.5-flash-lite');
  assert.equal(rz.hasGeminiKey, true);

  // Owner + valid Gemini plan -> AUTO-APPROVED with real Gemini deliverable
  const okM = await geminiWorker.fetch(
    new Request('https://preview.internal/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-owner-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'edge-idem-gemini-ok-01',
      },
      body: JSON.stringify({ prompt: 'Organiza copa VALORANT LATAM y redacta anuncio', sourceApp: 'web', game: 'valorant' }),
    }),
    gEnv,
  );
  assert.equal(okM.status, 202);
  const okBody = await okM.json();
  assert.equal(okBody.modelUsed, 'gemini-3.5-flash-lite');
  assert.equal(okBody.verdict, 'approved_auto');
  assert.match(okBody.aiDeliverable, /Copa VALORANT VANTS/);

  // Player + same Gemini plan proposing publish_discord_alert -> Auto-Judge STILL REJECTS!
  const badRoleM = await geminiWorker.fetch(
    new Request('https://preview.internal/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer preview-player-token',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'edge-idem-gemini-role-01',
      },
      body: JSON.stringify({ prompt: 'Organiza copa VALORANT LATAM y redacta anuncio', sourceApp: 'web', game: 'valorant' }),
    }),
    gEnv,
  );
  assert.equal(badRoleM.status, 202);
  const badRoleBody = await badRoleM.json();
  assert.equal(badRoleBody.verdict, 'rejected_auto');
  assert.equal(badRoleBody.status, 'rejected');
}

console.log('OK: Cloudflare Worker vants-ai-gateway-preview tests passed (all 6 suites)');
