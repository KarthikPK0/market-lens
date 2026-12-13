import type { TimeRange } from "@market-lens/shared";
import { createLinearScale } from "./linear-scale.ts";

export interface TimeScale {
  /** Half-open UTC millisecond range [from, to). */
  readonly visibleRange: TimeRange;
  readonly plotWidth: number;
  /** Maps UTC Unix milliseconds to logical CSS pixel X. */
  toX(timestamp: number): number;
  /** Maps logical CSS pixel X to UTC Unix milliseconds. */
  toTime(x: number): number;
}

/** Creates a left-to-right linear time scale over a half-open range. */
export function createTimeScale(
  visibleRange: TimeRange,
  plotWidth: number,
): TimeScale {
  if (!Number.isFinite(visibleRange.from) || !Number.isFinite(visibleRange.to)) {
    throw new RangeError("visibleRange bounds must be finite numbers");
  }
  if (visibleRange.to < visibleRange.from) {
    throw new RangeError("visibleRange.to must be greater than or equal to visibleRange.from");
  }
  if (!Number.isFinite(plotWidth) || plotWidth < 0) {
    throw new RangeError("plotWidth must be a finite non-negative number");
  }

  const scale = createLinearScale(
    visibleRange.from,
    visibleRange.to,
    0,
    plotWidth,
  );

  return {
    visibleRange,
    plotWidth,
    toX: (timestamp: number): number => scale.toRange(timestamp),
    toTime: (x: number): number => scale.toDomain(x),
  };
}
