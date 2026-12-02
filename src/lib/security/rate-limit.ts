interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 10_000;

const globalForRate = globalThis as unknown as {
  opdRateBuckets: Map<string, RateBucket> | undefined;
};

const buckets = globalForRate.opdRateBuckets ?? new Map<string, RateBucket>();
if (process.env.NODE_ENV !== "production") {
  globalForRate.opdRateBuckets = buckets;
}

function pruneBuckets(now: number): void {
  if (buckets.size < 2_000) return;
  for (const [k, v] of buckets.entries()) {
    if (v.resetAt <= now) {
      buckets.delete(k);
    }
  }
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }
}

export function isRateLimitBlocked(
  key: string,
  maxRequests: number,
): { blocked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) return { blocked: false, retryAfterSec: 0 };
  if (existing.count >= maxRequests) {
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  return { blocked: false, retryAfterSec: 0 };
}

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  pruneBuckets(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function getClientIp(request: Request): string {
  // Only honor forwarded headers when running behind an explicitly trusted reverse proxy.
  if (process.env.TRUST_PROXY === "true") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 64);

    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const trustedHop = parts[parts.length - 1];
      if (trustedHop) return trustedHop.slice(0, 64);
    }
  }
  return "local";
}
