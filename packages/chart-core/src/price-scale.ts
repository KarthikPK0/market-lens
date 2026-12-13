import type { PriceRange } from "@market-lens/shared";
import type { Candle } from "@market-lens/shared";
import { createLinearScale } from "./linear-scale.ts";

export interface PriceScale {
  readonly priceRange: PriceRange;
  readonly plotTop: number;
  readonly plotBottom: number;
  /** Maps price to logical CSS pixel Y (increases downward). */
  toY(price: number): number;
  /** Maps logical CSS pixel Y back to price. */
  toPrice(y: number): number;
}

export interface AutoPriceRangeOptions {
  /** Fraction of the observed price span added above and below. Default 0.08. */
  readonly paddingRatio?: number;
}

/**
 * Builds a price scale with Y increasing downward, as Canvas 2D expects.
 * The scale is inverted relative to the linear primitive on purpose.
 */
export function createPriceScale(
  priceRange: PriceRange,
  plotTop: number,
  plotBottom: number,
): PriceScale {
  if (priceRange.max < priceRange.min) {
    throw new RangeError("priceRange.max must be greater than or equal to priceRange.min");
  }

  const scale = createLinearScale(
    priceRange.min,
    priceRange.max,
    plotBottom,
    plotTop,
  );

  return {
    priceRange,
    plotTop,
    plotBottom,
    toY: (price: number): number => scale.toRange(price),
    toPrice: (y: number): number => scale.toDomain(y),
  };
}

/**
 * Derives a display range from the highs and lows of visible candles.
 *
 * Padding affects the scale only. It never changes or invents candle data.
 * When every visible candle has the same low and high, a deterministic minimum
 * span is used so the candle remains visible; this is a presentation choice.
 */
export function computeAutoPriceRange(
  candles: readonly Candle[],
  options: AutoPriceRangeOptions = {},
): PriceRange | null {
  const paddingRatio = options.paddingRatio ?? 0.08;
  if (!Number.isFinite(paddingRatio) || paddingRatio < 0 || paddingRatio >= 1) {
    throw new RangeError("paddingRatio must be a finite number in [0, 1)");
  }

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const candle of candles) {
    if (!Number.isFinite(candle.high) || !Number.isFinite(candle.low)) {
      continue;
    }
    min = Math.min(min, candle.low);
    max = Math.max(max, candle.high);
  }

  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return null;
  }

  if (min === max) {
    const minimumSpan = Math.max(Math.abs(min) * 0.001, 1e-9);
    min -= minimumSpan / 2;
    max += minimumSpan / 2;
  }

  const padding = (max - min) * paddingRatio;
  return { min: min - padding, max: max + padding };
}
