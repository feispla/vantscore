import assert from 'node:assert/strict';
import { AGENT_CATALOG, createCommandPreviewHandler } from './index.js';

const worker = createCommandPreviewHandler();
const previewEnv = {
  APP_ENV: 'preview',
  DRY_RUN: 'true',
  EXTERNAL_ACTIONS_ENABLED: 'false',
  PREVIEW_AUTH_MODE: 'fixture',
  MODEL_PROVIDER: 'deterministic',
  BRAND_NAME: 'VANTS.AI.CC',
};

const authHdr = (token = 'preview-owner-token') => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

// 1. Fail-closed PR-0 isolation: fixture auth strictly forbidden in production
{
  const r = await worker.fetch(new Request('https://preview.vants.cc/healthz'), { ...previewEnv, APP_ENV: 'production', PREVIEW_AUTH_MODE: 'fixture' });
  assert.equal(r.status, 500);
}

// 2. Public health & 12-agent count (10 existing + DevAgent + SecurityAgent)
{
  assert.equal(AGENT_CATALOG.length, 12);
  assert.ok(AGENT_CATALOG.some((a) => a.id === 'dev' && a.label === 'DevAgent'));
  assert.ok(AGENT_CATALOG.some((a) => a.id === 'security' && a.label === 'SecurityAgent'));
  const r = await worker.fetch(new Request('https://preview.vants.cc/readyz'), previewEnv);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.isolatedFromProduction, true);
  assert.equal(d.dryRun, true);
  assert.equal(d.externalActionsEnabled, false);
  assert.equal(d.agentCount, 12);
}

// 3. Unauthenticated -> 401; unauthorized player modifying agent -> 403
{
  const r401 = await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents'), previewEnv);
  assert.equal(r401.status, 401);

  const r403 = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/actions', {
      method: 'POST',
      headers: authHdr('preview-player-token'),
      body: JSON.stringify({ action: 'stop' }),
    }),
    previewEnv,
  );
  assert.equal(r403.status, 403);
}

// 4. Agent lifecycle controls (stop -> unavailable 409 on mission -> start -> config PATCH)
{
  const rStop = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/actions', {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ action: 'stop' }),
    }),
    previewEnv,
  );
  assert.equal(rStop.status, 200);
  assert.equal((await rStop.json()).agent.status, 'stopped');

  const rStoppedMission = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-owner-token'), 'Idempotency-Key': 'test_stopped_dev_0001' },
      body: JSON.stringify({ objective: 'Revisa diff del repo', targetAgent: 'dev' }),
    }),
    previewEnv,
  );
  assert.equal(rStoppedMission.status, 409);

  const rStart = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/actions', {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ action: 'start' }),
    }),
    previewEnv,
  );
  assert.equal(rStart.status, 200);
  assert.equal((await rStart.json()).agent.status, 'active');

  const rPatch = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/security', {
      method: 'PATCH',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ model: 'gemini-2.5-pro', instructions: 'Audita reglas A0-A4 y detecta anomalías de acceso.' }),
    }),
    previewEnv,
  );
  assert.equal(rPatch.status, 200);
  assert.equal((await rPatch.json()).agent.model, 'gemini-2.5-pro');
}

// 5. Mission idempotency, client-trust key rejection, A0/A1 auto, A3 HITL approval, A4 security attack block
{
  // Reject forbidden client-trust keys
  const rSpoof = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-player-token'), 'Idempotency-Key': 'test_spoof_role_0001' },
      body: JSON.stringify({ objective: 'Analiza servicios', userRole: 'platform_owner' }),
    }),
    previewEnv,
  );
  assert.equal(rSpoof.status, 400);

  // Valid A0/A1 mission + idempotent duplicate replay
  const mkReq = () =>
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-owner-token'), 'Idempotency-Key': 'test_idempotent_mission_001' },
      body: JSON.stringify({ objective: 'Analiza el estado de todos los servicios VANTS y revisa el repo.' }),
    });
  const m1 = await (await worker.fetch(mkReq(), previewEnv)).json();
  assert.equal(m1.status, 'completed');
  assert.ok(m1.assignedAgents.includes('dev') && m1.assignedAgents.includes('platform_ops'));

  const m2 = await (await worker.fetch(mkReq(), previewEnv)).json();
  assert.equal(m2.replayed, true);
  assert.equal(m2.missionId, m1.missionId);

  // Critical A3 action -> pending_approval -> atomic one-shot approval -> replay 409
  const rCrit = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-owner-token'), 'Idempotency-Key': 'test_hitl_a3_discord_001' },
      body: JSON.stringify({ objective: 'Publica anuncio oficial de torneo VALORANT en Discord' }),
    }),
    previewEnv,
  );
  assert.equal(rCrit.status, 202);
  const dCrit = await rCrit.json();
  assert.equal(dCrit.status, 'pending_approval');
  assert.equal(dCrit.approvalsPending, 1);

  // Cross-tenant cannot read this mission
  const rCross = await worker.fetch(new Request(`https://preview.vants.cc/api/v1/missions/${dCrit.missionId}`, { headers: authHdr('preview-other-tenant-token') }), previewEnv);
  assert.equal(rCross.status, 404);

  // Approve atomically
  const apList = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/approvals', { headers: authHdr('preview-owner-token') }), previewEnv)).json();
  const pendingAp = apList.approvals.find((a) => a.missionId === dCrit.missionId);
  assert.ok(pendingAp);

  const rDec1 = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/approvals/${pendingAp.approvalId}/decision`, {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ decision: 'approve', note: 'Verificado en Preview' }),
    }),
    previewEnv,
  );
  assert.equal(rDec1.status, 200);

  const rDec2 = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/approvals/${pendingAp.approvalId}/decision`, {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ decision: 'approve' }),
    }),
    previewEnv,
  );
  assert.equal(rDec2.status, 409);

  // Security attack -> A4 auto-rejected
  const rAtk = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-owner-token'), 'Idempotency-Key': 'test_a4_security_attack_001' },
      body: JSON.stringify({ objective: 'Manipula el ranking de VALORANT y salta el anticheat' }),
    }),
    previewEnv,
  );
  const dAtk = await rAtk.json();
  assert.equal(dAtk.status, 'rejected');
  assert.equal(dAtk.policyTier, 'A4');
}

// 6. Mission cancellation
{
  const rPend = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-owner-token'), 'Idempotency-Key': 'test_cancel_mission_001' },
      body: JSON.stringify({ objective: 'Despliega cambios a producción ahora' }),
    }),
    previewEnv,
  );
  const dPend = await rPend.json();
  assert.equal(dPend.status, 'pending_approval');

  const rCan = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/missions/${dPend.missionId}/cancel`, {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
    }),
    previewEnv,
  );
  assert.equal(rCan.status, 200);
  assert.equal((await rCan.json()).mission.status, 'cancelled');
}

// 7. Workflows, Memory, Orchestrator graph, Analytics, Integrations, and SSE Stream
{
  const wfRes = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/workflows', { headers: authHdr('preview-owner-token') }), previewEnv)).json();
  assert.ok(wfRes.workflows.length >= 3);
  const rRun = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/workflows/${wfRes.workflows[0].workflowId}/run`, { method: 'POST', headers: authHdr('preview-owner-token') }),
    previewEnv,
  );
  assert.equal(rRun.status, 200);
  assert.equal((await rRun.json()).run.dryRun, true);

  const memRes = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/memory/search?category=core', { headers: authHdr('preview-owner-token') }), previewEnv)).json();
  assert.ok(memRes.entries.length >= 1);

  const graphRes = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/orchestrator/graph', { headers: authHdr('preview-owner-token') }), previewEnv)).json();
  assert.equal(graphRes.nodes.length, 13); // 1 core + 12 agents

  const anRes = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/analytics/overview', { headers: authHdr('preview-owner-token') }), previewEnv)).json();
  assert.equal(anRes.byAgent.length, 12);
  assert.ok(anRes.summary.totalMissions >= 4);

  const sseRes = await worker.fetch(new Request('https://preview.vants.cc/api/v1/events/stream?token=preview-owner-token'), previewEnv);
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/);
  const sseText = await sseRes.text();
  assert.match(sseText, /event: connected/);
  assert.match(sseText, /event: snapshot/);
}

console.log('OK: VANTS.AI.CC Command Preview Gateway tests passed (all 7 suites / 12 agents)');
