import type { TimeRange } from "@market-lens/shared";

export type TimeViewport = TimeRange;

export interface TimeViewportLimits {
  readonly minSpanMs: number;
  readonly maxSpanMs: number;
}

export const DEFAULT_TIME_VIEWPORT_LIMITS: TimeViewportLimits = Object.freeze({
  minSpanMs: 60_000,
  maxSpanMs: 20 * 365 * 24 * 60 * 60_000,
});

/** Converts visible-bar limits into time-span limits for a fixed timeframe. */
export function createCandleViewportLimits(
  candleIntervalMs: number,
  minVisibleCandles = 8,
  maxVisibleCandles = 5_000,
): TimeViewportLimits {
  if (!Number.isFinite(candleIntervalMs) || candleIntervalMs <= 0) {
    throw new RangeError("candleIntervalMs must be a finite positive number");
  }
  if (!Number.isSafeInteger(minVisibleCandles) || minVisibleCandles < 1) {
    throw new RangeError("minVisibleCandles must be a positive safe integer");
  }
  if (!Number.isSafeInteger(maxVisibleCandles) || maxVisibleCandles < minVisibleCandles) {
    throw new RangeError("maxVisibleCandles must be a safe integer no smaller than minVisibleCandles");
  }
  return {
    minSpanMs: candleIntervalMs * minVisibleCandles,
    maxSpanMs: candleIntervalMs * maxVisibleCandles,
  };
}

function validateViewport(viewport: TimeViewport): void {
  if (!Number.isFinite(viewport.from) || !Number.isFinite(viewport.to)) {
    throw new RangeError("viewport bounds must be finite numbers");
  }
  if (viewport.to < viewport.from) {
    throw new RangeError("viewport.to must be greater than or equal to viewport.from");
  }
}

function resolveLimits(
  limits: TimeViewportLimits | undefined,
): TimeViewportLimits {
  const resolved = limits ?? DEFAULT_TIME_VIEWPORT_LIMITS;
  if (
    !Number.isFinite(resolved.minSpanMs) ||
    !Number.isFinite(resolved.maxSpanMs) ||
    resolved.minSpanMs <= 0 ||
    resolved.maxSpanMs < resolved.minSpanMs
  ) {
    throw new RangeError("viewport limits are invalid");
  }
  return resolved;
}

/**
 * Pans the time viewport by a logical pixel delta.
 * A positive delta (drag right) reveals earlier time.
 */
export function panTimeViewport(
  viewport: TimeViewport,
  deltaPixels: number,
  plotWidth: number,
): TimeViewport {
  validateViewport(viewport);
  if (!Number.isFinite(deltaPixels)) {
    throw new RangeError("deltaPixels must be finite");
  }
  if (!Number.isFinite(plotWidth) || plotWidth <= 0) {
    throw new RangeError("plotWidth must be a finite positive number");
  }

  const span = viewport.to - viewport.from;
  const shift = (deltaPixels / plotWidth) * span;

  return {
    from: viewport.from - shift,
    to: viewport.to - shift,
  };
}

/**
 * Zooms around the time under `anchorPixel`, keeping that anchor fixed.
 * `factor` > 1 zooms out; 0 < factor < 1 zooms in.
 */
export function zoomTimeViewport(
  viewport: TimeViewport,
  anchorPixel: number,
  plotWidth: number,
  factor: number,
  limits?: TimeViewportLimits,
): TimeViewport {
  validateViewport(viewport);
  if (!Number.isFinite(anchorPixel)) {
    throw new RangeError("anchorPixel must be finite");
  }
  if (!Number.isFinite(plotWidth) || plotWidth <= 0) {
    throw new RangeError("plotWidth must be a finite positive number");
  }
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new RangeError("factor must be a finite positive number");
  }

  const resolvedLimits = resolveLimits(limits);
  const span = viewport.to - viewport.from;
  const anchorRatio = Math.min(1, Math.max(0, anchorPixel / plotWidth));
  const anchorTime = viewport.from + anchorRatio * span;
  const newSpan = Math.min(
    resolvedLimits.maxSpanMs,
    Math.max(resolvedLimits.minSpanMs, span * factor),
  );

  const from = anchorTime - anchorRatio * newSpan;

  return {
    from,
    to: from + newSpan,
  };
}
