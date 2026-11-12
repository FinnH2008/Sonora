import { RateLimitError } from '@sonora/core';

/**
 * Bounded per-IP sliding window rate limiter for sensitive endpoints.
 */
export class SlidingWindowRateLimiter {
  private readonly attempts = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly errorMessage: string,
    private readonly maxTrackedIps = 2048,
  ) {}

  private prune(windowStart: number): void {
    for (const [trackedIp, timestamps] of this.attempts.entries()) {
      const active = timestamps.filter((t) => t > windowStart);
      if (active.length === 0) {
        this.attempts.delete(trackedIp);
      } else {
        this.attempts.set(trackedIp, active);
      }
    }
  }

  public assertAllowed(ip: string): void {
    const nowMs = Date.now();
    const windowStart = nowMs - this.windowMs;
    if (this.attempts.size >= this.maxTrackedIps) {
      this.prune(windowStart);
    }

    const recent = (this.attempts.get(ip) ?? []).filter((t) => t > windowStart);
    if (recent.length >= this.maxAttempts) {
      this.attempts.set(ip, recent);
      throw new RateLimitError(this.errorMessage);
    }
    this.attempts.set(ip, recent);
  }

  public record(ip: string): void {
    const nowMs = Date.now();
    const windowStart = nowMs - this.windowMs;
    if (this.attempts.size >= this.maxTrackedIps) {
      this.prune(windowStart);
    }

    const recent = (this.attempts.get(ip) ?? []).filter((t) => t > windowStart);
    recent.push(nowMs);
    this.attempts.set(ip, recent);
  }

  public check(ip: string): void {
    this.assertAllowed(ip);
    this.record(ip);
  }
}
