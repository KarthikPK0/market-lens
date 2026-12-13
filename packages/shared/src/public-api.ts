import type { Candle } from "./candle.ts";
import type { ChartOptions } from "./config.ts";
import type { IntegritySnapshot, MarketStatus } from "./market-events.ts";
import type {
  SeriesDescriptor,
  SeriesId,
  SeriesOptions,
} from "./series.ts";
import type { Timeframe } from "./timeframe.ts";
import type { ValidationIssue } from "./validation.ts";

/** Logical CSS pixel coordinates, independent of device pixel ratio. */
export interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

/** Half-open UTC millisecond range: [from, to). */
export interface TimeRange {
  readonly from: number;
  readonly to: number;
}

export interface PriceRange {
  readonly min: number;
  readonly max: number;
}

export interface ViewportSnapshot {
  readonly visibleTimeRange: TimeRange;
  readonly visiblePriceRange: PriceRange | null;
  readonly plotWidth: number;
  readonly plotHeight: number;
}

export interface SeriesSnapshot {
  readonly descriptor: SeriesDescriptor;
  readonly candleCount: number;
  readonly lastCandle: Candle | null;
  /** Highest accepted revision per open candle bucket, when known. */
  readonly openCandleRevision: number | null;
}

export interface CrosshairSnapshot {
  readonly pixel: PixelPoint;
  /** UTC Unix milliseconds at the pointer position. */
  readonly timestamp: number;
  readonly price: number;
  readonly candle: Candle | null;
  readonly candleIndex: number | null;
  readonly seriesId: SeriesId | null;
}

export interface ChartSnapshot {
  readonly instanceId: string;
  readonly series: readonly SeriesSnapshot[];
  readonly viewport: ViewportSnapshot | null;
  readonly crosshair: CrosshairSnapshot | null;
}

/**
 * Public incremental update shape. Revisions are monotonic per candle bucket.
 * The library does not require a provider or backend sequence number.
 */
export interface LiveCandleUpdate {
  readonly candle: Candle;
  readonly revision: number;
  /** Market event time, UTC Unix ms. */
  readonly eventTime: number;
  /** Host/backend receive time, UTC Unix ms. */
  readonly receivedAt: number;
}

export interface SetHistoryResult {
  readonly accepted: number;
  readonly rejected: boolean;
  readonly issues: readonly ValidationIssue[];
}

export interface ApplyUpdatesResult {
  readonly applied: number;
  readonly duplicatesIgnored: number;
  readonly staleRejected: number;
  readonly issues: readonly ValidationIssue[];
}

export interface SeriesDataChange {
  readonly seriesId: SeriesId;
  readonly candleCount: number;
}

export interface ChartError {
  readonly code: string;
  readonly message: string;
  readonly seriesId?: SeriesId;
}

export interface ChartEventMap {
  readonly viewportChange: ViewportSnapshot;
  readonly crosshairChange: CrosshairSnapshot | null;
  readonly seriesDataChange: SeriesDataChange;
  readonly integrityChange: IntegritySnapshot;
  readonly marketStatusChange: MarketStatus;
  readonly error: ChartError;
}

export type ChartEventListener<K extends keyof ChartEventMap> = (
  payload: ChartEventMap[K],
) => void;

export type Unsubscribe = () => void;

/**
 * Per-series public handle. Series are owned by exactly one chart instance.
 */
export interface SeriesApi {
  readonly id: SeriesId;
  readonly descriptor: SeriesDescriptor;
  /** Replaces history atomically. The input array and candle objects are not mutated. */
  setHistory(candles: readonly Candle[]): SetHistoryResult;
  /** Applies incremental live updates without replacing history. */
  applyUpdates(updates: readonly LiveCandleUpdate[]): ApplyUpdatesResult;
  /**
   * Changes the series timeframe. Existing candles are not reshaped or
   * fabricated; the series becomes empty until compatible history is supplied.
   */
  setTimeframe(timeframe: Timeframe): void;
  setVisible(visible: boolean): void;
  remove(): void;
}

/**
 * Provisional public chart API.
 *
 * Implementations live in @market-lens/chart-renderer (browser) and future
 * renderer adapters. The API is intentionally framework- and provider-neutral.
 */
export interface ChartApi {
  readonly instanceId: string;
  addSeries(options: SeriesOptions): SeriesApi;
  removeSeries(seriesId: SeriesId): void;
  getSeries(seriesId: SeriesId): SeriesApi | null;
  /** Host-triggered resize. Automatic container resizing is also supported. */
  resize(): void;
  setOptions(options: Partial<ChartOptions>): void;
  setVisibleTimeRange(range: TimeRange): void;
  fitContent(seriesId?: SeriesId): void;
  getSnapshot(): ChartSnapshot;
  getVisibleRange(seriesId: SeriesId): TimeRange | null;
  getCrosshair(): CrosshairSnapshot | null;
  /** Attaches measured feed-quality data from the host/provider adapter. */
  setIntegrity(snapshot: IntegritySnapshot): IntegrityReportResult;
  setMarketStatus(status: MarketStatus): void;
  on<K extends keyof ChartEventMap>(
    event: K,
    listener: ChartEventListener<K>,
  ): Unsubscribe;
  /** Deterministic cleanup of listeners, observers, frames and surfaces. */
  destroy(): void;
}

/** Result of registering a host-provided integrity report. */
export interface IntegrityReportResult {
  readonly accepted: boolean;
  readonly snapshot: IntegritySnapshot;
}
