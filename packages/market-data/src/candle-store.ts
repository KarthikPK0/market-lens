import type {
  Candle,
  LiveCandleUpdate,
  Timeframe,
  ValidationIssue,
} from "@market-lens/shared";
import {
  validateCandle,
  validateCandleList,
  type CandleValidationOptions,
} from "./candle-validation.ts";
import { normalizeHistory } from "./normalization.ts";
import type {
  CandleStore,
  StoreHistoryResult,
  StoreUpdateResult,
} from "./storage.ts";

export interface InMemoryCandleStoreOptions {
  /**
   * Optional host clock used to reject candles marked final before their
   * bucket close boundary. When omitted, finality is trusted from the source.
   */
  readonly now?: () => number;
}

interface StoredSeries {
  readonly candles: Candle[];
  readonly revisions: Map<number, number>;
  /** Greatest eventTime observed per bucket, used for honest ordering reports. */
  readonly lastEventTimes: Map<number, number>;
}

function seriesKey(symbol: string, timeframe: Timeframe): string {
  return `${symbol}\u0000${timeframe}`;
}

function lowerBound(candles: readonly Candle[], timestamp: number): number {
  let low = 0;
  let high = candles.length;

  while (low < high) {
    const middle = (low + high) >>> 1;
    const candle = candles[middle];

    if (candle !== undefined && candle.timestamp < timestamp) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

function sameOhlc(left: Candle, right: Candle): boolean {
  return (
    left.open === right.open &&
    left.high === right.high &&
    left.low === right.low &&
    left.close === right.close
  );
}

/**
 * Volume policy: `null` means "unavailable", not a conflicting value. Only two
 * known (non-null) volumes can disagree. A known historical volume is never
 * overwritten by an unavailable live one, and volume is never inferred.
 */
function volumeConflicts(existing: Candle, incoming: Candle): boolean {
  return (
    existing.volume !== null &&
    incoming.volume !== null &&
    existing.volume !== incoming.volume
  );
}

/**
 * Candles are immutable by contract, but the store still owns its data: every
 * inbound and outbound candle is a shallow copy so a caller that retains a
 * reference cannot mutate storage.
 */
function cloneCandle(candle: Candle): Candle {
  return { ...candle };
}

/**
 * In-memory MVP candle store behind a deliberately small surface.
 *
 * Data protection rules:
 * - Invalid history never replaces existing valid history.
 * - Duplicate history timestamps are rejected, not resolved silently.
 * - Final history is never overwritten by a conflicting live candle.
 * - Candle revisions gate repeated and stale incremental updates.
 * - A higher revision applied with an older eventTime is reported via
 *   `outOfOrderApplied` rather than hidden.
 * - An optional clock rejects candles marked final before their bucket closes.
 * - Stored candles are owned copies; callers cannot mutate storage through
 *   objects passed in or returned.
 */
export class InMemoryCandleStore implements CandleStore {
  private readonly series = new Map<string, StoredSeries>();
  private readonly now: (() => number) | null;

  constructor(options: InMemoryCandleStoreOptions = {}) {
    this.now = options.now ?? null;
  }

  setHistory(
    symbol: string,
    timeframe: Timeframe,
    candles: readonly Candle[],
  ): StoreHistoryResult {
    const key = seriesKey(symbol, timeframe);
    const listValidation = validateCandleList(
      candles,
      { symbol, timeframe },
      this.validationOptions(),
    );
    const normalized = normalizeHistory(candles);
    const issues: ValidationIssue[] = [...listValidation.issues];

    for (const timestamp of normalized.duplicateTimestamps) {
      issues.push({
        code: "duplicate-timestamp",
        message: `history contains more than one candle for timestamp ${timestamp}`,
        severity: "error",
        field: "timestamp",
      });
    }

    if (issues.length > 0) {
      return { status: "rejected", count: 0, issues };
    }

    this.series.set(key, {
      candles: normalized.candles.map(cloneCandle),
      revisions: new Map<number, number>(),
      lastEventTimes: new Map<number, number>(),
    });

    return {
      status: "accepted",
      count: normalized.candles.length,
      issues: [],
    };
  }

  applyUpdate(
    symbol: string,
    timeframe: Timeframe,
    update: LiveCandleUpdate,
  ): StoreUpdateResult {
    const issues: ValidationIssue[] = [];

    if (update.candle.symbol !== symbol) {
      issues.push({
        code: "symbol-mismatch",
        message: `candle symbol does not match series symbol "${symbol}"`,
        severity: "error",
        field: "symbol",
      });
    }
    if (update.candle.timeframe !== timeframe) {
      issues.push({
        code: "timeframe-mismatch",
        message: `candle timeframe does not match series timeframe "${timeframe}"`,
        severity: "error",
        field: "timeframe",
      });
    }
    if (!Number.isInteger(update.revision) || update.revision < 1) {
      issues.push({
        code: "revision-invalid",
        message: "revision must be a positive integer",
        severity: "error",
        field: "revision",
      });
    }
    if (!Number.isFinite(update.eventTime)) {
      issues.push({
        code: "event-time-invalid",
        message: "eventTime must be a finite UTC Unix millisecond value",
        severity: "error",
        field: "eventTime",
      });
    }
    if (!Number.isFinite(update.receivedAt)) {
      issues.push({
        code: "received-at-invalid",
        message: "receivedAt must be a finite UTC Unix millisecond value",
        severity: "error",
        field: "receivedAt",
      });
    }

    issues.push(...validateCandle(update.candle, this.validationOptions()).issues);

    if (issues.length > 0) {
      return {
        status: "invalid",
        candle: null,
        revision: null,
        outOfOrderApplied: false,
        issues,
      };
    }

    const key = seriesKey(symbol, timeframe);
    let stored = this.series.get(key);
    if (stored === undefined) {
      stored = {
        candles: [],
        revisions: new Map<number, number>(),
        lastEventTimes: new Map<number, number>(),
      };
      this.series.set(key, stored);
    }

    // The store owns its copy of the incoming candle from this point on.
    const incoming = cloneCandle(update.candle);
    const timestamp = incoming.timestamp;
    const previousEventTime = stored.lastEventTimes.get(timestamp);
    const outOfOrder =
      previousEventTime !== undefined && update.eventTime < previousEventTime;
    stored.lastEventTimes.set(
      timestamp,
      previousEventTime === undefined
        ? update.eventTime
        : Math.max(previousEventTime, update.eventTime),
    );

    const storedRevision = stored.revisions.get(timestamp);
    if (storedRevision !== undefined) {
      if (update.revision === storedRevision) {
        return {
          status: "duplicate",
          candle: this.candleAt(stored.candles, timestamp),
          revision: storedRevision,
          outOfOrderApplied: false,
          issues: [],
        };
      }
      if (update.revision < storedRevision) {
        return {
          status: "stale",
          candle: this.candleAt(stored.candles, timestamp),
          revision: storedRevision,
          outOfOrderApplied: false,
          issues: [],
        };
      }
    }

    const index = lowerBound(stored.candles, timestamp);
    const existing = stored.candles[index];

    if (existing !== undefined && existing.timestamp === timestamp) {
      if (existing.isFinal) {
        if (!update.candle.isFinal) {
          return {
            status: "history-protected",
            candle: cloneCandle(existing),
            revision: storedRevision ?? null,
            outOfOrderApplied: false,
            issues: [],
          };
        }

        const ohlcMatch = sameOhlc(existing, update.candle);
        const volumeMatch = !volumeConflicts(existing, update.candle);

        if (ohlcMatch && volumeMatch) {
          stored.revisions.set(timestamp, update.revision);
          return {
            status: "history-protected",
            candle: cloneCandle(existing),
            revision: update.revision,
            outOfOrderApplied: false,
            issues: [],
          };
        }

        return {
          status: "conflict",
          candle: cloneCandle(existing),
          revision: storedRevision ?? null,
          outOfOrderApplied: false,
          issues: [
            ohlcMatch
              ? {
                  code: "final-candle-volume-conflict",
                  message:
                    "a final live candle has different volume from final history; history was retained",
                  severity: "warning",
                  field: "volume",
                }
              : {
                  code: "final-candle-conflict",
                  message:
                    "a final live candle conflicts with final history; history was retained",
                  severity: "warning",
                  field: "candle",
                },
          ],
        };
      }

      const replacement: Candle = {
        ...update.candle,
        volume: update.candle.volume ?? existing.volume,
      };
      stored.candles[index] = replacement;
      stored.revisions.set(timestamp, update.revision);

      return {
        status: "applied",
        candle: replacement,
        revision: update.revision,
        outOfOrderApplied: outOfOrder,
        issues: [],
      };
    }

    stored.candles.splice(index, 0, update.candle);
    stored.revisions.set(timestamp, update.revision);

    return {
      status: "applied",
      candle: update.candle,
      revision: update.revision,
      outOfOrderApplied: outOfOrder,
      issues: [],
    };
  }

  /** Defensive copy: the returned array cannot mutate stored structure. */
  getCandles(symbol: string, timeframe: Timeframe): readonly Candle[] {
    const stored = this.series.get(seriesKey(symbol, timeframe));
    return stored === undefined ? [] : [...stored.candles];
  }

  getCandleCount(symbol: string, timeframe: Timeframe): number {
    return this.series.get(seriesKey(symbol, timeframe))?.candles.length ?? 0;
  }

  hasSeries(symbol: string, timeframe: Timeframe): boolean {
    return this.series.has(seriesKey(symbol, timeframe));
  }

  getOpenCandleRevision(
    symbol: string,
    timeframe: Timeframe,
    timestamp: number,
  ): number | null {
    const stored = this.series.get(seriesKey(symbol, timeframe));
    if (stored === undefined) {
      return null;
    }

    const candle = this.candleAt(stored.candles, timestamp);
    if (candle === null || candle.isFinal) {
      return null;
    }

    return stored.revisions.get(timestamp) ?? null;
  }

  clearSeries(symbol: string, timeframe: Timeframe): void {
    this.series.delete(seriesKey(symbol, timeframe));
  }

  clearAll(): void {
    this.series.clear();
  }

  private validationOptions(): CandleValidationOptions | undefined {
    if (this.now === null) {
      return undefined;
    }

    const now = this.now();
    if (!Number.isFinite(now)) {
      throw new RangeError(
        "store clock must return a finite UTC Unix millisecond value",
      );
    }
    return { now };
  }

  private candleAt(candles: readonly Candle[], timestamp: number): Candle | null {
    const index = lowerBound(candles, timestamp);
    const candle = candles[index];
    return candle !== undefined && candle.timestamp === timestamp ? candle : null;
  }
}
