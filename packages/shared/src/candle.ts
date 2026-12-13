import type { Timeframe } from "./timeframe.ts";

/**
 * Canonical, provider-independent candle shape.
 *
 * `timestamp` is the UTC Unix millisecond start of the candle bucket.
 * `volume` stays `null` unless a valid source actually supplies candle volume.
 * Daily volume or price-derived estimates are never valid substitutes.
 *
 * Candles are treated as immutable values once they enter the chart pipeline.
 */
export interface Candle {
  readonly symbol: string;
  readonly timeframe: Timeframe;
  /** UTC Unix milliseconds at the start of the candle bucket. */
  readonly timestamp: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume: number | null;
  /** Whether the candle bucket is closed and can no longer receive updates. */
  readonly isFinal: boolean;
}

/** Stable identity for a candle bucket within a series. */
export function candleKey(
  candle: Pick<Candle, "symbol" | "timeframe" | "timestamp">,
): string {
  return `${candle.symbol}\u0000${candle.timeframe}\u0000${candle.timestamp}`;
}
