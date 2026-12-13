import type { Candle } from "@market-lens/shared";

export interface NormalizedHistory {
  /** New, stably sorted array. Input is not mutated. */
  readonly candles: readonly Candle[];
  /** Timestamps that occur more than once. No entry is silently discarded. */
  readonly duplicateTimestamps: readonly number[];
}

/**
 * Sorts history ascending by bucket timestamp without mutating the input.
 *
 * Equal timestamps are reported, never guessed at. Resolving a duplicate
 * bucket requires source knowledge and must happen outside the chart engine.
 */
export function normalizeHistory(
  candles: readonly Candle[],
): NormalizedHistory {
  const sorted = [...candles].sort((left, right) => {
    return left.timestamp - right.timestamp;
  });

  const seen = new Set<number>();
  const duplicateTimestamps = new Set<number>();

  for (const candle of sorted) {
    if (seen.has(candle.timestamp)) {
      duplicateTimestamps.add(candle.timestamp);
    } else {
      seen.add(candle.timestamp);
    }
  }

  return {
    candles: sorted,
    duplicateTimestamps: [...duplicateTimestamps],
  };
}
