import "server-only";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const memoryStore = new Map<string, BucketEntry>();
const MAX_MEMORY_ENTRIES = 5000;

function pruneMemoryStore(now: number) {
  if (memoryStore.size < MAX_MEMORY_ENTRIES) return;
  for (const [key, entry] of memoryStore.entries()) {
    if (entry.resetAt <= now) {
      memoryStore.delete(key);
    }
  }
}

/**
 * Rate limiting por janela fixa.
 * Usa Upstash Redis REST quando UPSTASH_REDIS_REST_URL/TOKEN estiverem configurados;
 * caso contrário utiliza armazenamento em memória seguro para instância única/dev.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const now = Date.now();
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    try {
      const redisKey = `rl:${key}`;
      const res = await fetch(`${upstashUrl}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstashToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["PEXPIRE", redisKey, String(windowMs), "NX"],
          ["PTTL", redisKey],
        ]),
        cache: "no-store",
      });

      if (res.ok) {
        const data = (await res.json()) as Array<{ result: number }>;
        const count = Number(data[0]?.result ?? 1);
        const ttl = Number(data[2]?.result ?? windowMs);
        return {
          allowed: count <= limit,
          remaining: Math.max(limit - count, 0),
          resetAt: now + Math.max(ttl, 0),
        };
      }
    } catch {
      // Fallback seguro para memória se Redis estiver temporariamente indisponível
    }
  }

  pruneMemoryStore(now);
  const existing = memoryStore.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    memoryStore.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(limit - 1, 0), resetAt };
  }

  existing.count += 1;
  memoryStore.set(key, existing);
  return {
    allowed: existing.count <= limit,
    remaining: Math.max(limit - existing.count, 0),
    resetAt: existing.resetAt,
  };
}

export function resetMemoryRateLimitStore() {
  memoryStore.clear();
}
