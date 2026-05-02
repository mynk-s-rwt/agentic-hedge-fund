export interface TokenBucketLimits {
  sustainedPerMinute: number;
  burst: number;
  concurrency: number;
}

export type TokenBucketRejectionReason = 'rate_limited' | 'concurrency_limited';

export interface TokenBucketSnapshot {
  availableTokens: number;
  inFlight: number;
  retryAfterMs: number;
}

export type TokenBucketAcquireResult =
  | ({
      ok: true;
      release: () => void;
    } & TokenBucketSnapshot)
  | ({
      ok: false;
      reason: TokenBucketRejectionReason;
    } & TokenBucketSnapshot);

export const OG_COMPUTE_LIMITS: TokenBucketLimits = {
  sustainedPerMinute: 30,
  burst: 5,
  concurrency: 5,
};

export class TokenBucketLimiter {
  readonly #limits: TokenBucketLimits;
  #availableTokens: number;
  #lastRefillTs: number;
  #inFlight = 0;

  constructor(limits: TokenBucketLimits, nowTs = Date.now()) {
    if (limits.sustainedPerMinute <= 0) {
      throw new Error('sustainedPerMinute must be > 0');
    }
    if (limits.burst <= 0) {
      throw new Error('burst must be > 0');
    }
    if (limits.concurrency <= 0) {
      throw new Error('concurrency must be > 0');
    }

    this.#limits = limits;
    this.#availableTokens = limits.burst;
    this.#lastRefillTs = nowTs;
  }

  snapshot(nowTs = Date.now()): TokenBucketSnapshot {
    this.#refill(nowTs);
    return {
      availableTokens: this.#availableTokens,
      inFlight: this.#inFlight,
      retryAfterMs: this.#retryAfterMs(),
    };
  }

  tryAcquire(nowTs = Date.now()): TokenBucketAcquireResult {
    this.#refill(nowTs);

    if (this.#inFlight >= this.#limits.concurrency) {
      return {
        ok: false,
        reason: 'concurrency_limited',
        availableTokens: this.#availableTokens,
        inFlight: this.#inFlight,
        retryAfterMs: this.#retryAfterMs(),
      };
    }

    if (this.#availableTokens < 1) {
      return {
        ok: false,
        reason: 'rate_limited',
        availableTokens: this.#availableTokens,
        inFlight: this.#inFlight,
        retryAfterMs: this.#retryAfterMs(),
      };
    }

    this.#availableTokens -= 1;
    this.#inFlight += 1;

    let released = false;
    return {
      ok: true,
      availableTokens: this.#availableTokens,
      inFlight: this.#inFlight,
      retryAfterMs: this.#retryAfterMs(),
      release: () => {
        if (released) {
          return;
        }
        released = true;
        this.#inFlight = Math.max(0, this.#inFlight - 1);
      },
    };
  }

  #refill(nowTs: number) {
    if (nowTs <= this.#lastRefillTs) {
      return;
    }

    const elapsedMs = nowTs - this.#lastRefillTs;
    const refillRatePerMs = this.#limits.sustainedPerMinute / 60_000;
    this.#availableTokens = Math.min(
      this.#limits.burst,
      this.#availableTokens + elapsedMs * refillRatePerMs,
    );
    this.#lastRefillTs = nowTs;
  }

  #retryAfterMs() {
    if (this.#availableTokens >= 1) {
      return 0;
    }

    const refillRatePerMs = this.#limits.sustainedPerMinute / 60_000;
    return Math.ceil((1 - this.#availableTokens) / refillRatePerMs);
  }
}
