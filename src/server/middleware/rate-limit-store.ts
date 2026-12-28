import type { Store, Options, ClientRateLimitInfo } from 'express-rate-limit';
import { getRedisClient, initRedis } from '../services/redis.service.js';

interface LocalEntry {
  totalHits: number;
  resetTime: Date;
}

/**
 * Atomically increment a rate-limit counter and ensure it has a TTL.
 * Returns { totalHits, ttlMs }.
 */
const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {hits, ttl}
`;

const DECREMENT_SCRIPT = `
local hits = tonumber(redis.call('GET', KEYS[1]) or '0')
if hits > 0 then
  return redis.call('DECR', KEYS[1])
end
return 0
`;

let lastRedisInitAttempt = 0;

function ensureRedisInit(): void {
  if (getRedisClient()) return;
  const now = Date.now();
  if (now - lastRedisInitAttempt < 30_000) return;
  lastRedisInitAttempt = now;
  // Non-blocking: if Redis is disabled/unavailable the store falls back to
  // local memory and retries at most once every 30s.
  initRedis().catch(() => {});
}

/**
 * Rate-limit store that uses Redis when available (so limits are shared across
 * containers/restarts) and transparently falls back to an in-memory windowed
 * counter when Redis is disabled or unreachable.
 */
export class HybridRateLimitStore implements Store {
  localKeys = false;
  prefix: string;
  private windowMs = 60_000;
  private local = new Map<string, LocalEntry>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(prefix: string) {
    this.prefix = prefix.startsWith('rl:') ? prefix : `rl:${prefix}`;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
    // Periodically prune expired local entries to bound memory.
    if (!this.cleanupTimer) {
      this.cleanupTimer = setInterval(() => this.pruneLocal(), Math.max(this.windowMs, 60_000));
      this.cleanupTimer.unref?.();
    }
  }

  private pruneLocal(): void {
    const now = Date.now();
    for (const [key, entry] of this.local) {
      if (entry.resetTime.getTime() <= now) this.local.delete(key);
    }
    // Hard cap as a safety net against pathological key churn.
    if (this.local.size > 50_000) {
      const excess = this.local.size - 50_000;
      let removed = 0;
      for (const key of this.local.keys()) {
        this.local.delete(key);
        if (++removed >= excess) break;
      }
    }
  }

  private getRedisReadyClient() {
    ensureRedisInit();
    const client = getRedisClient();
    if (client && (client as any).status === 'ready') return client;
    return null;
  }

  private incrementLocal(key: string): ClientRateLimitInfo {
    const now = Date.now();
    let entry = this.local.get(key);
    if (!entry || entry.resetTime.getTime() <= now) {
      entry = { totalHits: 0, resetTime: new Date(now + this.windowMs) };
      this.local.set(key, entry);
    }
    entry.totalHits += 1;
    return { totalHits: entry.totalHits, resetTime: entry.resetTime };
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const client = this.getRedisReadyClient();
    if (client) {
      try {
        const result = (await (client as any).eval(
          INCREMENT_SCRIPT,
          1,
          `${this.prefix}:${key}`,
          this.windowMs
        )) as [number | string, number | string];
        const totalHits = Number(result?.[0] ?? 0);
        const ttlMs = Number(result?.[1] ?? this.windowMs);
        return {
          totalHits,
          resetTime: new Date(Date.now() + Math.max(ttlMs, 0)),
        };
      } catch {
        // Fall through to local counter
      }
    }
    return this.incrementLocal(key);
  }

  async decrement(key: string): Promise<void> {
    const client = this.getRedisReadyClient();
    if (client) {
      try {
        await (client as any).eval(DECREMENT_SCRIPT, 1, `${this.prefix}:${key}`);
        return;
      } catch {
        // Fall through to local counter
      }
    }
    const entry = this.local.get(key);
    if (entry && entry.totalHits > 0) entry.totalHits -= 1;
  }

  async resetKey(key: string): Promise<void> {
    this.local.delete(key);
    const client = this.getRedisReadyClient();
    if (client) {
      try {
        await client.del(`${this.prefix}:${key}`);
      } catch {
        // Ignore Redis failures — local counter already cleared
      }
    }
  }

  async resetAll(): Promise<void> {
    this.local.clear();
    const client = this.getRedisReadyClient();
    if (client) {
      try {
        const keys: string[] = [];
        let cursor = '0';
        do {
          const [next, batch] = await client.scan(cursor, 'MATCH', `${this.prefix}:*`, 'COUNT', 200);
          cursor = next;
          keys.push(...batch);
        } while (cursor !== '0');
        if (keys.length > 0) await client.del(...keys);
      } catch {
        // Ignore Redis failures
      }
    }
  }

  shutdown(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }
}

export function createHybridStore(prefix: string): HybridRateLimitStore {
  return new HybridRateLimitStore(prefix);
}
