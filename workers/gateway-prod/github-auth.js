/**
 * Shared WebCrypto helpers for Vants OAuth (GitHub OAuth 2.0 + PKCE + HMAC-SHA256 sessions).
 * Used by both `vants-ai` (ai.vants.cc) and `vants-ai-gateway` (gateway.vants.cc).
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export function bytesToB64u(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function b64uToBytes(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomB64u(byteLen = 24) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToB64u(buf);
}

export async function sha256B64u(text) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(String(text || '')));
  return bytesToB64u(new Uint8Array(digest));
}

export async function signHmacToken(prefix, payloadObj, secret) {
  const s = String(secret || '').trim();
  if (!s) throw new Error('HMAC_SECRET_MISSING');
  const bodyB64 = bytesToB64u(enc.encode(JSON.stringify(payloadObj)));
  const signingInput = `${prefix}.${bodyB64}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(signingInput));
  return `${signingInput}.${bytesToB64u(new Uint8Array(sig))}`;
}

export async function verifyHmacToken(token, expectedPrefix, secret, nowSec = () => Math.floor(Date.now() / 1000)) {
  const s = String(secret || '').trim();
  if (!s || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [prefix, bodyB64, sigB64] = parts;
  if (prefix !== expectedPrefix || !bodyB64 || !sigB64) return null;

  let sigBytes;
  try {
    sigBytes = b64uToBytes(sigB64);
  } catch {
    return null;
  }
  if (sigBytes.byteLength !== 32) return null;

  const key = await crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(`${prefix}.${bodyB64}`));
  if (!ok) return null;

  let payload;
  try {
    payload = JSON.parse(dec.decode(b64uToBytes(bodyB64)));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec()) return null;
  return payload;
}

export function parseCookies(req) {
  const raw = req.headers.get('cookie') || '';
  const out = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function buildCookie(name, value, { path = '/', maxAge = 0, secure = true, sameSite = 'Lax', httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`, `Max-Age=${Math.max(0, Math.floor(maxAge))}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function safeTimingEqualStr(a, b) {
  const aa = enc.encode(String(a || ''));
  const bb = enc.encode(String(b || ''));
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}
