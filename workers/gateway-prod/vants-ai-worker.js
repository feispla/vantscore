/**
 * Worker frontend `vants-ai` para https://vants.cc/ai/ y https://ai.vants.cc/
 * - Sirve la consola oficial VANTS Command (10 agentes + Gemini real + Auto-Judge).
 * - Autenticación directa con GitHub OAuth 2.0 + PKCE (`Vants OAuth`) en ai.vants.cc:
 *     GET  /auth/github/start     -> redirige a GitHub con state firmado + PKCE S256
 *     GET  /auth/github/callback  -> intercambia code, verifica usuario, emite cookie HttpOnly firmada (`vants_ai_session`)
 *     GET  /auth/session          -> devuelve perfil de sesión actual (sin exponer tokens)
 *     POST /auth/logout           -> cierra la sesión de ai.vants.cc
 * - Proxea /ai/gw/* y /gw/* por Service Binding (VANTS_GATEWAY) hacia `vants-ai-gateway`
 *   preservando Authorization o inyectando la sesión GitHub verificada (sin filtrar cookies crudas).
 */
import { renderProductionConsoleHtml } from './ui.js';
import {
  buildCookie,
  parseCookies,
  randomB64u,
  safeTimingEqualStr,
  sha256B64u,
  signHmacToken,
  verifyHmacToken,
} from './github-auth.js';

const GATEWAY_ORIGIN = 'https://gateway.internal';
const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails';

const COOKIE_GH_STATE = 'vants_ai_gh_state';
const COOKIE_AI_SESSION = 'vants_ai_session';
const STATE_TTL_SEC = 600; // 10 min
const SESSION_TTL_SEC = 12 * 3600; // 12 hours

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function redirectWithCookies(location, cookies = []) {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

function isGitHubOAuthConfigured(env) {
  return Boolean(
    String(env.GITHUB_OAUTH_CLIENT_ID || '').trim() &&
    String(env.GITHUB_OAUTH_CLIENT_SECRET || '').trim() &&
    String(env.GITHUB_SESSION_SECRET || '').trim(),
  );
}

function resolveRedirectUri(url, env) {
  const configured = String(env.GITHUB_OAUTH_REDIRECT_URI || '').trim();
  if (configured) return configured;
  return `${url.origin}/auth/github/callback`;
}

async function handleGitHubStart(req, url, env) {
  if (!isGitHubOAuthConfigured(env)) {
    return json({ ok: false, error: 'GITHUB_OAUTH_NOT_CONFIGURED' }, 503);
  }
  const clientId = String(env.GITHUB_OAUTH_CLIENT_ID).trim();
  const sessionSecret = String(env.GITHUB_SESSION_SECRET).trim();
  const redirectUri = resolveRedirectUri(url, env);
  const state = randomB64u(24);
  const verifier = randomB64u(32);
  const challenge = await sha256B64u(verifier);
  const nowSec = Math.floor(Date.now() / 1000);

  const stateToken = await signHmacToken(
    'vgs1',
    { state, verifier, redirectUri, iat: nowSec, exp: nowSec + STATE_TTL_SEC },
    sessionSecret,
  );

  const authUrl = new URL(GITHUB_AUTHORIZE_URL);
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'read:user user:email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  const secure = url.protocol === 'https:';
  const cookie = buildCookie(COOKIE_GH_STATE, stateToken, {
    path: '/auth/github',
    maxAge: STATE_TTL_SEC,
    secure,
    sameSite: 'Lax',
    httpOnly: true,
  });

  return redirectWithCookies(authUrl.toString(), [cookie]);
}

async function handleGitHubCallback(req, url, env, fetchImpl) {
  const secure = url.protocol === 'https:';
  const clearStateCookie = buildCookie(COOKIE_GH_STATE, '', {
    path: '/auth/github',
    maxAge: 0,
    secure,
    sameSite: 'Lax',
    httpOnly: true,
  });

  if (!isGitHubOAuthConfigured(env)) {
    return redirectWithCookies('/?auth_error=oauth_not_configured', [clearStateCookie]);
  }

  const ghErr = (url.searchParams.get('error') || '').trim();
  if (ghErr) {
    const safeErr = ghErr.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'access_denied';
    return redirectWithCookies(`/?auth_error=${safeErr}`, [clearStateCookie]);
  }

  const code = (url.searchParams.get('code') || '').trim();
  const state = (url.searchParams.get('state') || '').trim();
  if (!code || !state) {
    return redirectWithCookies('/?auth_error=missing_code', [clearStateCookie]);
  }

  const sessionSecret = String(env.GITHUB_SESSION_SECRET).trim();
  const cookies = parseCookies(req);
  const stateData = await verifyHmacToken(cookies[COOKIE_GH_STATE] || '', 'vgs1', sessionSecret);
  if (!stateData || !safeTimingEqualStr(stateData.state, state)) {
    return redirectWithCookies('/?auth_error=invalid_state', [clearStateCookie]);
  }

  const clientId = String(env.GITHUB_OAUTH_CLIENT_ID).trim();
  const clientSecret = String(env.GITHUB_OAUTH_CLIENT_SECRET).trim();
  const redirectUri = stateData.redirectUri || resolveRedirectUri(url, env);

  const tokenRes = await fetchImpl(GITHUB_TOKEN_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'vants-ai-command',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
      code_verifier: stateData.verifier,
    }),
  }).catch(() => null);

  if (!tokenRes || !tokenRes.ok) {
    return redirectWithCookies('/?auth_error=token_exchange_failed', [clearStateCookie]);
  }

  const tokenJson = await tokenRes.json().catch(() => null);
  const ghAccessToken = typeof tokenJson?.access_token === 'string' ? tokenJson.access_token.trim() : '';
  if (!ghAccessToken) {
    return redirectWithCookies('/?auth_error=missing_access_token', [clearStateCookie]);
  }

  const ghHeaders = {
    authorization: `Bearer ${ghAccessToken}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'vants-ai-command',
    'x-github-api-version': '2022-11-28',
  };

  const userRes = await fetchImpl(GITHUB_USER_URL, { headers: ghHeaders }).catch(() => null);
  if (!userRes || !userRes.ok) {
    return redirectWithCookies('/?auth_error=github_user_failed', [clearStateCookie]);
  }
  const ghUser = await userRes.json().catch(() => null);
  if (!ghUser || !ghUser.id || !ghUser.login) {
    return redirectWithCookies('/?auth_error=github_profile_invalid', [clearStateCookie]);
  }

  let email = typeof ghUser.email === 'string' ? ghUser.email.trim().toLowerCase() : '';
  let emailVerified = false;
  const emailsRes = await fetchImpl(GITHUB_EMAILS_URL, { headers: ghHeaders }).catch(() => null);
  if (emailsRes && emailsRes.ok) {
    const list = await emailsRes.json().catch(() => null);
    if (Array.isArray(list)) {
      const primary = list.find((e) => e && e.primary && e.verified && typeof e.email === 'string');
      const anyVerified = primary || list.find((e) => e && e.verified && typeof e.email === 'string');
      if (anyVerified) {
        email = anyVerified.email.trim().toLowerCase();
        emailVerified = true;
      }
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const sessionPayload = {
    v: 1,
    iss: 'https://ai.vants.cc',
    provider: 'github',
    sub: `github:${ghUser.id}`,
    login: String(ghUser.login).slice(0, 80),
    name: String(ghUser.name || ghUser.login).slice(0, 80),
    email: email || null,
    email_verified: emailVerified,
    avatar: typeof ghUser.avatar_url === 'string' ? ghUser.avatar_url.slice(0, 300) : null,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };

  const sessionToken = await signHmacToken('vgh1', sessionPayload, sessionSecret);
  const sessionCookie = buildCookie(COOKIE_AI_SESSION, sessionToken, {
    path: '/',
    maxAge: SESSION_TTL_SEC,
    secure,
    sameSite: 'Lax',
    httpOnly: true,
  });

  return redirectWithCookies('/', [clearStateCookie, sessionCookie]);
}

async function readValidSession(req, env) {
  const sessionSecret = String(env.GITHUB_SESSION_SECRET || '').trim();
  if (!sessionSecret) return null;
  const cookies = parseCookies(req);
  const raw = cookies[COOKIE_AI_SESSION] || '';
  if (!raw) return null;
  const payload = await verifyHmacToken(raw, 'vgh1', sessionSecret);
  if (!payload || payload.provider !== 'github' || !payload.sub) return null;
  return { raw, payload };
}

async function proxyGateway(req, targetPath, search, env) {
  const binding = env.VANTS_GATEWAY;
  if (!binding || typeof binding.fetch !== 'function') {
    return json({ ok: false, error: 'GATEWAY_BINDING_MISSING' }, 503);
  }
  const h = new Headers();
  for (const name of ['authorization', 'content-type', 'accept', 'idempotency-key', 'x-trace-id', 'last-event-id', 'x-vants-signature', 'x-vants-timestamp', 'prefer']) {
    const val = req.headers.get(name);
    if (val) h.set(name, val);
  }
  if (!h.has('authorization')) {
    const sess = await readValidSession(req, env);
    if (sess) h.set('authorization', `Bearer ${sess.raw}`);
  }
  const isWrite = !['GET', 'HEAD'].includes(req.method.toUpperCase());
  const upstream = await binding.fetch(
    new Request(GATEWAY_ORIGIN + targetPath + search, {
      method: req.method,
      headers: h,
      body: isWrite ? await req.arrayBuffer() : undefined,
      redirect: 'manual',
    }),
  );
  const out = new Headers(upstream.headers);
  out.delete('set-cookie');
  out.set('cache-control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export function createVantsAiWorker(fetchImpl = fetch) {
  return {
    async fetch(req, env = {}) {
      const url = new URL(req.url);
      const p = url.pathname;
      const method = req.method.toUpperCase();

      if (p === '/auth/github/start' && method === 'GET') {
        return handleGitHubStart(req, url, env);
      }

      if (p === '/auth/github/callback' && method === 'GET') {
        return handleGitHubCallback(req, url, env, fetchImpl);
      }

      if (p === '/auth/session' && method === 'GET') {
        const sess = await readValidSession(req, env);
        if (!sess) {
          return json({ authenticated: false, provider: null, user: null, githubOAuthConfigured: isGitHubOAuthConfigured(env) });
        }
        const u = sess.payload;
        return json({
          authenticated: true,
          provider: 'github',
          user: { sub: u.sub, login: u.login, name: u.name, email: u.email, avatar: u.avatar },
        });
      }

      if (p === '/auth/logout' && method === 'POST') {
        const secure = url.protocol === 'https:';
        const clear = buildCookie(COOKIE_AI_SESSION, '', {
          path: '/',
          maxAge: 0,
          secure,
          sameSite: 'Lax',
          httpOnly: true,
        });
        return json({ ok: true }, 200, { 'set-cookie': clear });
      }

      if (p.startsWith('/api/')) {
        return proxyGateway(req, p, url.search, env);
      }
      if (p.startsWith('/ai/gw/')) {
        return proxyGateway(req, p.slice(6), url.search, env);
      }
      if (p.startsWith('/gw/')) {
        return proxyGateway(req, p.slice(3), url.search, env);
      }

      if (p === '/ai/healthz' || p === '/healthz') {
        return json({
          ok: true,
          service: 'vants-ai',
          brand: 'VANTS.AI.CC',
          gatewayBound: Boolean(env.VANTS_GATEWAY),
          assetsBound: Boolean(env.ASSETS),
          githubOAuthConfigured: isGitHubOAuthConfigured(env),
        });
      }

      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        return env.ASSETS.fetch(req);
      }

      if (p === '/' || p === '/ai' || p === '/ai/' || p.startsWith('/ai/')) {
        return new Response(renderProductionConsoleHtml(), {
          status: 200,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
          },
        });
      }

      return Response.redirect('https://vants.cc/ai/', 302);
    },
  };
}

export default createVantsAiWorker();
