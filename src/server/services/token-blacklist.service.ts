/**
 * Token Blacklist Service — JWT revocation for logout, password change, and security events.
 * Uses JWT ID (jti) for single-token revocation and a per-user revocation timestamp
 * for invalidating all previously issued access tokens.
 */
import { createRedisConnection } from '../utils/redis-connection.js';

const redis = createRedisConnection();

const TOKEN_BLACKLIST_PREFIX = 'token:blacklist:';
const REFRESH_TOKEN_PREFIX = 'refresh:valid:';
const USER_REVOKED_PREFIX = 'user:tokens-revoked-at:';

// Local caches keep synchronous verifyToken() correct within this process.
const blacklistedJtis = new Map<string, number>();
const userRevokedAt = new Map<string, number>();

function redisReady(): boolean {
  return redis !== null && redis.status === 'ready';
}

export function blacklistToken(jti: string, expiresInMs: number): void {
  const expiresAt = Date.now() + expiresInMs;
  blacklistedJtis.set(jti, expiresAt);
  if (blacklistedJtis.size > 10000) {
    const now = Date.now();
    for (const [key, exp] of blacklistedJtis) if (exp <= now) blacklistedJtis.delete(key);
  }
  if (!redisReady()) return;
  try {
    const ttlSeconds = Math.ceil(expiresInMs / 1000);
    (redis! as any).setex(`${TOKEN_BLACKLIST_PREFIX}${jti}`, ttlSeconds, '1').catch(() => {});
  } catch {}
}

export function isTokenBlacklisted(jti: string): boolean {
  const expiresAt = blacklistedJtis.get(jti);
  if (expiresAt !== undefined) {
    if (expiresAt > Date.now()) return true;
    blacklistedJtis.delete(jti);
  }
  return false;
}

export function isUserTokenRevoked(userId: string, issuedAtSeconds: number): boolean {
  const revokedAt = userRevokedAt.get(userId);
  return revokedAt !== undefined && issuedAtSeconds * 1000 < revokedAt;
}

function recordUserRevocation(userId: string): void {
  userRevokedAt.set(userId, Date.now());
}

export async function blacklistRefreshToken(userId: string, expiresInMs: number): Promise<void> {
  if (!redisReady()) return;
  try {
    const ttlSeconds = Math.ceil(expiresInMs / 1000);
    await (redis! as any).setex(`${REFRESH_TOKEN_PREFIX}${userId}`, ttlSeconds, 'revoked').catch(() => {});
  } catch {}
}

export async function isRefreshTokenRevoked(userId: string): Promise<boolean> {
  if (!redisReady()) return false;
  try {
    const val = await (redis! as any).get(`${REFRESH_TOKEN_PREFIX}${userId}`);
    return val === 'revoked';
  } catch {
    return false;
  }
}

export function revokeAllUserTokens(userId: string): void {
  recordUserRevocation(userId);
  if (!redisReady()) return;
  try {
    const ttlSeconds = 30 * 24 * 60 * 60;
    (redis! as any).setex(`${USER_REVOKED_PREFIX}${userId}`, ttlSeconds, String(Date.now())).catch(() => {});
    blacklistRefreshToken(userId, ttlSeconds * 1000).catch(() => {});
  } catch {}
}
