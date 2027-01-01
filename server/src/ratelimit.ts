/**
 * Fixed-window rate limiter for the public write paths.
 *
 * Both endpoints that anyone can POST to without a token need one: account
 * creation, or storage fills with accounts nobody will ever pay for, and report
 * intake, which the plan already identifies as a griefing vector.
 *
 * Fixed window rather than a token bucket because the thing being defended is
 * storage growth over minutes, not fairness at the millisecond scale — and a
 * burst at a window boundary is not a threat model here.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; windowStart: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** True when the caller is within its allowance. Records the hit either way. */
  allow(key: string, now: number = Date.now()): boolean {
    const existing = this.hits.get(key);

    if (!existing || now - existing.windowStart >= this.windowMs) {
      this.hits.set(key, { count: 1, windowStart: now });
      this.sweep(now);
      return true;
    }

    existing.count += 1;
    return existing.count <= this.limit;
  }

  /**
   * Drops expired windows so the map cannot grow unbounded across the IP space.
   * Runs only when a new window opens, which is the only moment anything can
   * have become stale.
   */
  private sweep(now: number): void {
    if (this.hits.size < 10_000) return;
    for (const [key, entry] of this.hits) {
      if (now - entry.windowStart >= this.windowMs) this.hits.delete(key);
    }
  }
}
