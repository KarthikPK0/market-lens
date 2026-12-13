import type { Candle } from "./candle.ts";
import type { IntegritySnapshot } from "./market-events.ts";
import type { Timeframe } from "./timeframe.ts";

/**
 * Provisional REST history contract for the demo backend.
 * Not implemented yet; see docs/data-contracts.md.
 */
export interface HistoryRequest {
  readonly symbol: string;
  readonly timeframe: Timeframe;
  /** UTC Unix ms, inclusive. */
  readonly start: number;
  /** UTC Unix ms, exclusive. */
  readonly end: number;
}

export interface HistoryResponse {
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly candles: readonly Candle[];
  readonly streamId: string;
  /** Highest backend sequence reflected by this snapshot. */
  readonly throughSequence: number;
  readonly integrity: IntegritySnapshot | null;
}

export interface ApiErrorResponse {
  readonly error: string;
  readonly message: string;
}
