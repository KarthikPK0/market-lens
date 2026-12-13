export {
  candleIntervalMs,
  validateCandle,
  validateCandleList,
} from "./candle-validation.ts";
export type {
  CandleListValidation,
  CandleValidationOptions,
  ExpectedSeriesIdentity,
} from "./candle-validation.ts";

export { normalizeHistory } from "./normalization.ts";
export type { NormalizedHistory } from "./normalization.ts";

export { SequenceTracker } from "./sequencing.ts";
export type {
  SequenceDecision,
  SequenceDisposition,
} from "./sequencing.ts";

export { PriceCandleAggregator } from "./aggregation.ts";
export type {
  AggregationResult,
  AggregationStatus,
  CandleMutation,
  FinalizedCandle,
  PriceAggregatorOptions,
  PriceTick,
} from "./aggregation.ts";

export { reconcileHistoryWithLive } from "./reconciliation.ts";
export type {
  CandleConflict,
  ReconciliationOptions,
  ReconciliationResult,
  SeriesIdentity,
} from "./reconciliation.ts";

export { InMemoryCandleStore } from "./candle-store.ts";
export type { InMemoryCandleStoreOptions } from "./candle-store.ts";
export type {
  CandleStore,
  StoreHistoryResult,
  StoreHistoryStatus,
  StoreUpdateResult,
  StoreUpdateStatus,
} from "./storage.ts";

export { IntegrityTracker } from "./integrity.ts";
