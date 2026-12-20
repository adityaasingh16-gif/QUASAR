export interface RateBucket {
  count: number;
  resetAt: number;
}

export interface BoundedRateLimiterOptions {
  maxAttempts: number;
  windowMs: number;
  maxEntries?: number;
  now?: () => number;
}

/**
 * Memory-bounded fixed-window rate limiter.
 * Prunes expired buckets before admitting new keys and fails closed (returns false)
 * if `maxEntries` is reached with only active buckets, preventing premature eviction
 * of active rate-limit records.
 */
export function createBoundedRateLimiter(options: BoundedRateLimiterOptions) {
  const maxEntries = options.maxEntries ?? 5000;
  const nowFn = options.now ?? (() => Date.now());
  const buckets = new Map<string, RateBucket>();

  function pruneExpired(nowMs: number): number {
    let removed = 0;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= nowMs) {
        buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  function consume(key: string, nowMs = nowFn()): boolean {
    const existing = buckets.get(key);
    if (existing) {
      if (existing.resetAt <= nowMs) {
        buckets.set(key, { count: 1, resetAt: nowMs + options.windowMs });
        return true;
      }
      if (existing.count >= options.maxAttempts) {
        return false;
      }
      existing.count += 1;
      return true;
    }

    if (buckets.size >= maxEntries) {
      pruneExpired(nowMs);
    }
    if (buckets.size >= maxEntries) {
      // Fail closed rather than evicting active rate-limit buckets.
      return false;
    }

    buckets.set(key, { count: 1, resetAt: nowMs + options.windowMs });
    return true;
  }

  return {
    consume,
    pruneExpired,
    size: () => buckets.size,
  };
}
