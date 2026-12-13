import type { SeriesOptions } from "./series.ts";

export type PriceScaleMode = "linear" | "logarithmic";

export interface PriceScaleOptions {
  readonly mode?: PriceScaleMode;
  readonly autoScale?: boolean;
  /** Fraction of the visible price span added above the data. */
  readonly paddingTopRatio?: number;
  /** Fraction of the visible price span added below the data. */
  readonly paddingBottomRatio?: number;
}

export interface TimeScaleOptions {
  /** Fraction of plot width reserved as empty space to the right of live data. */
  readonly rightMarginRatio?: number;
  readonly minBarSpacingPx?: number;
  readonly maxBarSpacingPx?: number;
}

export interface InteractionOptions {
  readonly pan?: boolean;
  readonly zoom?: boolean;
  readonly crosshair?: boolean;
  readonly touch?: boolean;
}

export interface ChartTheme {
  readonly background: string;
  readonly plotBackground: string;
  readonly grid: string;
  readonly axis: string;
  readonly axisLabel: string;
  readonly crosshair: string;
  readonly bullish: string;
  readonly bearish: string;
  readonly tooltipBackground: string;
  readonly tooltipText: string;
}

/**
 * Initial chart configuration.
 *
 * The renderer owns the concrete mount target (an HTMLElement) because this
 * contract is shared by browser and future native adapters and must not
 * reference browser APIs.
 */
export interface ChartOptions {
  readonly series?: readonly SeriesOptions[];
  readonly priceScale?: PriceScaleOptions;
  readonly timeScale?: TimeScaleOptions;
  readonly interaction?: InteractionOptions;
  readonly theme?: Partial<ChartTheme>;
  /** IANA time zone used only for labels. Internal timestamps remain UTC. */
  readonly displayTimeZone?: string;
  readonly locale?: string;
  /** Maximum retained live candles per series; trimming policy is documented. */
  readonly maxCandlesPerSeries?: number;
}
