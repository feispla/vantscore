/**
 * VANTS.AI.CC Infrastructure Adapters (KV, R2, VANTS-BUS HMAC-SHA256, Structured Logging)
 * --------------------------------------------------------------------------------------
 * - KV (PREVIEW_KV + memory fallback): rate limiting (429), agent heartbeats (TTL), session revocations.
 * - R2 (PREVIEW_R2 + memory fallback): mission report deliverables (.md / .json).
 * - VANTS-BUS HMAC-SHA256: timing-safe signature verification matching gateway-prod & VANTSbot-cf.
 * - Structured JSON logging for Cloudflare Workers Observability.
 */

export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(message)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyVantsBusHmac({ secret, timestampHeader, signatureHeader, rawBody, nowSec = Math.floor(Date.now() / 1000) }) {
  const s = String(secret || '').trim();
  const tsRaw = String(timestampHeader || '').trim();
  const sigRaw = String(signatureHeader || '').trim().replace(/^sha256=/i, '').toLowerCase();
  if (!s || !/^\d{9,12}$/.test(tsRaw) || !/^[0-9a-f]{64}$/.test(sigRaw)) {
    return { ok: false, reason: 'missing_or_malformed_hmac_headers' };
  }
  const tsNum = Number(tsRaw);
  if (Math.abs(nowSec - tsNum) > 300) {
    return { ok: false, reason: 'timestamp_outside_replay_window' };
  }
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) sigBytes[i] = parseInt(sigRaw.slice(i * 2, i * 2 + 2), 16);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(`${tsRaw}.${rawBody}`));
  return valid ? { ok: true, reason: 'valid_hmac_sha256' } : { ok: false, reason: 'signature_mismatch' };
}

/**
 * Distributed Rate Limiter backed by Cloudflare KV (PREVIEW_KV) with in-memory fallback for local tests.
 * Uses 1-minute sliding bucket keys: rl:{tenantId}:{subject}:{minuteBucket}.
 */
export function createRuntimeInfra() {
  const memRateBuckets = new Map();
  const memHeartbeats = new Map();
  const memRevoked = new Set();
  const memArtifacts = new Map();

  return {
    async checkRateLimit(env, tenantId, subject, limitRpm = 60, nowMs = Date.now()) {
      const limit = Math.max(5, Math.min(600, Number(limitRpm) || 60));
      const minuteBucket = Math.floor(nowMs / 60000);
      const resetSec = Math.max(1, 60 - Math.floor((nowMs % 60000) / 1000));
      const key = `rl:${tenantId}:${subject}:${minuteBucket}`;

      let count = 0;
      if (env?.PREVIEW_KV && typeof env.PREVIEW_KV.get === 'function') {
        const raw = await env.PREVIEW_KV.get(key).catch(() => null);
        count = Number(raw || 0) + 1;
        await env.PREVIEW_KV.put(key, String(count), { expirationTtl: 120 }).catch(() => null);
      } else {
        count = (memRateBuckets.get(key) || 0) + 1;
        memRateBuckets.set(key, count);
        if (memRateBuckets.size > 500) memRateBuckets.clear();
      }

      const remaining = Math.max(0, limit - count);
      return {
        allowed: count <= limit,
        limit,
        count,
        remaining,
        retryAfterSec: resetSec,
        headers: {
          'x-ratelimit-limit': String(limit),
          'x-ratelimit-remaining': String(remaining),
          'x-ratelimit-reset': String(resetSec),
          ...(count > limit ? { 'retry-after': String(resetSec) } : {}),
        },
      };
    },

    async recordHeartbeats(env, agentIds, nowIso = new Date().toISOString()) {
      for (const id of agentIds) {
        memHeartbeats.set(id, nowIso);
        if (env?.PREVIEW_KV && typeof env.PREVIEW_KV.put === 'function') {
          await env.PREVIEW_KV.put(`hb:${id}`, nowIso, { expirationTtl: 600 }).catch(() => null);
        }
      }
    },

    async getHeartbeats(env, agentIds) {
      const out = {};
      if (env?.PREVIEW_KV && typeof env.PREVIEW_KV.get === 'function') {
        await Promise.all(
          agentIds.map(async (id) => {
            const val = await env.PREVIEW_KV.get(`hb:${id}`).catch(() => null);
            out[id] = val || memHeartbeats.get(id) || null;
          }),
        );
      } else {
        for (const id of agentIds) out[id] = memHeartbeats.get(id) || null;
      }
      return out;
    },

    async markSessionRevoked(env, tenantId, target) {
      const k = `rev:${tenantId}:${String(target || '').toLowerCase()}`;
      memRevoked.add(k);
      if (env?.PREVIEW_KV && typeof env.PREVIEW_KV.put === 'function') {
        await env.PREVIEW_KV.put(k, new Date().toISOString(), { expirationTtl: 86400 }).catch(() => null);
      }
    },

    async clearSessionRevoked(env, tenantId, target) {
      const k = `rev:${tenantId}:${String(target || '').toLowerCase()}`;
      memRevoked.delete(k);
      if (env?.PREVIEW_KV && typeof env.PREVIEW_KV.delete === 'function') {
        await env.PREVIEW_KV.delete(k).catch(() => null);
      }
    },

    async isSessionRevoked(env, tenantId, actor) {
      const candidates = [actor?.login, actor?.subject].filter(Boolean).map((x) => `rev:${tenantId}:${String(x).toLowerCase()}`);
      for (const k of candidates) {
        if (memRevoked.has(k)) return true;
        if (env?.PREVIEW_KV && typeof env.PREVIEW_KV.get === 'function') {
          const hit = await env.PREVIEW_KV.get(k).catch(() => null);
          if (hit) return true;
        }
      }
      return false;
    },

    async putMissionArtifact(env, tenantId, missionId, { markdown, json }) {
      const baseKey = `missions/${tenantId}/${missionId}`;
      const mdKey = `${baseKey}/report.md`;
      const jsonKey = `${baseKey}/report.json`;
      const jsonText = JSON.stringify(json, null, 2);

      memArtifacts.set(mdKey, markdown);
      memArtifacts.set(jsonKey, jsonText);

      let storage = 'memory';
      if (env?.PREVIEW_R2 && typeof env.PREVIEW_R2.put === 'function') {
        try {
          await Promise.all([
            env.PREVIEW_R2.put(mdKey, markdown, { httpMetadata: { contentType: 'text/markdown; charset=utf-8' } }),
            env.PREVIEW_R2.put(jsonKey, jsonText, { httpMetadata: { contentType: 'application/json; charset=utf-8' } }),
          ]);
          storage = 'r2-preview';
        } catch {
          storage = 'memory-fallback';
        }
      }
      return { artifactKey: mdKey, jsonKey, storage };
    },

    async getMissionArtifact(env, tenantId, missionId, format = 'md') {
      const ext = format === 'json' ? 'json' : 'md';
      const key = `missions/${tenantId}/${missionId}/report.${ext}`;
      if (env?.PREVIEW_R2 && typeof env.PREVIEW_R2.get === 'function') {
        const obj = await env.PREVIEW_R2.get(key).catch(() => null);
        if (obj) {
          return { key, storage: 'r2-preview', contentType: ext === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8', body: await obj.text() };
        }
      }
      if (memArtifacts.has(key)) {
        return { key, storage: 'memory', contentType: ext === 'json' ? 'application/json; charset=utf-8' : 'text/markdown; charset=utf-8', body: memArtifacts.get(key) };
      }
      return null;
    },
  };
}

export function logStructured(level, payload) {
  const entry = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    service: 'vants-command-preview',
    ...payload,
  });
  if (level === 'error') console.error(entry);
  else if (level === 'warn') console.warn(entry);
  else console.log(entry);
}
