import type {
  Candle,
  LiveCandleUpdate,
  Timeframe,
  ValidationIssue,
} from "@market-lens/shared";

export type StoreHistoryStatus = "accepted" | "rejected";

export interface StoreHistoryResult {
  readonly status: StoreHistoryStatus;
  readonly count: number;
  readonly issues: readonly ValidationIssue[];
}

export type StoreUpdateStatus =
  | "applied"
  | "duplicate"
  | "stale"
  | "history-protected"
  | "conflict"
  | "invalid";

export interface StoreUpdateResult {
  readonly status: StoreUpdateStatus;
  /** Resulting candle for the bucket, or null when the update was invalid. */
  readonly candle: Candle | null;
  /** Revision accepted for the bucket, or null when nothing was stored. */
  readonly revision: number | null;
  /**
   * True when a higher candle revision was applied even though its eventTime
   * was older than an eventTime previously observed for the same bucket.
   */
  readonly outOfOrderApplied: boolean;
  readonly issues: readonly ValidationIssue[];
}

/**
 * Storage boundary for canonical candles.
 *
 * Implementations own their internal arrays. Reads must not expose mutable
 * internal structure. The in-memory implementation is the MVP; a future backend
 * adapter can implement the same surface without changing chart consumers.
 */
export interface CandleStore {
  setHistory(
    symbol: string,
    timeframe: Timeframe,
    candles: readonly Candle[],
  ): StoreHistoryResult;
  applyUpdate(
    symbol: string,
    timeframe: Timeframe,
    update: LiveCandleUpdate,
  ): StoreUpdateResult;
  getCandles(symbol: string, timeframe: Timeframe): readonly Candle[];
  getCandleCount(symbol: string, timeframe: Timeframe): number;
  hasSeries(symbol: string, timeframe: Timeframe): boolean;
  getOpenCandleRevision(
    symbol: string,
    timeframe: Timeframe,
    timestamp: number,
  ): number | null;
  clearSeries(symbol: string, timeframe: Timeframe): void;
  clearAll(): void;
}
