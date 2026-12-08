/**
 * Identidad server-side para VANTS AI Gateway (PR-1).
 * Jamás confía en userRole, tenantId, organizationId ni permissions enviados por el cliente.
 */
import crypto from 'node:crypto';
import { permissionsForRole } from '../../../core/permissions';

export type GatewayPlatformRole =
  | 'player'
  | 'team_manager'
  | 'tournament_admin'
  | 'moderator'
  | 'community_manager'
  | 'org_owner'
  | 'platform_owner'
  | 'service_agent';

export interface VerifiedActor {
  subject: string;
  tenantId: string;
  role: GatewayPlatformRole;
  coreRole: string;
  permissions: string[];
  email?: string;
  authSource: 'vants_jwks' | 'preview_fixture';
}

export interface IdentityProvider {
  verifyBearerToken(token: string): Promise<VerifiedActor | null>;
}

const VALID_ROLES = new Set<GatewayPlatformRole>([
  'player',
  'team_manager',
  'tournament_admin',
  'moderator',
  'community_manager',
  'org_owner',
  'platform_owner',
  'service_agent',
]);

function mapRoleToCoreRole(role: GatewayPlatformRole): string {
  switch (role) {
    case 'platform_owner':
    case 'org_owner':
      return 'Admin';
    case 'tournament_admin':
    case 'team_manager':
      return 'Team_Manager';
    case 'moderator':
    case 'community_manager':
      return 'Coach';
    case 'service_agent':
      return 'Admin';
    case 'player':
    default:
      return 'Analyst';
  }
}

export function normalizePlatformRole(raw: unknown): GatewayPlatformRole {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_ROLES.has(v as GatewayPlatformRole)) return v as GatewayPlatformRole;
  if (v === 'owner' || v === 'admin') return 'org_owner';
  if (v === 'coach') return 'team_manager';
  return 'player';
}

/* ── Preview Fixture Identity Provider (solo non-prod) ─────────────────────── */

export class FixtureIdentityProvider implements IdentityProvider {
  private readonly fixtures: Record<string, Omit<VerifiedActor, 'permissions' | 'authSource'>>;

  constructor(customFixtures?: Record<string, Omit<VerifiedActor, 'permissions' | 'authSource'>>) {
    this.fixtures = customFixtures ?? {
      'preview-owner-token': {
        subject: 'usr_preview_owner',
        tenantId: 'tenant_preview_alpha',
        role: 'platform_owner',
        coreRole: 'Admin',
        email: 'owner@preview.vants.local',
      },
      'preview-player-token': {
        subject: 'usr_preview_player',
        tenantId: 'tenant_preview_alpha',
        role: 'player',
        coreRole: 'Analyst',
        email: 'player@preview.vants.local',
      },
      'preview-other-tenant-token': {
        subject: 'usr_preview_beta',
        tenantId: 'tenant_preview_beta',
        role: 'org_owner',
        coreRole: 'Admin',
        email: 'beta@preview.vants.local',
      },
    };
  }

  async verifyBearerToken(token: string): Promise<VerifiedActor | null> {
    const hit = this.fixtures[token.trim()];
    if (!hit) return null;
    return {
      ...hit,
      permissions: permissionsForRole(hit.coreRole),
      authSource: 'preview_fixture',
    };
  }
}

/* ── VANTS Identity RS256 JWKS Provider ────────────────────────────────────── */

export interface JwkKey {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

export interface VantsJwksOptions {
  issuer: string;
  audience: string;
  jwksUrl: string;
  jwksTtlMs?: number;
  fetchImpl?: typeof fetch;
  nowSec?: () => number;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export class VantsJwksIdentityProvider implements IdentityProvider {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly jwksUrl: string;
  private readonly jwksTtlMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly nowSec: () => number;
  private cachedKeys: JwkKey[] = [];
  private cachedAt = 0;

  constructor(opts: VantsJwksOptions) {
    this.issuer = opts.issuer;
    this.audience = opts.audience;
    this.jwksUrl = opts.jwksUrl;
    this.jwksTtlMs = Math.max(5_000, opts.jwksTtlMs ?? 10 * 60 * 1000);
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.nowSec = opts.nowSec ?? (() => Math.floor(Date.now() / 1000));
  }

  private async loadJwks(force = false): Promise<JwkKey[]> {
    const now = Date.now();
    if (!force && this.cachedKeys.length > 0 && now - this.cachedAt < this.jwksTtlMs) {
      return this.cachedKeys;
    }
    const res = await this.fetchImpl(this.jwksUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`jwks_http_${res.status}`);
    const body = (await res.json()) as { keys?: JwkKey[] };
    this.cachedKeys = Array.isArray(body?.keys) ? body.keys : [];
    this.cachedAt = now;
    return this.cachedKeys;
  }

  async verifyBearerToken(token: string): Promise<VerifiedActor | null> {
    const parts = token.trim().split('.');
    if (parts.length !== 3) return null;
    const [rawHeader, rawPayload, rawSig] = parts;
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(rawHeader);
    const payload = decodeBase64UrlJson<Record<string, unknown>>(rawPayload);
    if (!header || !payload || header.alg !== 'RS256') return null;

    const now = this.nowSec();
    const exp = Number(payload.exp);
    const iat = Number(payload.iat);
    if (!Number.isFinite(exp) || exp <= now - 30) return null;
    if (Number.isFinite(iat) && iat > now + 60) return null;
    if (payload.iss !== this.issuer) return null;

    const aud = payload.aud;
    const audOk = Array.isArray(aud) ? aud.includes(this.audience) : aud === this.audience;
    if (!audOk) return null;

    const sub = typeof payload.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : null;
    if (!sub) return null;

    let keys = await this.loadJwks(false);
    let key = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
    if (!key && header.kid) {
      keys = await this.loadJwks(true);
      key = keys.find((k) => k.kid === header.kid);
    }
    if (!key) return null;

    try {
      const publicKey = crypto.createPublicKey({ key: key as crypto.JsonWebKey, format: 'jwk' });
      const verified = crypto.verify(
        'RSA-SHA256',
        Buffer.from(`${rawHeader}.${rawPayload}`),
        publicKey,
        Buffer.from(rawSig, 'base64url')
      );
      if (!verified) return null;
    } catch {
      return null;
    }

    const role = normalizePlatformRole(payload.role ?? payload['https://vants.cc/role']);
    const coreRole = mapRoleToCoreRole(role);
    const tenantId =
      typeof payload.tenant_id === 'string' && payload.tenant_id.trim()
        ? payload.tenant_id.trim()
        : typeof payload.org_id === 'string' && payload.org_id.trim()
          ? payload.org_id.trim()
          : `user_${sub.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}`;

    return {
      subject: sub,
      tenantId,
      role,
      coreRole,
      permissions: permissionsForRole(coreRole),
      email: typeof payload.email === 'string' ? payload.email : undefined,
      authSource: 'vants_jwks',
    };
  }
}

/* ── VANTS-BUS HMAC-SHA256 Verification (timing-safe + anti-replay) ─────────── */

export interface HmacCheckResult {
  ok: boolean;
  reason?: string;
}

export function signVantsBusPayload(secret: string, timestampSec: string, rawBody: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestampSec}.${rawBody}`).digest('hex');
}

export function verifyVantsBusHmac(
  headers: { project?: string; timestamp?: string; signature?: string },
  rawBody: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
  maxSkewSec = 300
): HmacCheckResult {
  if (!secret) return { ok: false, reason: 'hmac_secret_not_configured' };
  const project = (headers.project || '').trim();
  const ts = (headers.timestamp || '').trim();
  const sig = (headers.signature || '').trim().replace(/^sha256=/i, '');
  if (!project || !ts || !sig) return { ok: false, reason: 'missing_hmac_headers' };

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > maxSkewSec) {
    return { ok: false, reason: 'hmac_timestamp_expired' };
  }

  const expected = signVantsBusPayload(secret, ts, rawBody);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'hmac_signature_invalid' };
  }
  return { ok: true };
}
