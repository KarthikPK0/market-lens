import type { Candle, PixelPoint } from "@market-lens/shared";
import type { PriceScale } from "./price-scale.ts";
import type { TimeScale } from "./time-scale.ts";
import { findNearestCandleIndex } from "./visible-range.ts";

export interface CrosshairResolution {
  readonly timestamp: number;
  readonly price: number;
  readonly candle: Candle | null;
  readonly candleIndex: number | null;
}

/**
 * Resolves pointer position to time, price and nearest candle using chart
 * mathematics only. Browser input events never enter this function.
 */
export function resolveCrosshair(
  pixel: PixelPoint,
  timeScale: TimeScale,
  priceScale: PriceScale,
  candles: readonly Candle[],
  candleIntervalMs: number,
): CrosshairResolution | null {
  if (!Number.isFinite(pixel.x) || !Number.isFinite(pixel.y)) {
    return null;
  }

  const timestamp = timeScale.toTime(pixel.x);
  const price = priceScale.toPrice(pixel.y);
  if (!Number.isFinite(timestamp) || !Number.isFinite(price)) {
    return null;
  }

  const candleIndex = findNearestCandleIndex(
    candles,
    timestamp,
    candleIntervalMs,
  );
  const candle = candleIndex === null ? null : (candles[candleIndex] ?? null);

  return { timestamp, price, candle, candleIndex };
}
