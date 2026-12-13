/**
 * Supported chart timeframes.
 *
 * These identifiers are part of the public contract. Provider-specific
 * interval names (for example Twelve Data's "1min") must be mapped at the
 * provider adapter boundary, never leaked into the chart engine.
 */
export type Timeframe = "1min" | "5min" | "15min" | "1h" | "4h" | "1day";

export const TIMEFRAMES = Object.freeze([
  "1min",
  "5min",
  "15min",
  "1h",
  "4h",
  "1day",
] as const satisfies readonly Timeframe[]);

export const TIMEFRAME_MS: Readonly<Record<Timeframe, number>> = Object.freeze({
  "1min": 60_000,
  "5min": 5 * 60_000,
  "15min": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1day": 24 * 60 * 60_000,
});

export function isTimeframe(value: unknown): value is Timeframe {
  return (
    typeof value === "string" &&
    (TIMEFRAMES as readonly string[]).includes(value)
  );
}

export function timeframeToMilliseconds(timeframe: Timeframe): number {
  return TIMEFRAME_MS[timeframe];
}

/**
 * Aligns a UTC Unix millisecond timestamp to the start of its timeframe bucket.
 *
 * Buckets are aligned to the UTC epoch. Daily candles therefore start at UTC
 * midnight. Exchange-local session boundaries are metadata, not an implicit
 * part of this function; see docs/data-contracts.md.
 */
export function alignToBucket(
  timestampMs: number,
  timeframe: Timeframe,
): number {
  if (!Number.isFinite(timestampMs)) {
    throw new RangeError("timestampMs must be a finite number");
  }

  const interval = timeframeToMilliseconds(timeframe);
  return Math.floor(timestampMs / interval) * interval;
}
