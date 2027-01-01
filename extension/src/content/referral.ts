import type { Post } from "../../../shared/src/types/post.js";
import type { Score } from "../../../shared/src/types/score.js";
import { needsJudge } from "../../../shared/src/types/score.js";

/**
 * Decides which posts leave the browser, and paces the requests.
 *
 * Three things this exists to prevent:
 *
 *  1. Sending posts the local pass already resolved. Which band qualifies
 *     depends on the destination — see `accept`.
 *  2. Firing dozens of requests during a scroll. A virtualized feed surfaces
 *     posts in bursts, and each request costs provider capacity or reviewer attention.
 *  3. Sending the same post twice. Ids are remembered for the page's lifetime.
 *
 * Both outbound paths — grading and contribution — need exactly this pacing and
 * differ only in which scores qualify, so the band test is a parameter rather
 * than a second copy of the queue.
 */

export interface ReferralOptions {
  /** Max concurrent in-flight requests. */
  concurrency?: number;
  /** Requests per minute, across the whole page. */
  ratePerMinute?: number;
  /**
   * Which scores qualify. Defaults to the uncertain band, which is what the
   * judge is for: a confident local score is not improved by asking again.
   * Contribution passes the opposite test — only confident calls are worth a
   * reviewer's time.
   */
  accept?: (score: Score) => boolean;
}

export class ReferralQueue {
  private readonly seen = new Set<string>();
  private readonly pending: { post: Post; score: Score }[] = [];
  private inFlight = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private windowStart = Date.now();
  private windowCount = 0;
  private stopped = false;

  private readonly concurrency: number;
  private readonly ratePerMinute: number;
  private readonly accept: (score: Score) => boolean;

  constructor(
    private readonly grade: (post: Post, score: Score) => Promise<void>,
    options: ReferralOptions = {},
  ) {
    this.accept = options.accept ?? needsJudge;
    this.concurrency = options.concurrency ?? 2;
    // A deliberately low ceiling. Nobody reads 30 ambiguous replies a minute,
    // and an unbounded queue on an infinite feed is an unbounded bill.
    this.ratePerMinute = options.ratePerMinute ?? 30;
  }

  /** Returns true when the post was accepted for referral. */
  offer(post: Post, score: Score): boolean {
    if (this.stopped || this.pending.length >= this.ratePerMinute) return false;
    if (post.text.length > 2000 || (post.parent?.text.length ?? 0) > 2000) return false;
    if (!this.accept(score)) return false;
    if (this.seen.has(post.id)) return false;
    // Without a parent the judge cannot answer its central question — whether
    // the reply engages with what it replies to — so referral would be waste.
    if (!post.parent || post.restricted || post.parent.restricted) return false;

    this.seen.add(post.id);
    this.pending.push({ post, score });
    void this.drain();
    return true;
  }

  /**
   * Stops all further referrals for this page.
   *
   * Stop on persistent connection errors until the user fixes the model.
   */
  stop(): void {
    this.stopped = true;
    this.pending.length = 0;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Forget pending work on navigation or consent changes. Keep rate limits. */
  reset(): void {
    this.stop();
    this.stopped = false;
    this.seen.clear();
  }

  get queued(): number {
    return this.pending.length;
  }

  private async drain(): Promise<void> {
    while (!this.stopped && this.pending.length > 0 && this.inFlight < this.concurrency) {
      if (!this.takeRateToken()) {
        if (this.timer === undefined) {
          this.timer = setTimeout(() => {
            this.timer = undefined;
            void this.drain();
          }, Math.max(1, this.windowStart + 60_000 - Date.now()));
          // Browser timers are numbers. A Node test timer need not keep Node alive.
          this.timer.unref?.();
        }
        return;
      }

      const next = this.pending.shift();
      if (!next) return;

      this.inFlight++;
      void this.grade(next.post, next.score)
        .catch(() => {
          /* a failed referral leaves the local score standing */
        })
        .finally(() => {
          this.inFlight--;
          void this.drain();
        });
    }
  }

  private takeRateToken(): boolean {
    const now = Date.now();
    if (now - this.windowStart >= 60_000) {
      this.windowStart = now;
      this.windowCount = 0;
    }
    if (this.windowCount >= this.ratePerMinute) return false;
    this.windowCount++;
    return true;
  }
}
