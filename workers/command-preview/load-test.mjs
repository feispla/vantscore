/**
 * VANTS.AI.CC Command Preview Gateway — Load & Burst Stress Test (PR-6)
 * Verifies concurrent throughput, P50/P95/P99 latency, zero 5xx errors, and deterministic 429 rate limiting.
 */
import assert from 'node:assert/strict';
import { createCommandPreviewHandler } from './index.js';

const worker = createCommandPreviewHandler();
const env = {
  APP_ENV: 'preview',
  DRY_RUN: 'true',
  EXTERNAL_ACTIONS_ENABLED: 'false',
  PREVIEW_AUTH_MODE: 'fixture',
  MODEL_PROVIDER: 'deterministic',
  BRAND_NAME: 'VANTS.AI.CC',
};

const hdr = (token = 'preview-owner-token') => ({
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
});

// Configure high RPM (200) for burst throughput measurement, then tight RPM (10) for 429 test
await worker.fetch(
  new Request('https://preview.vants.cc/api/v1/settings/governance', {
    method: 'PATCH',
    headers: hdr(),
    body: JSON.stringify({ rateLimitRpm: 200 }),
  }),
  env,
);

const latencies = [];
const statuses = new Map();
const TOTAL_BURST = 60;
const tStart = performance.now();

await Promise.all(
  Array.from({ length: TOTAL_BURST }, async (_, i) => {
    const t0 = performance.now();
    const isMission = i % 5 === 0;
    const req = isMission
      ? new Request('https://preview.vants.cc/api/v1/missions', {
          method: 'POST',
          headers: { ...hdr(), 'Idempotency-Key': `load_burst_mission_${String(i).padStart(4, '0')}` },
          body: JSON.stringify({ objective: `Load probe #${i}: verifica salud de Workers y repositorio` }),
        })
      : new Request('https://preview.vants.cc/api/v1/agents', { headers: hdr() });
    const res = await worker.fetch(req, env);
    latencies.push(performance.now() - t0);
    statuses.set(res.status, (statuses.get(res.status) || 0) + 1);
  }),
);

const totalMs = performance.now() - tStart;
latencies.sort((a, b) => a - b);
const p50 = latencies[Math.floor(latencies.length * 0.5)];
const p95 = latencies[Math.floor(latencies.length * 0.95)];
const p99 = latencies[Math.floor(latencies.length * 0.99)];

for (const [status] of statuses.entries()) {
  assert.ok(status < 500, `Unexpected 5xx error under concurrent load: HTTP ${status}`);
}
assert.equal((statuses.get(200) || 0) + (statuses.get(202) || 0), TOTAL_BURST, 'All 60 burst requests must succeed within 200 rpm limit');
assert.ok(p95 < 250, `Expected P95 latency < 250ms, got ${p95.toFixed(1)}ms`);

// Now tighten rate limit to 10 rpm and verify 429 RATE_LIMITED triggers cleanly on a separate actor
await worker.fetch(
  new Request('https://preview.vants.cc/api/v1/settings/governance', {
    method: 'PATCH',
    headers: hdr('preview-owner-token'),
    body: JSON.stringify({ rateLimitRpm: 10 }),
  }),
  env,
);

let got429 = 0;
let got200 = 0;
for (let i = 0; i < 15; i++) {
  const res = await worker.fetch(new Request('https://preview.vants.cc/api/v1/agents', { headers: hdr('preview-operator-token') }), env);
  if (res.status === 200) got200 += 1;
  if (res.status === 429) {
    got429 += 1;
    assert.ok(res.headers.get('retry-after'), '429 must include Retry-After header');
  }
}
assert.equal(got200, 10, 'Exactly 10 requests should pass under 10 rpm cap');
assert.equal(got429, 5, 'Remaining 5 burst requests must be throttled with HTTP 429');

console.log(
  `OK: Load & Stress Test passed (${TOTAL_BURST} concurrent requests in ${totalMs.toFixed(1)}ms | P50=${p50.toFixed(1)}ms P95=${p95.toFixed(1)}ms P99=${p99.toFixed(1)}ms | 0 errors | 429 rate-limit verified)`,
);
