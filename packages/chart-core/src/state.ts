import type {
  Candle,
  CrosshairSnapshot,
  PriceRange,
  SeriesDescriptor,
  SeriesId,
  TimeRange,
} from "@market-lens/shared";

export type InteractionMode = "idle" | "panning" | "zooming";

export interface SeriesViewState {
  readonly descriptor: SeriesDescriptor;
  readonly candles: readonly Candle[];
}

export interface ChartViewportState {
  readonly timeRange: TimeRange;
  readonly priceRange: PriceRange | null;
  readonly plotWidth: number;
  readonly plotHeight: number;
}

export interface ChartCoreState {
  readonly instanceId: string;
  /** Immutable-by-convention series index. Never shared between instances. */
  readonly series: ReadonlyMap<SeriesId, SeriesViewState>;
  readonly activeSeriesId: SeriesId | null;
  readonly viewport: ChartViewportState | null;
  readonly crosshair: CrosshairSnapshot | null;
  readonly interaction: InteractionMode;
  readonly revision: number;
}

function validateTimeRange(range: TimeRange, name: string): void {
  if (!Number.isFinite(range.from) || !Number.isFinite(range.to)) {
    throw new RangeError(`${name} bounds must be finite numbers`);
  }
  if (range.to < range.from) {
    throw new RangeError(`${name}.to must be greater than or equal to ${name}.from`);
  }
}

function validateViewport(viewport: ChartViewportState): void {
  validateTimeRange(viewport.timeRange, "viewport.timeRange");

  if (!Number.isFinite(viewport.plotWidth) || viewport.plotWidth < 0) {
    throw new RangeError("viewport.plotWidth must be a finite non-negative number");
  }
  if (!Number.isFinite(viewport.plotHeight) || viewport.plotHeight < 0) {
    throw new RangeError("viewport.plotHeight must be a finite non-negative number");
  }

  if (viewport.priceRange !== null) {
    if (
      !Number.isFinite(viewport.priceRange.min) ||
      !Number.isFinite(viewport.priceRange.max) ||
      viewport.priceRange.max < viewport.priceRange.min
    ) {
      throw new RangeError(
        "viewport.priceRange must have finite bounds with max >= min",
      );
    }
  }
}

function validateCrosshair(crosshair: CrosshairSnapshot): void {
  if (!Number.isFinite(crosshair.pixel.x) || !Number.isFinite(crosshair.pixel.y)) {
    throw new RangeError("crosshair.pixel must have finite coordinates");
  }
  if (!Number.isFinite(crosshair.timestamp) || !Number.isFinite(crosshair.price)) {
    throw new RangeError("crosshair.timestamp and price must be finite numbers");
  }
  if (
    crosshair.candleIndex !== null &&
    (!Number.isSafeInteger(crosshair.candleIndex) || crosshair.candleIndex < 0)
  ) {
    throw new RangeError("crosshair.candleIndex must be a non-negative integer or null");
  }
}

export function createChartCoreState(instanceId: string): ChartCoreState {
  if (instanceId.trim() === "") {
    throw new RangeError("instanceId must be a non-empty string");
  }

  return {
    instanceId,
    series: new Map<SeriesId, SeriesViewState>(),
    activeSeriesId: null,
    viewport: null,
    crosshair: null,
    interaction: "idle",
    revision: 0,
  };
}

function advance(state: ChartCoreState): number {
  return state.revision + 1;
}

export function setSeriesView(
  state: ChartCoreState,
  series: SeriesViewState,
): ChartCoreState {
  const next = new Map(state.series);
  next.set(series.descriptor.id, series);

  return {
    ...state,
    series: next,
    activeSeriesId: state.activeSeriesId ?? series.descriptor.id,
    revision: advance(state),
  };
}

export function removeSeriesView(
  state: ChartCoreState,
  seriesId: SeriesId,
): ChartCoreState {
  if (!state.series.has(seriesId)) {
    return state;
  }

  const next = new Map(state.series);
  next.delete(seriesId);

  return {
    ...state,
    series: next,
    activeSeriesId:
      state.activeSeriesId === seriesId
        ? (next.keys().next().value ?? null)
        : state.activeSeriesId,
    revision: advance(state),
  };
}

export function setViewport(
  state: ChartCoreState,
  viewport: ChartViewportState | null,
): ChartCoreState {
  if (viewport !== null) {
    validateViewport(viewport);
  }
  return { ...state, viewport, revision: advance(state) };
}

export function setCrosshair(
  state: ChartCoreState,
  crosshair: CrosshairSnapshot | null,
): ChartCoreState {
  if (crosshair !== null) {
    validateCrosshair(crosshair);
  }
  return { ...state, crosshair, revision: advance(state) };
}

export function setInteraction(
  state: ChartCoreState,
  interaction: InteractionMode,
): ChartCoreState {
  return { ...state, interaction, revision: advance(state) };
}
