export interface LinearScale {
  readonly domainMin: number;
  readonly domainMax: number;
  readonly rangeMin: number;
  readonly rangeMax: number;
  /** True when the domain has zero span and maps to the range midpoint. */
  readonly degenerate: boolean;
  /** True when the range has zero span; inverse mapping returns the domain midpoint. */
  readonly degenerateRange: boolean;
  toRange(value: number): number;
  toDomain(position: number): number;
}

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
}

/**
 * Deterministic linear mapping with an explicit, invertible domain and range.
 *
 * A zero-span domain maps every value to the middle of the range instead of
 * dividing by zero. This is important for flat price windows while a candle is
 * opening.
 */
export function createLinearScale(
  domainMin: number,
  domainMax: number,
  rangeMin: number,
  rangeMax: number,
): LinearScale {
  assertFinite(domainMin, "domainMin");
  assertFinite(domainMax, "domainMax");
  assertFinite(rangeMin, "rangeMin");
  assertFinite(rangeMax, "rangeMax");

  if (domainMax < domainMin) {
    throw new RangeError("domainMax must be greater than or equal to domainMin");
  }

  const domainSpan = domainMax - domainMin;
  const rangeSpan = rangeMax - rangeMin;
  const degenerate = domainSpan === 0;
  const degenerateRange = rangeSpan === 0;
  const rangeMidpoint = rangeMin + rangeSpan / 2;
  const domainMidpoint = domainMin + domainSpan / 2;

  return {
    domainMin,
    domainMax,
    rangeMin,
    rangeMax,
    degenerate,
    degenerateRange,
    toRange(value: number): number {
      assertFinite(value, "value");
      if (degenerate) {
        return rangeMidpoint;
      }
      return rangeMin + ((value - domainMin) / domainSpan) * rangeSpan;
    },
    toDomain(position: number): number {
      assertFinite(position, "position");
      if (degenerateRange) {
        return domainMidpoint;
      }
      if (degenerate) {
        return domainMin;
      }
      return domainMin + ((position - rangeMin) / rangeSpan) * domainSpan;
    },
  };
}
