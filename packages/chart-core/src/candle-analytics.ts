import type { Candle } from "@market-lens/shared";

export interface CandleAnalytics {
  readonly bodySize: number | null;
  readonly upperWick: number | null;
  readonly lowerWick: number | null;
  readonly totalRange: number | null;
  readonly bodyToRangePercent: number | null;
  /** Wilder ATR(14) at this candle, or null until 14 valid true ranges exist. */
  readonly atr14: number | null;
  readonly atrNormalizedRange: number | null;
}

export type AnalyticsCandle = Candle | null | undefined;

const ATR_PERIOD = 14;

function hasValidOhlc(candle: Candle): boolean {
  const { open, high, low, close } = candle;
  return (
    Number.isFinite(open) &&
    Number.isFinite(high) &&
    Number.isFinite(low) &&
    Number.isFinite(close) &&
    high >= low &&
    open >= low &&
    open <= high &&
    close >= low &&
    close <= high
  );
}

/** Calculates True Range from an observed candle and its previous close. */
export function calculateTrueRange(
  candle: Candle,
  previousClose: number | null = null,
): number | null {
  if (!hasValidOhlc(candle)) return null;
  if (previousClose !== null && !Number.isFinite(previousClose)) return null;
  const intrabarRange = candle.high - candle.low;
  if (previousClose === null) return intrabarRange;
  return Math.max(
    intrabarRange,
    Math.abs(candle.high - previousClose),
    Math.abs(candle.low - previousClose),
  );
}

/**
 * Returns Wilder ATR(14) at `selectedIndex`. Missing, malformed, out-of-order,
 * and other-series candles are skipped; no candle values are synthesized.
 * A gap therefore uses the previous available valid close for the next TR.
 */
export function calculateAtr14(
  candles: readonly AnalyticsCandle[],
  selectedIndex: number,
): number | null {
  if (
    !Number.isSafeInteger(selectedIndex) ||
    selectedIndex < 0 ||
    selectedIndex >= candles.length
  ) {
    return null;
  }
  const selected = candles[selectedIndex];
  if (selected === null || selected === undefined || !hasValidOhlc(selected)) {
    return null;
  }
  if (!Number.isSafeInteger(selected.timestamp)) return null;

  let validCount = 0;
  let seedSum = 0;
  let previousClose: number | null = null;
  let previousTimestamp: number | null = null;
  let atr: number | null = null;
  let selectedProcessed = false;

  for (let index = 0; index <= selectedIndex; index += 1) {
    const candle = candles[index];
    if (
      candle === null ||
      candle === undefined ||
      candle.symbol !== selected.symbol ||
      candle.timeframe !== selected.timeframe ||
      !Number.isSafeInteger(candle.timestamp) ||
      !hasValidOhlc(candle)
    ) {
      continue;
    }
    if (previousTimestamp !== null && candle.timestamp <= previousTimestamp) {
      continue;
    }

    const trueRange = calculateTrueRange(candle, previousClose);
    if (trueRange === null) continue;
    if (index === selectedIndex) selectedProcessed = true;
    validCount += 1;
    if (validCount <= ATR_PERIOD) {
      seedSum += trueRange;
      if (validCount === ATR_PERIOD) atr = seedSum / ATR_PERIOD;
    } else if (atr !== null) {
      atr = (atr * (ATR_PERIOD - 1) + trueRange) / ATR_PERIOD;
    }
    previousClose = candle.close;
    previousTimestamp = candle.timestamp;
  }

  return selectedProcessed ? atr : null;
}

/** Calculates OHLC geometry and ATR-normalized range for one selected candle. */
export function calculateCandleAnalytics(
  candles: readonly AnalyticsCandle[],
  selectedIndex: number,
): CandleAnalytics {
  const unavailable: CandleAnalytics = {
    bodySize: null,
    upperWick: null,
    lowerWick: null,
    totalRange: null,
    bodyToRangePercent: null,
    atr14: null,
    atrNormalizedRange: null,
  };
  if (!Number.isSafeInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= candles.length) return unavailable;
  const candle = candles[selectedIndex];
  if (candle === null || candle === undefined || !hasValidOhlc(candle)) return unavailable;

  const bodySize = Math.abs(candle.close - candle.open);
  const upperWick = candle.high - Math.max(candle.open, candle.close);
  const lowerWick = Math.min(candle.open, candle.close) - candle.low;
  const totalRange = candle.high - candle.low;
  const atr14 = calculateAtr14(candles, selectedIndex);
  return {
    bodySize,
    upperWick,
    lowerWick,
    totalRange,
    bodyToRangePercent: totalRange === 0 ? null : (bodySize / totalRange) * 100,
    atr14,
    atrNormalizedRange: atr14 === null || atr14 === 0 ? null : totalRange / atr14,
  };
}
