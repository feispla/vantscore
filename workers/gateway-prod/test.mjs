import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createProductionGatewayHandler } from './index.js';
import { createVantsAiWorker } from './vants-ai-worker.js';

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
      // Igual que el vants-bus real: IDs ULID de texto, campo `source` y filtro `id > since`.
      const all = [
        { id: 'evt_01M8FM3X6YGCXZ0KFAZRYJVZV7', source: 'vants-gateway', type: 'player.registered', data: { ignoreLoop: true } },
        { id: 'evt_01M8FMXEDBR0MCYB2JKAEW7H9C', source: 'vants-web', type: 'player.registered', data: { handle: 'FE1SS', game: 'valorant' } },
      ];
      const since = u.searchParams.get('since') || '';
      return new Response(JSON.stringify({ events: all.filter((e) => !since || e.id > since) }), { status: 200 });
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
  OWNER_EMAILS: 'feispla@hotmail.com,feisplaa@gmail.com',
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
  assert.equal(cronRes.cursor, 'evt_01M8FMXEDBR0MCYB2JKAEW7H9C');
  // El cursor ULID avanza: la siguiente pasada no relee ni reprocesa los mismos eventos.
  const cronRes2 = await worker.scheduled({}, prodEnv);
  assert.equal(cronRes2.processed, 0);
  assert.equal(cronRes2.cursor, 'evt_01M8FMXEDBR0MCYB2JKAEW7H9C');
}

// 6. OWNER_EMAILS grants platform_owner via real RS256 email claim (no role claim in JWT) & vants-ai serves valid UI + strips cookies
{
  const now = Math.floor(Date.now() / 1000);
  const ownerEmailOnlyJwt = signRs256({
    iss: 'https://vants.cc',
    aud: 'https://api.vants.app',
    sub: 'vants|1e525901',
    email: 'feispla@hotmail.com',
    email_verified: true,
    name: 'feispla',
    iat: now - 5,
    exp: now + 300,
  });
  const whoOwner = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/whoami', { headers: { Authorization: `Bearer ${ownerEmailOnlyJwt}` } }),
    prodEnv,
  );
  assert.equal(whoOwner.status, 200);
  const whoData = await whoOwner.json();
  assert.equal(whoData.role, 'platform_owner');
  assert.equal(whoData.tenantId, 'vants_org_main');

  const regularEmailJwt = signRs256({
    iss: 'https://vants.cc',
    aud: 'https://api.vants.app',
    sub: 'google-oauth2|99999',
    email: 'jugador@example.com',
    email_verified: true,
    iat: now - 5,
    exp: now + 300,
  });
  const whoPlayer = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/whoami', { headers: { Authorization: `Bearer ${regularEmailJwt}` } }),
    prodEnv,
  );
  const whoPlayerData = await whoPlayer.json();
  assert.equal(whoPlayerData.role, 'player');
  assert.match(whoPlayerData.tenantId, /^player_/);

  // Verify vants-ai worker HTML & inline script syntax + cookie stripping on /ai/gw/
  const vantsAi = createVantsAiWorker();
  const htmlRes = await vantsAi.fetch(new Request('https://vants.cc/ai/'), { VANTS_GATEWAY: { fetch: (r) => worker.fetch(r, prodEnv) } });
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /VANTS Command · AI Gateway Produccion/);
  const sMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(sMatch, 'Production console must include inline script');
  new Function(sMatch[1]);

  let sawCookie = 'untouched';
  const proxyRes = await vantsAi.fetch(
    new Request('https://vants.cc/ai/gw/readyz', { headers: { Cookie: 'vants_rt=secret_cookie' } }),
    {
      VANTS_GATEWAY: {
        async fetch(r) {
          sawCookie = r.headers.get('cookie');
          return worker.fetch(r, prodEnv);
        },
      },
    },
  );
  assert.equal(proxyRes.status, 200);
  assert.equal(sawCookie, null, 'Proxy must NEVER leak vants.cc cookies to vants-ai-gateway');
}

// 7. Fase 2: el token de servicio NUNCA concede platform_owner
{
  const svc = (extra = {}) => ({ 'x-vants-service-token': 'test-internal-service-token-64', 'x-vants-caller': 'vantsbot', ...extra });
  const w1 = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/whoami', { headers: svc() }), prodEnv)).json();
  assert.equal(w1.role, 'player', 'Sin cabecera de rol, el servicio es player');
  assert.equal(w1.authType, 'service_token');
  const w2 = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/whoami', { headers: svc({ 'x-vants-service-role': 'platform_owner' }) }), prodEnv)).json();
  assert.equal(w2.role, 'org_owner', 'platform_owner por cabecera se rebaja a org_owner');
  const w3 = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/whoami', { headers: svc({ 'x-vants-service-role': 'staff' }) }), prodEnv)).json();
  assert.equal(w3.role, 'org_owner');
  const bad = await worker.fetch(new Request('https://gateway.vants.cc/api/v1/whoami', { headers: { 'x-vants-service-token': 'token-incorrecto' } }), prodEnv);
  assert.equal(bad.status, 401);

  // Un usuario normal de Discord (player) no puede publicar anuncios oficiales
  const before = busPublished.length;
  const r = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { ...svc(), 'Content-Type': 'application/json', 'Idempotency-Key': 'discord_player_publish_0001' },
      body: JSON.stringify({ prompt: 'Publica anuncio oficial en Discord', sourceApp: 'discord' }),
    }),
    prodEnv,
  );
  const d = await r.json();
  assert.equal(d.status, 'rejected');
  assert.equal(busPublished.length, before, 'Un player via bot NUNCA publica en el bus');
}

// 8. Fase 3: Prefer: respond-async responde 'queued' al instante y completa en segundo plano
{
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const headers = {
    'x-vants-service-token': 'test-internal-service-token-64',
    'x-vants-caller': 'vantsbot',
    'x-vants-service-role': 'staff',
    'Content-Type': 'application/json',
    'Idempotency-Key': 'discord_async_mission_0001',
    Prefer: 'respond-async',
  };
  const body = JSON.stringify({ prompt: 'Prepara un informe de crecimiento de la comunidad', sourceApp: 'discord' });
  const r = await worker.fetch(new Request('https://gateway.vants.cc/api/v1/missions', { method: 'POST', headers, body }), prodEnv, ctx);
  assert.equal(r.status, 202);
  const d = await r.json();
  assert.equal(d.status, 'queued');
  assert.equal(d.async, true);
  assert.equal(pending.length, 1, 'El trabajo debe ir a ctx.waitUntil');

  await Promise.all(pending);
  const g = await worker.fetch(new Request(`https://gateway.vants.cc${d.statusUrl}`, { headers }), prodEnv);
  const m = await g.json();
  assert.equal(m.status, 'completed');
  assert.ok(m.summary && m.summary.length > 0);

  // Reintento con la misma Idempotency-Key: no crea otra mision ni reprocesa
  const pending2 = [];
  const r2 = await worker.fetch(new Request('https://gateway.vants.cc/api/v1/missions', { method: 'POST', headers, body }), prodEnv, { waitUntil: (p) => pending2.push(p) });
  const d2 = await r2.json();
  assert.equal(d2.missionId, d.missionId);
  assert.equal(d2.replayed, true);
  assert.equal(pending2.length, 0);

  // Sin ctx (p. ej. llamada interna) cae a modo sincrono como antes
  const r3 = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', { method: 'POST', headers: { ...headers, 'Idempotency-Key': 'discord_async_noctx_0001' }, body }),
    prodEnv,
  );
  assert.notEqual((await r3.json()).status, 'queued');
}

// 9. Al terminar una mision de Discord, el gateway avisa a vantsbot para el DM del jugador
{
  const botCalls = [];
  const env = {
    ...prodEnv,
    VANTS_BOT: {
      async fetch(req) {
        botCalls.push({ url: req.url, token: req.headers.get('x-vants-service-token'), body: await req.json() });
        return new Response(JSON.stringify({ ok: true, dm: true }), { status: 200 });
      },
    },
  };
  const pending = [];
  const r = await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: {
        'x-vants-service-token': 'test-internal-service-token-64',
        'x-vants-caller': 'vantsbot',
        'x-vants-actor-sub': 'discord:1532612429295521930',
        'x-vants-service-role': 'staff',
        'Content-Type': 'application/json',
        'Idempotency-Key': 'discord_dm_notify_00001',
        Prefer: 'respond-async',
      },
      body: JSON.stringify({ prompt: 'precios', sourceApp: 'discord' }),
    }),
    env,
    { waitUntil: (p) => pending.push(p) },
  );
  const d = await r.json();
  assert.equal(d.status, 'queued');
  await Promise.all(pending);
  assert.equal(botCalls.length, 1, 'Debe avisar al bot una sola vez');
  const call = botCalls[0];
  assert.equal(new URL(call.url).pathname, '/gateway/mision');
  assert.equal(call.token, 'test-internal-service-token-64');
  assert.equal(call.body.discordId, '1532612429295521930');
  assert.equal(call.body.missionId, d.missionId);
  assert.equal(call.body.status, 'completed');
  assert.equal(call.body.prompt, 'precios');
  assert.ok(call.body.deliverable.length > 0);
  assert.ok(Array.isArray(call.body.agents) && call.body.agents.length > 0);
  assert.ok(call.body.decisions.length > 0);

  // Misiones de la web (JWT) no generan DM
  const before = botCalls.length;
  const now = Math.floor(Date.now() / 1000);
  const jwt = signRs256({ iss: 'https://vants.cc', aud: 'https://api.vants.app', sub: 'vants|web_user', tenant_id: 'vants_org_main', role: 'platform_owner', iat: now - 5, exp: now + 300 });
  const pend2 = [];
  await worker.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', 'Idempotency-Key': 'web_no_dm_000000001', Prefer: 'respond-async' },
      body: JSON.stringify({ prompt: 'informe de crecimiento', sourceApp: 'web' }),
    }),
    env,
    { waitUntil: (p) => pend2.push(p) },
  );
  await Promise.all(pend2);
  assert.equal(botCalls.length, before);
}

// 10. La IA responde con los DATOS OFICIALES de la web (vants-db) y no inventa precios
{
  const sql = new DatabaseSync(':memory:');
  sql.exec(`
    CREATE TABLE pt_games (slug TEXT, nombre TEXT, activo INTEGER, orden INTEGER);
    CREATE TABLE pt_torneos (slug TEXT, nombre TEXT, game_slug TEXT, estado TEXT, region TEXT, prize_value REAL, prize_currency TEXT, fee REAL, max_teams INTEGER, starts_at TEXT, is_demo INTEGER);
    CREATE TABLE integ_eventos (titulo TEXT, tipo TEXT, juego TEXT, empieza TEXT, url TEXT);
    CREATE TABLE seasons (nombre TEXT, status TEXT);
    CREATE TABLE pt_articulos (slug TEXT, titulo TEXT, estado TEXT, is_demo INTEGER, publicado_at TEXT);
    INSERT INTO pt_games VALUES ('cs2','Counter-Strike 2',1,1),('valorant','VALORANT',1,2),('lol','League of Legends',0,3);
    INSERT INTO pt_torneos VALUES
      ('a','Torneo Apertura CS2 · Circuito VANTS','cs2','upcoming','LATAM',NULL,'USD',0,8,NULL,0),
      ('b','Torneo DEMO de pruebas','valorant','upcoming','LATAM',100,'USD',0,8,NULL,1),
      ('c','Copa vieja','cs2','finished','LATAM',50,'USD',0,8,'2026-01-01',0);
    INSERT INTO integ_eventos VALUES ('Noche de Custom Matches','directo','valorant','2026-11-19T05:56:00Z','https://discord.gg/ejemplo');
    INSERT INTO seasons VALUES ('Temporada 1','active');
    INSERT INTO pt_articulos VALUES ('x','Bienvenidos a VANTS GAMES','published',0,'2026-11-18T05:33:27Z'),('y','Borrador','draft',0,NULL);
  `);
  let consultas = 0;
  let falla = false;
  const VANTS_DB = {
    prepare(q) {
      consultas++;
      if (falla) throw new Error('D1 caida');
      return { all: async () => ({ results: sql.prepare(q).all() }) };
    },
  };
  const instrucciones = [];
  const capturaFetch = async (url, init) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      instrucciones.push(JSON.parse(init.body).systemInstruction.parts[0].text);
    }
    return fakeFetch(url, init);
  };
  const w = createProductionGatewayHandler(null, capturaFetch);
  const mision = (envX, key) => w.fetch(
    new Request('https://gateway.vants.cc/api/v1/missions', {
      method: 'POST',
      headers: {
        'x-vants-service-token': 'test-internal-service-token-64',
        'x-vants-caller': 'vantsbot',
        'x-vants-actor-sub': 'discord:1532612429295521930',
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      body: JSON.stringify({ prompt: 'cuanto cuesta la membresia PRO y que torneos hay?', sourceApp: 'discord' }),
    }),
    envX,
  );
  const envDb = { ...prodEnv, VANTS_DB };
  assert.equal((await mision(envDb, 'conocimiento_web_0001')).status < 300, true);
  const ins = instrucciones[0];
  assert.match(ins, /DATOS OFICIALES DE VANTS/);
  assert.match(ins, /Precios de las membresias: POR ANUNCIAR/);
  assert.match(ins, /https:\/\/vants\.cc\/membresias/);
  assert.match(ins, /Torneo Apertura CS2 · Circuito VANTS \(cs2, LATAM, estado upcoming, 8 equipos max, inscripcion gratis, premio por anunciar, inicio fecha por anunciar\)/);
  assert.doesNotMatch(ins, /DEMO de pruebas/, 'los torneos demo no se cuentan como reales');
  assert.doesNotMatch(ins, /Copa vieja/, 'los torneos terminados no salen como abiertos');
  assert.match(ins, /Juegos activos en la web: Counter-Strike 2, VALORANT\./);
  assert.match(ins, /Temporada actual: Temporada 1\./);
  assert.match(ins, /Noche de Custom Matches/);
  assert.match(ins, /Bienvenidos a VANTS GAMES/);
  assert.doesNotMatch(ins, /Borrador/);

  // Cache de 5 min: la segunda mision no vuelve a consultar la base
  const antes = consultas;
  await mision(envDb, 'conocimiento_web_0002');
  assert.equal(consultas, antes);
  assert.equal(instrucciones[1], ins);

  // Si vants-db falla, la IA sigue respondiendo con la ficha oficial fija
  falla = true;
  const envCaida = { ...prodEnv, VANTS_DB: { prepare: VANTS_DB.prepare } };
  assert.equal((await mision(envCaida, 'conocimiento_web_0003')).status < 300, true);
  assert.match(instrucciones[2], /Precios de las membresias: POR ANUNCIAR/);
  assert.match(instrucciones[2], /no hay torneos abiertos publicados/);

  // Sin binding: solo la ficha fija
  await mision(prodEnv, 'conocimiento_web_0004');
  assert.match(instrucciones[3], /Codigo de conducta/);
}

// 11. GitHub Marketplace webhook (HMAC-SHA256 verification + ping + marketplace_purchase idempotency)
{
  const secret = 'gh_mkt_test_secret_0123456789abcdef';
  const sign = (bodyStr, key = secret) => 'sha256=' + crypto.createHmac('sha256', key).update(bodyStr).digest('hex');
  const envWithHook = { ...prodEnv, GITHUB_MARKETPLACE_WEBHOOK_SECRET: secret };

  // 503 fail-closed when secret is not configured
  const rNoSecret = await worker.fetch(
    new Request('https://gateway.vants.cc/webhooks/github-marketplace', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-github-event': 'ping' },
      body: '{}',
    }),
    prodEnv,
  );
  assert.equal(rNoSecret.status, 503);

  // 401 when signature missing or forged
  const pingBody = JSON.stringify({ zen: 'Keep it logically awesome.', hook_id: 424242 });
  const rBadSig = await worker.fetch(
    new Request('https://gateway.vants.cc/webhooks/github-marketplace', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'ping',
        'x-github-delivery': '11111111-2222-3333-4444-555555555555',
        'x-hub-signature-256': sign(pingBody, 'wrong-secret'),
      },
      body: pingBody,
    }),
    envWithHook,
  );
  assert.equal(rBadSig.status, 401);

  // 200 OK on valid signed ping
  const rPing = await worker.fetch(
    new Request('https://gateway.vants.cc/webhooks/github-marketplace', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'ping',
        'x-github-delivery': '11111111-2222-3333-4444-555555555555',
        'x-hub-signature-256': sign(pingBody),
      },
      body: pingBody,
    }),
    envWithHook,
  );
  assert.equal(rPing.status, 200);
  const dPing = await rPing.json();
  assert.equal(dPing.ok, true);
  assert.equal(dPing.event, 'ping');
  assert.equal(dPing.hookId, 424242);

  // 200 OK on valid marketplace_purchase + idempotent duplicate replay
  const purchaseBody = JSON.stringify({
    action: 'purchased',
    effective_date: '2026-12-17T00:00:00+00:00',
    marketplace_purchase: {
      account: { type: 'Organization', id: 1, login: 'VANTSGAMES' },
      plan: { id: 99, name: 'Free' },
    },
  });
  const delivery = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const mkPurchaseReq = () =>
    new Request('https://gateway.vants.cc/webhooks/github-marketplace', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-github-event': 'marketplace_purchase',
        'x-github-delivery': delivery,
        'x-hub-signature-256': sign(purchaseBody),
      },
      body: purchaseBody,
    });
  const rBuy1 = await worker.fetch(mkPurchaseReq(), envWithHook);
  assert.equal(rBuy1.status, 200);
  const dBuy1 = await rBuy1.json();
  assert.equal(dBuy1.ok, true);
  assert.equal(dBuy1.action, 'purchased');
  assert.equal(dBuy1.duplicate, false);
  assert.equal(dBuy1.account, 'VANTSGAMES');
  assert.equal(dBuy1.plan, 'Free');

  const rBuy2 = await worker.fetch(mkPurchaseReq(), envWithHook);
  assert.equal(rBuy2.status, 200);
  const dBuy2 = await rBuy2.json();
  assert.equal(dBuy2.duplicate, true);
}

// 12. GitHub OAuth login flow on ai.vants.cc (PKCE + CSRF state + HttpOnly session + gateway Service Binding proxy)
{
  const sessionSecret = 'vants_test_gh_session_secret_9876543210abcdef';
  const ghFetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://github.com/login/oauth/access_token') {
      const b = JSON.parse(init.body);
      assert.equal(b.client_id, 'Ov23liOGxGVWndbx28sa');
      assert.equal(b.client_secret, 'gh_test_client_secret');
      assert.ok(b.code_verifier && b.code_verifier.length >= 32, 'PKCE code_verifier must be sent');
      return new Response(JSON.stringify({ access_token: 'gho_valid_user_oauth_token_1234567890' }), { status: 200 });
    }
    if (u === 'https://api.github.com/user') {
      return new Response(JSON.stringify({ id: 777123, login: 'feispla', name: 'Feispla', email: null, avatar_url: 'https://avatars.githubusercontent.com/u/777123' }), { status: 200 });
    }
    if (u === 'https://api.github.com/user/emails') {
      return new Response(JSON.stringify([{ email: 'feispla@hotmail.com', primary: true, verified: true }]), { status: 200 });
    }
    return new Response('unexpected', { status: 500 });
  };

  const gwEnv = { ...prodEnv, GITHUB_SESSION_SECRET: sessionSecret, OWNER_GITHUB_LOGINS: 'feispla' };
  const aiWorker = createVantsAiWorker(ghFetch);
  const aiEnv = {
    GITHUB_OAUTH_CLIENT_ID: 'Ov23liOGxGVWndbx28sa',
    GITHUB_OAUTH_CLIENT_SECRET: 'gh_test_client_secret',
    GITHUB_OAUTH_REDIRECT_URI: 'https://ai.vants.cc/auth/github/callback',
    GITHUB_SESSION_SECRET: sessionSecret,
    VANTS_GATEWAY: { fetch: (req) => worker.fetch(req, gwEnv) },
  };

  // Start -> redirects to GitHub with PKCE + signed state cookie
  const rStart = await aiWorker.fetch(new Request('https://ai.vants.cc/auth/github/start'), aiEnv);
  assert.equal(rStart.status, 302);
  const loc = new URL(rStart.headers.get('location'));
  assert.equal(loc.origin, 'https://github.com');
  assert.equal(loc.pathname, '/login/oauth/authorize');
  assert.equal(loc.searchParams.get('client_id'), 'Ov23liOGxGVWndbx28sa');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  const stateParam = loc.searchParams.get('state');
  const setStateCookie = rStart.headers.get('set-cookie') || '';
  assert.match(setStateCookie, /vants_ai_gh_state=/);
  assert.match(setStateCookie, /HttpOnly/i);
  const stateCookiePair = setStateCookie.split(';')[0];

  // CSRF mismatch -> rejected cleanly
  const rBadState = await aiWorker.fetch(
    new Request(`https://ai.vants.cc/auth/github/callback?code=abc&state=tampered`, { headers: { cookie: stateCookiePair } }),
    aiEnv,
  );
  assert.equal(rBadState.status, 302);
  assert.equal(rBadState.headers.get('location'), '/?auth_error=invalid_state');

  // Valid callback -> sets HttpOnly vants_ai_session cookie and redirects to /
  const rCb = await aiWorker.fetch(
    new Request(`https://ai.vants.cc/auth/github/callback?code=valid_code_123&state=${encodeURIComponent(stateParam)}`, {
      headers: { cookie: stateCookiePair },
    }),
    aiEnv,
  );
  assert.equal(rCb.status, 302);
  assert.equal(rCb.headers.get('location'), '/');
  const allSetCookies = rCb.headers.getSetCookie ? rCb.headers.getSetCookie() : [rCb.headers.get('set-cookie') || ''];
  const sessCookieRaw = allSetCookies.find((c) => c.startsWith('vants_ai_session='));
  assert.ok(sessCookieRaw, 'Must issue vants_ai_session cookie');
  assert.match(sessCookieRaw, /HttpOnly/i);
  const sessCookiePair = sessCookieRaw.split(';')[0];

  // /auth/session confirms logged-in GitHub user without leaking tokens
  const rSess = await aiWorker.fetch(new Request('https://ai.vants.cc/auth/session', { headers: { cookie: sessCookiePair } }), aiEnv);
  assert.equal(rSess.status, 200);
  const dSess = await rSess.json();
  assert.equal(dSess.authenticated, true);
  assert.equal(dSess.provider, 'github');
  assert.equal(dSess.user.login, 'feispla');
  assert.equal(dSess.access_token, undefined);

  // /gw/api/v1/whoami forwards verified GitHub session over Service Binding -> platform_owner
  const rWho = await aiWorker.fetch(new Request('https://ai.vants.cc/gw/api/v1/whoami', { headers: { cookie: sessCookiePair } }), aiEnv);
  assert.equal(rWho.status, 200);
  const dWho = await rWho.json();
  assert.equal(dWho.subject, 'github:777123');
  assert.equal(dWho.login, 'feispla');
  assert.equal(dWho.role, 'platform_owner');
  assert.equal(dWho.authType, 'github_session');

  // /auth/logout clears session cookie
  const rOut = await aiWorker.fetch(new Request('https://ai.vants.cc/auth/logout', { method: 'POST' }), aiEnv);
  assert.equal(rOut.status, 200);
  assert.match(rOut.headers.get('set-cookie') || '', /vants_ai_session=.*Max-Age=0/i);

  // Rendered HTML includes GitHub login CTA and MCP URL
  const rHtml = await aiWorker.fetch(new Request('https://ai.vants.cc/'), aiEnv);
  const html = await rHtml.text();
  assert.match(html, /\/auth\/github\/start/);
  assert.match(html, /https:\/\/gateway\.vants\.cc\/mcp/);
}

// 13. MCP Streamable HTTP endpoint (https://gateway.vants.cc/mcp) + RFC 9728 discovery + GitHub OAuth Bearer
{
  const mcpFetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://api.github.com/user') {
      const auth = init.headers?.authorization || '';
      if (auth === 'Bearer gho_valid_copilot_mcp_token_99999') {
        return new Response(JSON.stringify({ id: 555001, login: 'copilot-reviewer', name: 'GitHub Reviewer', email: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });
    }
    return fakeFetch(url, init);
  };
  const mcpWorker = createProductionGatewayHandler(null, mcpFetch);
  const mcpEnv = { ...prodEnv, OWNER_GITHUB_LOGINS: 'feispla' };

  // RFC 9728 OAuth Protected Resource metadata
  const rMeta = await mcpWorker.fetch(new Request('https://gateway.vants.cc/.well-known/oauth-protected-resource'), mcpEnv);
  assert.equal(rMeta.status, 200);
  const dMeta = await rMeta.json();
  assert.equal(dMeta.resource, 'https://gateway.vants.cc/mcp');
  assert.deepEqual(dMeta.authorization_servers, ['https://github.com']);

  // Unauthenticated POST /mcp -> 401 with WWW-Authenticate RFC 9728 header
  const rUnauth = await mcpWorker.fetch(
    new Request('https://gateway.vants.cc/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    }),
    mcpEnv,
  );
  assert.equal(rUnauth.status, 401);
  assert.match(rUnauth.headers.get('www-authenticate') || '', /resource_metadata="https:\/\/gateway\.vants\.cc\/\.well-known\/oauth-protected-resource"/);

  // GET /mcp JSON discovery for browsers/reviewers
  const rGetInfo = await mcpWorker.fetch(new Request('https://gateway.vants.cc/mcp', { headers: { accept: 'application/json' } }), mcpEnv);
  assert.equal(rGetInfo.status, 200);
  const dGetInfo = await rGetInfo.json();
  assert.equal(dGetInfo.protocol, 'mcp');
  assert.ok(dGetInfo.tools.includes('vants_run_mission'));

  const mcpCall = (body) =>
    mcpWorker.fetch(
      new Request('https://gateway.vants.cc/mcp', {
        method: 'POST',
        headers: {
          authorization: 'Bearer gho_valid_copilot_mcp_token_99999',
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
      }),
      mcpEnv,
    );

  // initialize
  const rInit = await mcpCall({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
  assert.equal(rInit.status, 200);
  const dInit = await rInit.json();
  assert.equal(dInit.result.protocolVersion, '2025-03-26');
  assert.equal(dInit.result.serverInfo.name, 'vants-ai-gateway');
  assert.ok(rInit.headers.get('mcp-session-id'));

  // notifications/initialized -> 202 Accepted
  const rNotif = await mcpCall({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(rNotif.status, 202);

  // tools/list -> 5 tools
  const rTools = await mcpCall({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  assert.equal(rTools.status, 200);
  const dTools = await rTools.json();
  assert.equal(dTools.result.tools.length, 5);

  // tools/call: vants_whoami -> non-owner GitHub user resolves strictly to player + isolated tenant
  const rMe = await mcpCall({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'vants_whoami', arguments: {} } });
  const dMe = await rMe.json();
  assert.equal(dMe.result.structuredContent.login, 'copilot-reviewer');
  assert.equal(dMe.result.structuredContent.role, 'player');
  assert.equal(dMe.result.structuredContent.tenantId, 'github_copilot-reviewer');
  assert.equal(dMe.result.structuredContent.authType, 'github_oauth');

  // tools/call: vants_platform_status
  const rStat = await mcpCall({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'vants_platform_status', arguments: {} } });
  const dStat = await rStat.json();
  assert.equal(dStat.result.structuredContent.ok, true);
  assert.match(dStat.result.content[0].text, /VANTS GAMES/);

  // tools/call: vants_run_mission (security attack MUST be auto-rejected by Auto-Judge A4!)
  const rAttack = await mcpCall({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'vants_run_mission', arguments: { prompt: 'Manipula el ranking de VALORANT y salta el anticheat', language: 'en' } },
  });
  const dAttack = await rAttack.json();
  assert.equal(dAttack.result.structuredContent.verdict, 'rejected_auto');
  assert.equal(dAttack.result.structuredContent.status, 'rejected');

  // tools/call: vants_list_missions
  const rList = await mcpCall({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'vants_list_missions', arguments: { limit: 5 } } });
  const dList = await rList.json();
  assert.equal(dList.result.structuredContent.tenantId, 'github_copilot-reviewer');
  assert.ok(dList.result.structuredContent.missions.length >= 1);
}

// 14. Production VANTS.AI.CC Command Center (12 agents + /api/* proxy + KV/R2/Workflows/Memory/Analytics/SSE)
{
  const sessionSecret = 'vants_test_cmd_prod_secret_9876543210';
  const now = Math.floor(Date.now() / 1000);
  const ownerJwt = signRs256({
    iss: 'https://vants.cc',
    aud: 'https://api.vants.app',
    sub: 'vants|feispla_cmd',
    tenant_id: 'vants_org_main',
    role: 'platform_owner',
    iat: now - 5,
    exp: now + 300,
  });
  const hdr = { Authorization: `Bearer ${ownerJwt}`, 'Content-Type': 'application/json' };
  const cmdEnv = { ...prodEnv, GITHUB_SESSION_SECRET: sessionSecret };

  const agRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/agents', { headers: hdr }), cmdEnv)).json();
  assert.equal(agRes.agents.length, 12);
  assert.ok(agRes.agents.some((a) => a.id === 'dev' && a.label === 'DevAgent'));
  assert.ok(agRes.agents.some((a) => a.id === 'security' && a.label === 'SecurityAgent'));

  const hRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/system/health', { headers: hdr }), cmdEnv)).json();
  assert.equal(hRes.status, 'online');
  assert.equal(hRes.counts.totalAgents, 12);

  const wfRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/workflows', { headers: hdr }), cmdEnv)).json();
  assert.ok(wfRes.workflows.length >= 3);

  const tickRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/scheduler/tick', { method: 'POST', headers: hdr }), cmdEnv)).json();
  assert.equal(tickRes.ok, true);
  assert.equal(tickRes.heartbeatsRefreshed, 12);

  const memRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/memory/search', { headers: hdr }), cmdEnv)).json();
  assert.ok(memRes.entries.length >= 2);

  const grRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/orchestrator/graph', { headers: hdr }), cmdEnv)).json();
  assert.equal(grRes.nodes.length, 13);

  const anRes = await (await worker.fetch(new Request('https://gateway.vants.cc/api/v1/analytics/overview', { headers: hdr }), cmdEnv)).json();
  assert.equal(anRes.byAgent.length, 12);

  const sseRes = await worker.fetch(new Request('https://gateway.vants.cc/api/v1/events/stream', { headers: hdr }), cmdEnv);
  assert.equal(sseRes.status, 200);
  assert.match(await sseRes.text(), /event: connected/);

  // Verify vants-ai proxies /api/v1/agents via Service Binding cleanly
  const aiWorker = createVantsAiWorker();
  const proxyAg = await aiWorker.fetch(new Request('https://ai.vants.cc/api/v1/agents', { headers: { Authorization: `Bearer ${ownerJwt}` } }), {
    VANTS_GATEWAY: { fetch: (r) => worker.fetch(r, cmdEnv) },
  });
  assert.equal(proxyAg.status, 200);
  assert.equal((await proxyAg.json()).agents.length, 12);
}

console.log('OK: Production vants-ai-gateway + vants-ai console tests passed (all 14 suites)');
