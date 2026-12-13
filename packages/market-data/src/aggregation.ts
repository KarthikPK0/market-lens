import type {
  Candle,
  Timeframe,
  ValidationIssue,
} from "@market-lens/shared";
import {
  alignToBucket,
  timeframeToMilliseconds,
} from "@market-lens/shared";

/**
 * A price event, not a trade. The tested Twelve Data price feed supplies
 * symbol, provider timestamp and last price only, so it cannot populate volume.
 *
 * `timestamp` is UTC Unix milliseconds. Provider adapters convert seconds to
 * milliseconds at the boundary.
 */
export interface PriceTick {
  readonly symbol: string;
  readonly price: number;
  /** UTC Unix milliseconds of the provider event. */
  readonly timestamp: number;
  /** UTC Unix milliseconds when the host received the event. */
  readonly receivedAt: number;
}

export interface PriceAggregatorOptions {
  readonly symbol: string;
  readonly timeframe: Timeframe;
}

export interface CandleMutation {
  readonly candle: Candle;
  /** Monotonic per bucket. Incremented even when the price value repeats. */
  readonly revision: number;
}

export type AggregationStatus = "opened" | "updated" | "rolled" | "late" | "invalid";

export interface AggregationResult {
  readonly status: AggregationStatus;
  /** Current open candle after the operation, when one exists. */
  readonly candle: Candle | null;
  readonly revision: number;
  /** Previous candle closed by this tick, if the bucket rolled over. */
  readonly finalized: Candle | null;
  /**
   * Revision of the finalized candle when `finalized` is non-null. This is the
   * revision the host must publish with the final candle.
   */
  readonly finalizedRevision: number | null;
  /** Missing bucket count detected by this tick. No candles are fabricated. */
  readonly missingBuckets: number;
  readonly issues: readonly ValidationIssue[];
}

export interface FinalizedCandle {
  readonly candle: Candle;
  readonly revision: number;
}

function invalidResult(
  candle: Candle | null,
  revision: number,
  issues: readonly ValidationIssue[],
): AggregationResult {
  return {
    status: "invalid",
    candle,
    revision,
    finalized: null,
    finalizedRevision: null,
    missingBuckets: 0,
    issues,
  };
}

/**
 * Aggregates priced ticks into fixed UTC buckets.
 *
 * Policies:
 * - Repeated prices are genuine updates and increment the revision.
 * - Equal provider timestamps are processed in arrival order and are not
 *   duplicates.
 * - A tick with an older provider timestamp inside the current bucket is
 *   rejected, so it cannot move the close backwards.
 * - Ticks for an earlier bucket are rejected as late; a finalised bucket is
 *   never reopened.
 * - Missing buckets produce a measured gap count, never synthetic candles.
 * - Volume is always `null`: price ticks cannot prove traded volume.
 * - A candle becomes final only when the next bucket opens or `finalize(now)`
 *   is called after the bucket's close boundary has passed.
 */
export class PriceCandleAggregator {
  readonly symbol: string;
  readonly timeframe: Timeframe;

  private currentCandle: Candle | null = null;
  private currentRevision = 0;
  /** Latest provider timestamp accepted for the current bucket. */
  private latestTickTimestamp: number | null = null;
  /** Last explicitly finalised bucket; used to reject late reopening. */
  private lastFinalizedBucketStart: number | null = null;
  private acceptedTicks = 0;
  private lateTicks = 0;
  private missingBuckets = 0;
  private prematureFinalizeAttempts = 0;

  constructor(options: PriceAggregatorOptions) {
    this.symbol = options.symbol;
    this.timeframe = options.timeframe;
  }

  applyTick(tick: PriceTick): AggregationResult {
    const issues: ValidationIssue[] = [];

    if (tick.symbol !== this.symbol) {
      issues.push({
        code: "tick-symbol-mismatch",
        message: `tick symbol does not match "${this.symbol}"`,
        severity: "error",
        field: "symbol",
      });
    }
    if (!Number.isFinite(tick.price)) {
      issues.push({
        code: "tick-price-invalid",
        message: "tick price must be a finite number",
        severity: "error",
        field: "price",
      });
    }
    if (!Number.isFinite(tick.timestamp) || !Number.isInteger(tick.timestamp) || tick.timestamp < 0) {
      issues.push({
        code: "tick-timestamp-invalid",
        message: "tick timestamp must be a non-negative integer UTC Unix millisecond value",
        severity: "error",
        field: "timestamp",
      });
    }
    if (!Number.isFinite(tick.receivedAt)) {
      issues.push({
        code: "tick-received-at-invalid",
        message: "receivedAt must be a finite UTC Unix millisecond value",
        severity: "error",
        field: "receivedAt",
      });
    }

    if (issues.length > 0) {
      return invalidResult(this.currentCandle, this.currentRevision, issues);
    }

    const bucketStart = alignToBucket(tick.timestamp, this.timeframe);

    if (this.currentCandle === null) {
      let missingBuckets = 0;

      if (this.lastFinalizedBucketStart !== null) {
        if (bucketStart <= this.lastFinalizedBucketStart) {
          this.lateTicks += 1;
          return this.lateResult();
        }

        const interval = timeframeToMilliseconds(this.timeframe);
        missingBuckets =
          (bucketStart - this.lastFinalizedBucketStart) / interval - 1;
        this.missingBuckets += missingBuckets;
      }

      this.acceptedTicks += 1;
      const candle = this.startCandle(bucketStart, tick.price, tick.timestamp);
      return {
        status: "opened",
        candle,
        revision: this.currentRevision,
        finalized: null,
        finalizedRevision: null,
        missingBuckets,
        issues: [],
      };
    }

    if (bucketStart < this.currentCandle.timestamp) {
      this.lateTicks += 1;
      return this.lateResult();
    }

    if (bucketStart === this.currentCandle.timestamp) {
      // Provider timestamps are not unique. Equal timestamps are processed in
      // arrival order; an older timestamp in the same bucket must not move the
      // close backwards.
      if (
        this.latestTickTimestamp !== null &&
        tick.timestamp < this.latestTickTimestamp
      ) {
        this.lateTicks += 1;
        return this.lateResult();
      }

      this.acceptedTicks += 1;
      this.currentRevision += 1;
      this.latestTickTimestamp = tick.timestamp;
      this.currentCandle = {
        ...this.currentCandle,
        high: Math.max(this.currentCandle.high, tick.price),
        low: Math.min(this.currentCandle.low, tick.price),
        close: tick.price,
      };
      return {
        status: "updated",
        candle: this.currentCandle,
        revision: this.currentRevision,
        finalized: null,
        finalizedRevision: null,
        missingBuckets: 0,
        issues: [],
      };
    }

    const interval = timeframeToMilliseconds(this.timeframe);
    const previousTimestamp = this.currentCandle.timestamp;
    const missingBuckets =
      bucketStart > previousTimestamp + interval
        ? (bucketStart - previousTimestamp) / interval - 1
        : 0;
    this.missingBuckets += missingBuckets;

    // The final snapshot is a strictly newer revision than the last open
    // update. Otherwise the host would publish it with a revision the store has
    // already seen and the store would reject it as a duplicate, leaving the
    // stored candle non-final. This mirrors `finalize(now)` below.
    this.currentRevision += 1;
    const finalized: Candle = {
      ...this.currentCandle,
      isFinal: true,
    };
    const finalizedRevision = this.currentRevision;
    this.lastFinalizedBucketStart = previousTimestamp;

    this.acceptedTicks += 1;
    const candle = this.startCandle(bucketStart, tick.price, tick.timestamp);

    return {
      status: "rolled",
      candle,
      revision: this.currentRevision,
      finalized,
      finalizedRevision,
      missingBuckets,
      issues: [],
    };
  }

  /**
   * Marks the current bucket final after verifying that its half-open close
   * boundary has actually passed. A premature call is ignored and leaves the
   * bucket open.
   */
  finalize(now: number): FinalizedCandle | null {
    if (!Number.isFinite(now)) {
      throw new RangeError("now must be a finite UTC Unix millisecond value");
    }
    if (this.currentCandle === null) {
      return null;
    }

    const closeTime =
      this.currentCandle.timestamp + timeframeToMilliseconds(this.timeframe);
    if (now < closeTime) {
      this.prematureFinalizeAttempts += 1;
      return null;
    }

    this.currentRevision += 1;
    const candle: Candle = {
      ...this.currentCandle,
      isFinal: true,
    };
    const result: FinalizedCandle = {
      candle,
      revision: this.currentRevision,
    };

    this.lastFinalizedBucketStart = candle.timestamp;
    this.currentCandle = null;
    this.currentRevision = 0;
    this.latestTickTimestamp = null;
    return result;
  }

  getCurrent(): Candle | null {
    return this.currentCandle;
  }

  get currentCandleRevision(): number {
    return this.currentRevision;
  }

  get acceptedTickCount(): number {
    return this.acceptedTicks;
  }

  get lateTickCount(): number {
    return this.lateTicks;
  }

  get missingBucketCount(): number {
    return this.missingBuckets;
  }

  get prematureFinalizeAttemptCount(): number {
    return this.prematureFinalizeAttempts;
  }

  reset(): void {
    this.currentCandle = null;
    this.currentRevision = 0;
    this.latestTickTimestamp = null;
    this.lastFinalizedBucketStart = null;
    this.acceptedTicks = 0;
    this.lateTicks = 0;
    this.missingBuckets = 0;
    this.prematureFinalizeAttempts = 0;
  }

  private lateResult(): AggregationResult {
    return {
      status: "late",
      candle: this.currentCandle,
      revision: this.currentRevision,
      finalized: null,
      finalizedRevision: null,
      missingBuckets: 0,
      issues: [],
    };
  }

  private startCandle(
    bucketStart: number,
    price: number,
    tickTimestamp: number,
  ): Candle {
    this.currentRevision = 1;
    this.latestTickTimestamp = tickTimestamp;
    this.currentCandle = {
      symbol: this.symbol,
      timeframe: this.timeframe,
      timestamp: bucketStart,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: null,
      isFinal: false,
    };
    return this.currentCandle;
  }
}
