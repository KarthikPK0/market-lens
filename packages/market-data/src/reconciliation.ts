import type {
  Candle,
  LiveCandleUpdate,
  Timeframe,
  ValidationIssue,
} from "@market-lens/shared";

export interface SeriesIdentity {
  readonly symbol: string;
  readonly timeframe: Timeframe;
}

export interface ReconciliationOptions {
  /**
   * When a live candle has no volume but history for the same bucket does,
   * retain the known historical volume. Defaults to true.
   */
  readonly preserveHistoryVolume?: boolean;
  /**
   * Expected series identity. When omitted, it is inferred from the first
   * history candle, then from the first live candle. Mismatched candles are
   * reported and excluded rather than silently mixed into one series.
   */
  readonly expectedSeries?: SeriesIdentity;
}

export interface CandleConflict {
  readonly timestamp: number;
  readonly reason: "final-candles-differ" | "final-volume-differs";
  readonly history: Candle;
  readonly live: Candle;
}

export interface ReconciliationResult {
  readonly candles: readonly Candle[];
  /** Live buckets that updated a non-final historical bucket or were appended. */
  readonly appliedLive: number;
  /** Overlapping live updates that did not replace final history. */
  readonly retainedHistory: number;
  /** Final-history conflicts that require source reconciliation. */
  readonly conflicts: readonly CandleConflict[];
  /** Identity or data issues found while reconciling. */
  readonly issues: readonly ValidationIssue[];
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
function volumeConflicts(history: Candle, live: Candle): boolean {
  return (
    history.volume !== null &&
    live.volume !== null &&
    history.volume !== live.volume
  );
}

function inferSeriesIdentity(
  candles: readonly Candle[],
): SeriesIdentity | undefined {
  const first = candles[0];
  return first === undefined
    ? undefined
    : { symbol: first.symbol, timeframe: first.timeframe };
}

function identityIssues(
  candle: Candle,
  expected: SeriesIdentity,
  source: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (candle.symbol !== expected.symbol) {
    issues.push({
      code: "symbol-mismatch",
      message: `${source} symbol "${candle.symbol}" does not match series symbol "${expected.symbol}"`,
      severity: "error",
      field: `${source}.symbol`,
    });
  }
  if (candle.timeframe !== expected.timeframe) {
    issues.push({
      code: "timeframe-mismatch",
      message: `${source} timeframe "${candle.timeframe}" does not match series timeframe "${expected.timeframe}"`,
      severity: "error",
      field: `${source}.timeframe`,
    });
  }

  return issues;
}

function mergeLiveCandle(
  history: Candle,
  live: Candle,
  preserveHistoryVolume: boolean,
): Candle {
  const volume =
    preserveHistoryVolume && live.volume === null
      ? history.volume
      : live.volume;

  return { ...live, volume };
}

/**
 * Reconciles valid, unique history with live updates after a reconnect or an
 * initial load.
 *
 * Policies:
 * - Final history is never overwritten by a conflicting live candle. OHLC or
 *   volume conflicts are reported for source-level reconciliation.
 * - Non-final history may be advanced by live updates.
 * - A live update without volume does not erase a historical volume value.
 * - Newly observed live buckets are appended; empty buckets are never filled.
 * - The highest revision per bucket wins; equal revisions keep the first event.
 * - Series identity is checked (or inferred) so cross-symbol/timeframe data is
 *   reported instead of silently merged.
 *
 * History must contain at most one candle per bucket after identity filtering.
 * Duplicate history is a source error and is rejected rather than silently
 * resolved here.
 */
export function reconcileHistoryWithLive(
  history: readonly Candle[],
  liveUpdates: readonly LiveCandleUpdate[],
  options: ReconciliationOptions = {},
): ReconciliationResult {
  const preserveHistoryVolume = options.preserveHistoryVolume ?? true;
  const issues: ValidationIssue[] = [];
  const candlesByTimestamp = new Map<number, Candle>();

  const expectedSeries =
    options.expectedSeries ??
    inferSeriesIdentity(history) ??
    inferSeriesIdentity(liveUpdates.map((update) => update.candle));

  for (const candle of history) {
    if (expectedSeries !== undefined) {
      const mismatches = identityIssues(candle, expectedSeries, "history");
      if (mismatches.length > 0) {
        issues.push(...mismatches);
        continue;
      }
    }

    if (candlesByTimestamp.has(candle.timestamp)) {
      throw new RangeError(
        `history contains duplicate timestamp ${candle.timestamp}`,
      );
    }
    candlesByTimestamp.set(candle.timestamp, candle);
  }

  const latestLive = new Map<number, LiveCandleUpdate>();
  for (const update of liveUpdates) {
    if (expectedSeries !== undefined) {
      const mismatches = identityIssues(
        update.candle,
        expectedSeries,
        "live",
      );
      if (mismatches.length > 0) {
        issues.push(...mismatches);
        continue;
      }
    }

    const timestamp = update.candle.timestamp;
    const existing = latestLive.get(timestamp);
    if (existing === undefined || update.revision > existing.revision) {
      latestLive.set(timestamp, update);
    }
  }

  let appliedLive = 0;
  let retainedHistory = 0;
  const conflicts: CandleConflict[] = [];

  for (const update of latestLive.values()) {
    const live = update.candle;
    const historyCandle = candlesByTimestamp.get(live.timestamp);

    if (historyCandle === undefined) {
      candlesByTimestamp.set(live.timestamp, live);
      appliedLive += 1;
      continue;
    }

    if (historyCandle.isFinal) {
      if (live.isFinal) {
        const ohlcMatch = sameOhlc(historyCandle, live);
        const volumeMatch = !volumeConflicts(historyCandle, live);
        if (!ohlcMatch || !volumeMatch) {
          conflicts.push({
            timestamp: live.timestamp,
            reason: ohlcMatch ? "final-volume-differs" : "final-candles-differ",
            history: historyCandle,
            live,
          });
        }
      }
      retainedHistory += 1;
      continue;
    }

    candlesByTimestamp.set(
      live.timestamp,
      mergeLiveCandle(historyCandle, live, preserveHistoryVolume),
    );
    appliedLive += 1;
  }

  const candles = [...candlesByTimestamp.values()].sort((left, right) => {
    return left.timestamp - right.timestamp;
  });

  return { candles, appliedLive, retainedHistory, conflicts, issues };
}
