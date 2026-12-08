import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createProductionGatewayHandler } from './index.js';

// Generate ephemeral RSA-2048 keypair for real WebCrypto RS256 JWKS verification tests
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'vants-test-k1', alg: 'RS256', use: 'sig' };

function signRs256(payload) {
  const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'vants-test-k1' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${hdr}.${body}`), privateKey).toString('base64url');
  return `${hdr}.${body}.${sig}`;
}

const busPublished = [];
const fakeBusBinding = {
  async fetch(req) {
    const u = new URL(req.url);
    if (req.method === 'POST' && u.pathname === '/events') {
      const body = await req.json();
      busPublished.push({ project: req.headers.get('x-vants-project'), sig: req.headers.get('x-vants-signature'), body });
      return new Response(JSON.stringify({ ok: true, id: busPublished.length }), { status: 201 });
    }
    if (req.method === 'GET' && u.pathname === '/events') {
      return new Response(
        JSON.stringify({
          events: [
            { id: 101, project: 'vants-gateway', type: 'player.registered', data: { ignoreLoop: true } },
            { id: 102, project: 'vants-web', type: 'player.registered', data: { handle: 'FE1SS', game: 'valorant' } },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  },
};

const fakeFetch = async (url) => {
  if (String(url).includes('/.well-known/jwks.json')) {
    return new Response(JSON.stringify({ keys: [pubJwk] }), { status: 200 });
  }
  if (String(url).includes('generativelanguage.googleapis.com')) {
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    selectedAgents: ['tournament', 'community'],
                    summary: 'Torneo relampago VALORANT listo para anuncio oficial.',
                    deliverable: 'ANUNCIO VANTS: Copa VALORANT 5v5 este viernes 20:00 LATAM.',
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
      { status: 200 },
    );
  }
  return new Response('unexpected url', { status: 500 });
};

const worker = createProductionGatewayHandler(null, fakeFetch);
const prodEnv = {
  APP_ENV: 'production',
  AUTH_MODE: 'vants_jwks',
  VANTS_AUTH_ISSUER: 'https://vants.cc',
  VANTS_AUTH_AUDIENCE: 'https://api.vants.app',
  VANTS_AUTH_JWKS_URL: 'https://vants.cc/.well-known/jwks.json',
  DRY_RUN: 'false',
  EXTERNAL_ACTIONS_ENABLED: 'true',
  MODEL_PROVIDER: 'gemini',
  GEMINI_MODEL: 'gemini-flash-lite-latest',
  GEMINI_API_KEY: 'test-key-only',
  VANTS_BUS_SECRET: 'test-bus-hmac-secret',
  VANTS_BUS_PROJECT: 'vants-gateway',
  GATEWAY_SERVICE_TOKEN: 'test-internal-service-token-64',
  VANTS_BUS: fakeBusBinding,
};

// 1. Fail-closed if fixture mode attempted in production
{
  const r = await worker.fetch(new Request('https://gateway.vants.cc/healthz'), { ...prodEnv, PREVIEW_AUTH_MODE: 'fixture' });
  assert.equal(r.status, 500);
}

// 2. Readyz reports production autonomous live config
{
  const r = await worker.fetch(new Request('https://gateway.vants.cc/readyz'), prodEnv);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.env, 'production');
  assert.equal(d.authMode, 'vants_jwks');
  assert.equal(d.approvalMode, 'autonomous');
  assert.equal(d.dryRun, false);
  assert.equal(d.externalActionsEnabled, true);
  assert.equal(d.busBound, true);
}

// 3. Rejects preview fixture tokens and unauthenticated requests in production
{
  const r1 = await worker.fetch(new Request('https://gateway.vants.cc/api/v1/agents'), prodEnv);
  assert.equal(r1.status, 401);
  const r2 = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/agents', { headers: { Authorization: 'Bearer preview-owner-token' } }),
    prodEnv,
  );
  assert.equal(r2.status, 401);
}

// 4. Real RS256 JWT + Gemini + Auto-Judge executes REAL action via signed VANTS-BUS publish
{
  const now = Math.floor(Date.now() / 1000);
  const ownerJwt = signRs256({
    iss: 'https://vants.cc',
    aud: 'https://api.vants.app',
    sub: 'vants|feispla',
    tenant_id: 'vants_org_main',
    role: 'platform_owner',
    iat: now - 5,
    exp: now + 300,
  });

  const m = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ownerJwt}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'prod_rs256_mission_0001',
      },
      body: JSON.stringify({ prompt: 'Publica anuncio oficial de Copa VALORANT', sourceApp: 'web', game: 'valorant' }),
    }),
    prodEnv,
  );
  assert.equal(m.status, 202);
  const body = await m.json();
  assert.equal(body.verdict, 'approved_auto');
  assert.equal(body.status, 'completed');
  assert.equal(body.decisions[0].execution.executed, true);
  assert.equal(busPublished.length, 1);
  assert.equal(busPublished[0].project, 'vants-gateway');
  assert.equal(busPublished[0].body.type, 'post.generated');
  assert.ok(busPublished[0].sig && busPublished[0].sig.length === 64);

  // Player RS256 JWT attempting official publish -> Auto-Judge BLOCKS & zero bus publish!
  const playerJwt = signRs256({
    iss: 'https://vants.cc',
    aud: 'https://api.vants.app',
    sub: 'vants|player_99',
    tenant_id: 'vants_org_main',
    role: 'player',
    iat: now - 5,
    exp: now + 300,
  });
  const bad = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${playerJwt}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'prod_player_blocked_001',
      },
      body: JSON.stringify({ prompt: 'Publica anuncio oficial de Copa VALORANT', sourceApp: 'web', game: 'valorant' }),
    }),
    prodEnv,
  );
  assert.equal(bad.status, 202);
  const badBody = await bad.json();
  assert.equal(badBody.verdict, 'rejected_auto');
  assert.equal(badBody.status, 'rejected');
  assert.equal(busPublished.length, 1, 'Blocked player action must NEVER publish to VANTS-BUS');
}

// 5. Autonomous 5-minute Cron ignores own project events (no loop) and processes external ecosystem events
{
  const cronRes = await worker.scheduled({}, prodEnv);
  assert.equal(cronRes.processed, 1);
  assert.equal(cronRes.cursor, 102);
}

console.log('OK: Production vants-ai-gateway tests passed (all 5 suites)');
