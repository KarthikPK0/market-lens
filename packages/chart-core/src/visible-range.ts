import type { Candle, TimeRange } from "@market-lens/shared";

export interface VisibleCandleRange {
  /** Inclusive index of the first visible candle. */
  readonly startIndex: number;
  /** Exclusive index after the last visible candle. */
  readonly endIndex: number;
  readonly count: number;
}

/**
 * Finds visible candles using binary search. Candles are required to be sorted
 * ascending by timestamp with unique bucket timestamps.
 *
 * A candle that started before the range but whose bucket still overlaps the
 * visible range is included, so a partially visible body is not dropped.
 */
export function findVisibleCandleRange(
  candles: readonly Candle[],
  visibleRange: TimeRange,
  candleIntervalMs: number,
): VisibleCandleRange {
  if (!Number.isFinite(visibleRange.from) || !Number.isFinite(visibleRange.to)) {
    throw new RangeError("visibleRange bounds must be finite numbers");
  }
  if (visibleRange.to < visibleRange.from) {
    throw new RangeError("visibleRange.to must be greater than or equal to visibleRange.from");
  }
  if (!Number.isFinite(candleIntervalMs) || candleIntervalMs <= 0) {
    throw new RangeError("candleIntervalMs must be a finite positive number");
  }

  let startIndex = lowerBoundByTimestamp(candles, visibleRange.from);
  const previous = startIndex > 0 ? candles[startIndex - 1] : undefined;
  if (
    previous !== undefined &&
    previous.timestamp + candleIntervalMs > visibleRange.from
  ) {
    startIndex -= 1;
  }

  const endIndex = lowerBoundByTimestamp(candles, visibleRange.to);
  const safeStart = Math.min(startIndex, endIndex);

  return {
    startIndex: safeStart,
    endIndex,
    count: Math.max(0, endIndex - safeStart),
  };
}

/** First index whose timestamp is greater than or equal to `timestamp`. */
export function lowerBoundByTimestamp(
  candles: readonly Candle[],
  timestamp: number,
): number {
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

/**
 * Returns the index of the candle whose bucket centre is closest to the
 * timestamp, or null for an empty series.
 */
export function findNearestCandleIndex(
  candles: readonly Candle[],
  timestamp: number,
  candleIntervalMs: number,
): number | null {
  if (candles.length === 0) {
    return null;
  }
  if (!Number.isFinite(candleIntervalMs) || candleIntervalMs <= 0) {
    throw new RangeError("candleIntervalMs must be a finite positive number");
  }

  const nextIndex = lowerBoundByTimestamp(candles, timestamp);
  const previousIndex = nextIndex - 1;
  const previous = previousIndex >= 0 ? candles[previousIndex] : undefined;
  const next = nextIndex < candles.length ? candles[nextIndex] : undefined;

  if (previous === undefined) {
    return nextIndex;
  }
  if (next === undefined) {
    return previousIndex;
  }

  const previousCentre = previous.timestamp + candleIntervalMs / 2;
  const nextCentre = next.timestamp + candleIntervalMs / 2;

  return Math.abs(timestamp - previousCentre) <= Math.abs(nextCentre - timestamp)
    ? previousIndex
    : nextIndex;
}
