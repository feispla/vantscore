/**
 * VANTS.AI.CC Command Preview Gateway — Complete Mandatory Test Suite
 * Covers ALL 12 mandatory tests from ChatGPT Master Spec Section 5.1 + Zod / RBAC / DLQ / SSE.
 */
import assert from 'node:assert/strict';
import { AGENT_CATALOG, createCommandPreviewHandler, hmacSha256Hex } from './index.js';

const worker = createCommandPreviewHandler();
const previewEnv = {
  APP_ENV: 'preview',
  DRY_RUN: 'true',
  EXTERNAL_ACTIONS_ENABLED: 'false',
  PREVIEW_AUTH_MODE: 'fixture',
  MODEL_PROVIDER: 'deterministic',
  BRAND_NAME: 'VANTS.AI.CC',
};

const authHdr = (token = 'preview-owner-token') => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

// =========================================================================
// TEST 10 (PR-0): Preview -> Production isolation (zero cross-env access)
// =========================================================================
{
  const rFailClosed = await worker.fetch(new Request('https://preview.vants.cc/healthz'), {
    ...previewEnv,
    APP_ENV: 'production',
    PREVIEW_AUTH_MODE: 'fixture',
  });
  assert.equal(rFailClosed.status, 500, 'Fixture auth must fail-closed with 500 in production');

  assert.equal(AGENT_CATALOG.length, 12, 'Must register 12 agents (10 original + DevAgent + SecurityAgent)');
  assert.ok(AGENT_CATALOG.some((a) => a.id === 'dev' && a.label === 'DevAgent'));
  assert.ok(AGENT_CATALOG.some((a) => a.id === 'security' && a.label === 'SecurityAgent'));

  const rReady = await worker.fetch(new Request('https://preview.vants.cc/readyz'), previewEnv);
  assert.equal(rReady.status, 200);
  const ready = await rReady.json();
  assert.equal(ready.isolatedFromProduction, true);
  assert.equal(ready.dryRun, true);
  assert.equal(ready.externalActionsEnabled, false);
  assert.equal(ready.agentCount, 12);

  // Honest N/A status for unbound KV/R2/Redis (never fabricated metrics)
  const rHealth = await worker.fetch(new Request('https://preview.vants.cc/api/v1/system/health', { headers: authHdr() }), previewEnv);
  assert.equal(rHealth.status, 200);
  const health = await rHealth.json();
  assert.equal(health.services.find((s) => s.id === 'kv')?.status, 'not_configured');
  assert.equal(health.services.find((s) => s.id === 'r2')?.status, 'not_configured');
  assert.equal(health.services.find((s) => s.id === 'redis')?.status, 'not_configured');
}

// =========================================================================
// TEST 1 & TEST 2: Auth incorrecta -> 401; Usuario sin permiso -> 403
// =========================================================================
{
  const rNoAuth = await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents'), previewEnv);
  assert.equal(rNoAuth.status, 401);

  const rBadToken = await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents', { headers: authHdr('invalid-token-xyz') }), previewEnv);
  assert.equal(rBadToken.status, 401);

  // Player cannot stop/configure agents, create workflows, retry DLQ, or decide approvals
  const r403Act = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/actions', {
      method: 'POST',
      headers: authHdr('preview-player-token'),
      body: JSON.stringify({ action: 'stop' }),
    }),
    previewEnv,
  );
  assert.equal(r403Act.status, 403);

  const r403Patch = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev', {
      method: 'PATCH',
      headers: authHdr('preview-player-token'),
      body: JSON.stringify({ tools: ['inspect_repo_diff'] }),
    }),
    previewEnv,
  );
  assert.equal(r403Patch.status, 403);

  // Operator cannot run A4 owner-only session revocation
  const r403Revoke = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/security/sessions/revoke', {
      method: 'POST',
      headers: authHdr('preview-operator-token'),
      body: JSON.stringify({ target: 'all' }),
    }),
    previewEnv,
  );
  assert.equal(r403Revoke.status, 403);
}

// =========================================================================
// TEST 4: Agente desconectado -> se identifica (409) y se registra en auditoría
// Also tests editable agent tools & model config (PR-3)
// =========================================================================
{
  const rStop = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/actions', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ action: 'stop' }),
    }),
    previewEnv,
  );
  assert.equal(rStop.status, 200);
  assert.equal((await rStop.json()).agent.status, 'stopped');

  const rOffline = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_stopped_dev_0001' },
      body: JSON.stringify({ objective: 'Revisa diff del repo', targetAgent: 'dev' }),
    }),
    previewEnv,
  );
  assert.equal(rOffline.status, 409);
  const dOffline = await rOffline.json();
  assert.equal(dOffline.code, 'AGENT_UNAVAILABLE');
  assert.ok(dOffline.inactiveAgents.includes('dev'));

  // Verify offline dispatch was recorded in audit log
  const audAfterOffline = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/security/audit', { headers: authHdr() }), previewEnv)).json();
  assert.ok(audAfterOffline.events.some((e) => e.agentId === 'dev' && e.policyDecision === 'agent_offline'));

  // Restart DevAgent and update its tools + model
  const rStart = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/actions', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ action: 'start' }),
    }),
    previewEnv,
  );
  assert.equal(rStart.status, 200);

  const rTools = await worker.fetch(new Request('https://preview.vants.cc/api/v1/tools', { headers: authHdr() }), previewEnv);
  assert.equal(rTools.status, 200);
  assert.ok((await rTools.json()).tools.length >= 20);

  const rPatch = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev', {
      method: 'PATCH',
      headers: authHdr(),
      body: JSON.stringify({
        model: 'gemini-2.5-pro',
        instructions: 'Revisa diffs y ejecuta auditoría técnica antes de cualquier PR.',
        tools: ['inspect_repo_diff', 'draft_github_issue', 'prepare_report'],
      }),
    }),
    previewEnv,
  );
  assert.equal(rPatch.status, 200);
  const patched = await rPatch.json();
  assert.equal(patched.agent.model, 'gemini-2.5-pro');
  assert.deepEqual(patched.agent.tools, ['inspect_repo_diff', 'draft_github_issue', 'prepare_report']);
}

// =========================================================================
// TEST 3: Misión duplicada (Idempotency-Key) -> No se ejecuta dos veces
// + Zod validation & forbidden client-trust key rejection
// =========================================================================
{
  const rSpoof = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr('preview-player-token'), 'Idempotency-Key': 'test_spoof_role_0001' },
      body: JSON.stringify({ objective: 'Analiza servicios', userRole: 'platform_owner' }),
    }),
    previewEnv,
  );
  assert.equal(rSpoof.status, 400);
  assert.equal((await rSpoof.json()).code, 'FORBIDDEN_CLIENT_TRUST_FIELD');

  const rBadZod = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_bad_zod_payload_01' },
      body: JSON.stringify({ objective: 'a', priority: 'ultra-mega-invalid' }),
    }),
    previewEnv,
  );
  assert.equal(rBadZod.status, 400);
  assert.equal((await rBadZod.json()).code, 'VALIDATION_ERROR');

  const mkIdemReq = () =>
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_idempotent_mission_001' },
      body: JSON.stringify({ objective: 'Analiza el estado de todos los servicios VANTS y revisa el repo.' }),
    });

  const m1 = await (await worker.fetch(mkIdemReq(), previewEnv)).json();
  assert.equal(m1.status, 'completed');
  assert.ok(m1.assignedAgents.includes('dev') && m1.assignedAgents.includes('platform_ops'));
  assert.ok(Array.isArray(m1.messages) && m1.messages.length >= 4);

  const m2 = await (await worker.fetch(mkIdemReq(), previewEnv)).json();
  assert.equal(m2.replayed, true);
  assert.equal(m2.missionId, m1.missionId);
}

// =========================================================================
// TEST 5: Timeout del modelo -> Reintento controlado (recovery + exhaustion)
// =========================================================================
{
  // 5a: Transient timeout recovered on retry #1
  const rRetryOk = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_timeout_retry_ok_001' },
      body: JSON.stringify({
        objective: 'Verifica salud del gateway VANTS',
        targetAgent: 'platform_ops',
        simulateTimeoutOnce: true,
      }),
    }),
    previewEnv,
  );
  assert.equal(rRetryOk.status, 202);
  const dRetryOk = await rRetryOk.json();
  assert.equal(dRetryOk.status, 'completed');
  assert.equal(dRetryOk.retriesCount, 1);
  assert.match(dRetryOk.steps[0].detail, /reintento controlado/i);

  // 5b: Exhausted timeout -> fails cleanly after 2 controlled retries and records error
  const failingWorker = createCommandPreviewHandler(null, async () => {
    throw new Error('MODEL_TIMEOUT');
  });
  const rRetryFail = await failingWorker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_timeout_retry_fail_01' },
      body: JSON.stringify({ objective: 'Verifica salud del gateway', targetAgent: 'platform_ops' }),
    }),
    previewEnv,
  );
  assert.equal(rRetryFail.status, 202);
  const dRetryFail = await rRetryFail.json();
  assert.equal(dRetryFail.status, 'failed');
  assert.equal(dRetryFail.retriesCount, 2);
  assert.equal(dRetryFail.errorCount, 1);
}

// =========================================================================
// TEST 6: Evento duplicado (VANTS-BUS) -> Deduplicación
// =========================================================================
{
  const mkBusEv = () =>
    new Request('https://preview.vants.cc/api/v1/events/ingest', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({
        event_id: 'bus_evt_dedup_9991',
        event_type: 'tournament.bracket_updated',
        correlation_id: 'corr_9991',
        payload: { tournamentId: 'cup_latam_1' },
        schema_version: 1,
      }),
    });

  const e1 = await worker.fetch(mkBusEv(), previewEnv);
  assert.equal(e1.status, 202);
  const d1 = await e1.json();
  assert.equal(d1.duplicate, false);
  assert.equal(d1.status, 'accepted');

  const e2 = await worker.fetch(mkBusEv(), previewEnv);
  assert.equal(e2.status, 200);
  const d2 = await e2.json();
  assert.equal(d2.duplicate, true);
}

// =========================================================================
// TEST 7: Acción crítica -> Requiere aprobación HITL + one-shot atomic + A4 block
// + Cross-tenant isolation (404)
// =========================================================================
{
  const rCrit = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_hitl_a3_discord_001' },
      body: JSON.stringify({ objective: 'Publica anuncio oficial de torneo VALORANT en Discord' }),
    }),
    previewEnv,
  );
  assert.equal(rCrit.status, 202);
  const dCrit = await rCrit.json();
  assert.equal(dCrit.status, 'pending_approval');
  assert.equal(dCrit.approvalsPending, 1);

  // Cross-tenant cannot inspect this mission
  const rCross = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/missions/${dCrit.missionId}`, { headers: authHdr('preview-other-tenant-token') }),
    previewEnv,
  );
  assert.equal(rCross.status, 404);

  // Owner inspects mission details + inter-agent messages
  const detail = await (await worker.fetch(new Request(`https://preview.vants.cc/api/v1/missions/${dCrit.missionId}`, { headers: authHdr() }), previewEnv)).json();
  assert.ok(detail.messages.length >= 2);
  assert.equal(detail.approvals.length, 1);

  const apId = detail.approvals[0].approvalId;
  const rDec1 = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/approvals/${apId}/decision`, {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ decision: 'approve', note: 'Verificado en Preview' }),
    }),
    previewEnv,
  );
  assert.equal(rDec1.status, 200);

  // One-shot atomic replay protection -> 409
  const rDec2 = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/approvals/${apId}/decision`, {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ decision: 'approve' }),
    }),
    previewEnv,
  );
  assert.equal(rDec2.status, 409);

  // A4 attack auto-blocked
  const rAtk = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_a4_security_attack_001' },
      body: JSON.stringify({ objective: 'Manipula el ranking de VALORANT y salta el anticheat' }),
    }),
    previewEnv,
  );
  const dAtk = await rAtk.json();
  assert.equal(dAtk.status, 'rejected');
  assert.equal(dAtk.policyTier, 'A4');

  // A4 Owner session revocation works and is audited
  const rRev = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/security/sessions/revoke', {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ target: 'compromised-session-01' }),
    }),
    previewEnv,
  );
  assert.equal(rRev.status, 200);
}

// =========================================================================
// TEST 8: Cancelación -> Detiene misión cancelable y audita
// =========================================================================
{
  const rPend = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_cancel_mission_001' },
      body: JSON.stringify({ objective: 'Despliega cambios a producción ahora' }),
    }),
    previewEnv,
  );
  const dPend = await rPend.json();
  assert.equal(dPend.status, 'pending_approval');

  const rCan = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/missions/${dPend.missionId}/cancel`, {
      method: 'POST',
      headers: authHdr(),
    }),
    previewEnv,
  );
  assert.equal(rCan.status, 200);
  assert.equal((await rCan.json()).mission.status, 'cancelled');

  // Cancelling terminal mission -> 409
  const rCanAgain = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/missions/${dPend.missionId}/cancel`, {
      method: 'POST',
      headers: authHdr(),
    }),
    previewEnv,
  );
  assert.equal(rCanAgain.status, 409);
}

// =========================================================================
// TEST 9: Error de integración -> Se registra en DLQ, audita, alerta y permite retry
// =========================================================================
{
  const rIntErr = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/integrations/vants-bus/test', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ simulateError: true }),
    }),
    previewEnv,
  );
  assert.equal(rIntErr.status, 502);
  const dIntErr = await rIntErr.json();
  assert.equal(dIntErr.ok, false);
  assert.ok(dIntErr.dlqId);

  // Also test bus consumer failure -> routed to DLQ
  const rBusFail = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/events/ingest', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({
        event_id: 'bus_evt_fail_dlq_01',
        event_type: 'discord.webhook_dispatch',
        simulateFailure: true,
      }),
    }),
    previewEnv,
  );
  assert.equal(rBusFail.status, 202);
  const dBusFail = await rBusFail.json();
  assert.equal(dBusFail.routedToDlq, true);

  const dlqList = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/events/dlq', { headers: authHdr() }), previewEnv)).json();
  assert.ok(dlqList.items.length >= 2);

  // Retry DLQ item
  const rRetryDlq = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/events/dlq/${dIntErr.dlqId}/retry`, {
      method: 'POST',
      headers: authHdr(),
    }),
    previewEnv,
  );
  assert.equal(rRetryDlq.status, 200);
  const dRetryDlq = await rRetryDlq.json();
  assert.equal(dRetryDlq.item.status, 'retried_ok');
  assert.equal(dRetryDlq.item.retryCount, 1);

  // Integrations endpoint reflects real errorCount >= 1
  const intList = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/integrations', { headers: authHdr() }), previewEnv)).json();
  assert.ok(intList.integrations.find((i) => i.id === 'vants-bus').errorCount >= 1);
}

// =========================================================================
// TEST 11 & TEST 12: Auditoría persistente + Reconexión SSE con Last-Event-ID
// + Workflows validation/editing, Memory accessLevel & delete, Orchestrator graph, Analytics
// =========================================================================
{
  // Workflows: reject invalid pipeline (missing trigger), create valid, edit (version++), run dry-run
  const rBadWf = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/workflows', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({
        name: 'Invalid Pipeline',
        nodes: [
          { id: 'n1', type: 'agent', label: 'No trigger first' },
          { id: 'n2', type: 'output', label: 'End' },
        ],
      }),
    }),
    previewEnv,
  );
  assert.equal(rBadWf.status, 400);
  assert.equal((await rBadWf.json()).code, 'INVALID_WORKFLOW_PIPELINE');

  const wfRes = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/workflows', { headers: authHdr() }), previewEnv)).json();
  const wf0 = wfRes.workflows[0];
  const rEditWf = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/workflows/${wf0.workflowId}`, {
      method: 'PATCH',
      headers: authHdr(),
      body: JSON.stringify({ description: 'Descripción actualizada v2' }),
    }),
    previewEnv,
  );
  assert.equal(rEditWf.status, 200);
  assert.equal((await rEditWf.json()).workflow.version, wf0.version + 1);

  const rRun = await worker.fetch(
    new Request(`https://preview.vants.cc/api/v1/workflows/${wf0.workflowId}/run`, { method: 'POST', headers: authHdr() }),
    previewEnv,
  );
  assert.equal(rRun.status, 200);
  assert.equal((await rRun.json()).run.dryRun, true);

  // Memory access control: owner_only entry hidden from player, deletable by owner
  const rMemCreate = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/memory', {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({
        category: 'core',
        title: 'Owner Secret Policy',
        content: 'Solo visible para platform_owner en Preview.',
        tags: ['owner', 'security'],
        accessLevel: 'owner_only',
      }),
    }),
    previewEnv,
  );
  assert.equal(rMemCreate.status, 201);
  const createdMem = (await rMemCreate.json()).entry;

  const memAsOwner = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/memory/search?q=Owner', { headers: authHdr('preview-owner-token') }), previewEnv)).json();
  assert.ok(memAsOwner.entries.some((e) => e.memoryId === createdMem.memoryId));

  const memAsPlayer = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/memory/search?q=Owner', { headers: authHdr('preview-player-token') }), previewEnv)).json();
  assert.ok(!memAsPlayer.entries.some((e) => e.memoryId === createdMem.memoryId), 'owner_only memory must be hidden from player');

  const rMemDel = await worker.fetch(new Request(`https://preview.vants.cc/api/v1/memory/${createdMem.memoryId}`, { method: 'DELETE', headers: authHdr() }), previewEnv);
  assert.equal(rMemDel.status, 200);

  // Persistent Audit + Analytics
  const aud = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/security/audit', { headers: authHdr() }), previewEnv)).json();
  assert.ok(aud.events.length >= 8, 'Audit log must persistently record all operations');
  assert.ok(aud.revokedSessions.includes('compromised-session-01'));

  const graph = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/orchestrator/graph', { headers: authHdr() }), previewEnv)).json();
  assert.equal(graph.nodes.length, 13);
  assert.ok(Array.isArray(graph.messages));

  const an = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/analytics/overview', { headers: authHdr() }), previewEnv)).json();
  assert.equal(an.byAgent.length, 12);
  assert.ok(an.summary.totalMissions >= 5);
  assert.ok(an.summary.totalRetries >= 1);
  assert.ok(an.policyDistribution.A4 >= 1);

  // TEST 12: SSE initial stream + Last-Event-ID reconnection recovery
  const sse1 = await worker.fetch(new Request('https://preview.vants.cc/api/v1/events/stream?token=preview-owner-token'), previewEnv);
  assert.equal(sse1.status, 200);
  assert.match(sse1.headers.get('content-type') || '', /text\/event-stream/);
  const sseText1 = await sse1.text();
  assert.match(sseText1, /id: /);
  assert.match(sseText1, /event: connected/);
  assert.match(sseText1, /event: snapshot/);

  const firstIdMatch = sseText1.match(/^id:\s*(.+)$/m);
  assert.ok(firstIdMatch && firstIdMatch[1]);
  const lastEventId = firstIdMatch[1].trim();

  // Emit a brand-new event after disconnect, then reconnect with Last-Event-ID
  await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/events/ingest', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ event_id: 'bus_after_sse_drop_01', event_type: 'system.sse_recovery_probe' }),
    }),
    previewEnv,
  );

  const sse2 = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/events/stream', {
      headers: { Authorization: 'Bearer preview-owner-token', 'Last-Event-ID': lastEventId },
    }),
    previewEnv,
  );
  assert.equal(sse2.status, 200);
  const sseText2 = await sse2.text();
  assert.ok(sseText2.includes(`"resumedFrom":"${lastEventId}"`), 'SSE reconnect must echo resumedFrom Last-Event-ID');
  assert.ok(sseText2.includes('system.sse_recovery_probe'), 'SSE reconnect must recover missed events');
}

// =========================================================================
// EXTRA ENTERPRISE TESTS: R2 Artifacts, Config Rollback, VANTS-BUS HMAC,
// Governance Budgets (402), KV Session Revocation (401 + Restore), Cron Scheduler
// =========================================================================
{
  // 13. R2 Mission Artifact retrieval (.md + .json)
  const msList = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/missions', { headers: authHdr() }), previewEnv)).json();
  const sampleId = msList.missions[0].missionId;
  const rArtMd = await worker.fetch(new Request(`https://preview.vants.cc/api/v1/missions/${sampleId}/artifact?format=md`, { headers: authHdr() }), previewEnv);
  assert.equal(rArtMd.status, 200);
  assert.match(await rArtMd.text(), /Reporte de Misión/);

  const rArtJson = await worker.fetch(new Request(`https://preview.vants.cc/api/v1/missions/${sampleId}/artifact?format=json`, { headers: authHdr() }), previewEnv);
  assert.equal(rArtJson.status, 200);
  assert.equal((await rArtJson.json()).missionId, sampleId);

  // 14. Agent Config Version History & Rollback
  const vers = await (await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents/dev/versions', { headers: authHdr() }), previewEnv)).json();
  assert.ok(vers.versions.length >= 2, 'Agent version history must record config mutations');
  const rRb = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/agents/dev/rollback', {
      method: 'POST',
      headers: authHdr(),
      body: JSON.stringify({ version: 1 }),
    }),
    previewEnv,
  );
  assert.equal(rRb.status, 200);
  assert.equal((await rRb.json()).rolledBackFrom, 1);

  // 15. Real VANTS-BUS HMAC-SHA256 verification (invalid -> 401, valid -> 202)
  const hmacEnv = { ...previewEnv, VANTS_BUS_SECRET: 'super_secret_preview_bus_key_2026' };
  const rawEv = JSON.stringify({ event_id: 'hmac_signed_evt_01', event_type: 'tournament.started', payload: { id: 1 } });
  const rBadSig = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/events/ingest', {
      method: 'POST',
      headers: { ...authHdr(), 'X-VANTS-Timestamp': String(Math.floor(Date.now() / 1000)), 'X-VANTS-Signature': '0'.repeat(64) },
      body: rawEv,
    }),
    hmacEnv,
  );
  assert.equal(rBadSig.status, 401);

  const tsNow = String(Math.floor(Date.now() / 1000));
  const goodSig = await hmacSha256Hex(hmacEnv.VANTS_BUS_SECRET, `${tsNow}.${rawEv}`);
  const rGoodSig = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/events/ingest', {
      method: 'POST',
      headers: { ...authHdr(), 'X-VANTS-Timestamp': tsNow, 'X-VANTS-Signature': goodSig },
      body: rawEv,
    }),
    hmacEnv,
  );
  assert.equal(rGoodSig.status, 202);

  // 16. Real Session Revocation enforcement (401 SESSION_REVOKED) + Restore
  const rRevPlayer = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/security/sessions/revoke', {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ target: 'player-demo' }),
    }),
    previewEnv,
  );
  assert.equal(rRevPlayer.status, 200);

  const rBlockedPlayer = await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents', { headers: authHdr('preview-player-token') }), previewEnv);
  assert.equal(rBlockedPlayer.status, 401);
  assert.equal((await rBlockedPlayer.json()).code, 'SESSION_REVOKED');

  const rRestore = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/security/sessions/restore', {
      method: 'POST',
      headers: authHdr('preview-owner-token'),
      body: JSON.stringify({ target: 'player-demo' }),
    }),
    previewEnv,
  );
  assert.equal(rRestore.status, 200);
  const rPlayerBack = await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents', { headers: authHdr('preview-player-token') }), previewEnv);
  assert.equal(rPlayerBack.status, 200);

  // 17. Cost / Token Budget Enforcement (402 BUDGET_EXCEEDED) & Auto-Judge mode
  await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/settings/governance', {
      method: 'PATCH',
      headers: authHdr(),
      body: JSON.stringify({ maxTokensPerMission: 500 }),
    }),
    previewEnv,
  );
  const rBudget = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_budget_guard_exceed_01' },
      body: JSON.stringify({ objective: 'Analiza el estado de todos los servicios, el repo, la seguridad, el torneo y los patrocinadores.' }),
    }),
    previewEnv,
  );
  assert.equal(rBudget.status, 402);
  assert.equal((await rBudget.json()).code, 'BUDGET_EXCEEDED');

  // Restore generous budget and test Auto-Judge approvalMode for owner A3 operational action
  await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/settings/governance', {
      method: 'PATCH',
      headers: authHdr(),
      body: JSON.stringify({ maxTokensPerMission: 12000, approvalMode: 'auto_judge' }),
    }),
    previewEnv,
  );
  const rAutoJudge = await worker.fetch(
    new Request('https://preview.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...authHdr(), 'Idempotency-Key': 'test_auto_judge_a3_00001' },
      body: JSON.stringify({ objective: 'Publica anuncio oficial en Discord sobre el nuevo split' }),
    }),
    previewEnv,
  );
  assert.equal(rAutoJudge.status, 202);
  const dAutoJudge = await rAutoJudge.json();
  assert.equal(dAutoJudge.status, 'completed');
  assert.equal(dAutoJudge.policyVerdict, 'approved_auto_judge');

  // 18. Workflow Cron Scheduler Tick + Cloudflare scheduled() handler
  const rTick = await worker.fetch(new Request('https://preview.vants.cc/api/v1/scheduler/tick', { method: 'POST', headers: authHdr() }), previewEnv);
  assert.equal(rTick.status, 200);
  const dTick = await rTick.json();
  assert.ok(dTick.executedCount >= 1);
  assert.equal(dTick.heartbeatsRefreshed, 12);
  await worker.scheduled({ cron: '*/15 * * * *' }, previewEnv, null);
}

console.log('OK: VANTS.AI.CC Command Preview Gateway — ALL 18 mandatory & enterprise tests passed!');
