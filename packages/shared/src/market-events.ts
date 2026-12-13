import type { Candle } from "./candle.ts";
import { isTimeframe } from "./timeframe.ts";
import type { Timeframe } from "./timeframe.ts";

export type FeedConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "stale"
  | "disconnected";

/** "unknown" is intentional: the feed does not always prove session state. */
export type MarketSessionState = "pre-market" | "open" | "closed" | "unknown";

export interface MarketStatus {
  readonly symbol: string;
  readonly feed: FeedConnectionState;
  readonly session: MarketSessionState;
  /** Backend clock at the time the status was produced, UTC Unix ms. */
  readonly serverTime: number;
  readonly lastEventAt: number | null;
  readonly note?: string;
}

/**
 * A sequence gap observed on a backend stream.
 * `fromSequence` and `toSequence` are inclusive missing-sequence bounds.
 */
export interface IntegrityGap {
  readonly fromSequence: number;
  readonly toSequence: number;
}

/**
 * Measured data-quality state. Counters are cumulative for the life of the
 * backend stream and are never inferred or estimated by the client.
 */
export interface IntegritySnapshot {
  readonly symbol: string;
  readonly duplicateEvents: number;
  readonly outOfOrderApplied: number;
  readonly outOfOrderRejected: number;
  /** Total number of individual sequence numbers observed as missing. */
  readonly missingSequenceEvents: number;
  readonly gaps: readonly IntegrityGap[];
  readonly lastSequence: number | null;
  readonly lastReconciledAt: number | null;
}

/**
 * Common transport envelope for canonical backend events.
 *
 * `streamId` identifies an independent ordered stream. `sequence` is
 * monotonically increasing within that stream and is the authority for
 * detecting gaps. `eventTime` is market/provider time; `receivedAt` is the
 * backend's receive time. They are never interchangeable.
 */
export interface MarketEventBase {
  readonly streamId: string;
  readonly sequence: number;
  readonly symbol: string;
  /** Market event time in UTC Unix milliseconds (provider time). */
  readonly eventTime: number;
  /** Backend receive time in UTC Unix milliseconds. */
  readonly receivedAt: number;
}

export interface CandleUpdateEvent extends MarketEventBase {
  readonly type: "candle.update";
  readonly timeframe: Timeframe;
  /** Monotonically increasing per candle bucket, not per stream. */
  readonly revision: number;
  readonly candle: Candle;
}

export interface CandleFinalEvent extends MarketEventBase {
  readonly type: "candle.final";
  readonly timeframe: Timeframe;
  readonly revision: number;
  readonly candle: Candle;
}

export interface MarketStatusEvent extends MarketEventBase {
  readonly type: "market.status";
  readonly status: MarketStatus;
}

export interface IntegrityUpdateEvent extends MarketEventBase {
  readonly type: "integrity.update";
  readonly integrity: IntegritySnapshot;
}

export type MarketEvent =
  | CandleUpdateEvent
  | CandleFinalEvent
  | MarketStatusEvent
  | IntegrityUpdateEvent;

export type MarketEventType = MarketEvent["type"];

const MARKET_EVENT_TYPES: ReadonlySet<string> = new Set<MarketEventType>([
  "candle.update",
  "candle.final",
  "market.status",
  "integrity.update",
]);

const FEED_CONNECTION_STATES: ReadonlySet<string> = new Set<FeedConnectionState>([
  "connecting",
  "connected",
  "reconnecting",
  "stale",
  "disconnected",
]);

const MARKET_SESSION_STATES: ReadonlySet<string> = new Set<MarketSessionState>([
  "pre-market",
  "open",
  "closed",
  "unknown",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isPositiveSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

/**
 * Structural candle check only. OHLC invariants and bucket alignment remain
 * the market-data package's responsibility so the shared contract package
 * stays free of processing policy.
 */
function isCandlePayload(
  value: unknown,
  eventSymbol: string,
  eventTimeframe: Timeframe,
): value is Candle {
  if (!isRecord(value)) {
    return false;
  }

  const volume = value["volume"];

  return (
    value["symbol"] === eventSymbol &&
    value["timeframe"] === eventTimeframe &&
    isNonNegativeSafeInteger(value["timestamp"]) &&
    isFiniteNumber(value["open"]) &&
    isFiniteNumber(value["high"]) &&
    isFiniteNumber(value["low"]) &&
    isFiniteNumber(value["close"]) &&
    (volume === null || (isFiniteNumber(volume) && volume >= 0)) &&
    typeof value["isFinal"] === "boolean"
  );
}

function isMarketStatusPayload(value: unknown, eventSymbol: string): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const feed = value["feed"];
  const session = value["session"];
  const lastEventAt = value["lastEventAt"];
  const note = value["note"];

  return (
    value["symbol"] === eventSymbol &&
    typeof feed === "string" &&
    FEED_CONNECTION_STATES.has(feed) &&
    typeof session === "string" &&
    MARKET_SESSION_STATES.has(session) &&
    isFiniteNumber(value["serverTime"]) &&
    (lastEventAt === null || isFiniteNumber(lastEventAt)) &&
    (note === undefined || typeof note === "string")
  );
}

function isIntegritySnapshotPayload(
  value: unknown,
  eventSymbol: string,
): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const gaps = value["gaps"];
  const lastSequence = value["lastSequence"];
  const lastReconciledAt = value["lastReconciledAt"];

  if (
    !(
      value["symbol"] === eventSymbol &&
      isNonNegativeSafeInteger(value["duplicateEvents"]) &&
      isNonNegativeSafeInteger(value["outOfOrderApplied"]) &&
      isNonNegativeSafeInteger(value["outOfOrderRejected"]) &&
      isNonNegativeSafeInteger(value["missingSequenceEvents"]) &&
      Array.isArray(gaps) &&
      (lastSequence === null || isNonNegativeSafeInteger(lastSequence)) &&
      (lastReconciledAt === null || isFiniteNumber(lastReconciledAt))
    )
  ) {
    return false;
  }

  return gaps.every((gap) => {
    return (
      isRecord(gap) &&
      isNonNegativeSafeInteger(gap["fromSequence"]) &&
      isNonNegativeSafeInteger(gap["toSequence"]) &&
      gap["toSequence"] >= gap["fromSequence"]
    );
  });
}

/**
 * Transport-level guard for the canonical event envelope and payload shape.
 *
 * It rejects missing or structurally invalid payloads so malformed messages do
 * not enter the market-data pipeline. Candle OHLC invariants and bucket
 * alignment are then validated by `@market-lens/market-data`.
 */
export function isMarketEvent(value: unknown): value is MarketEvent {
  if (!isRecord(value)) {
    return false;
  }

  const type = value["type"];
  const streamId = value["streamId"];
  const symbol = value["symbol"];

  if (
    typeof type !== "string" ||
    !MARKET_EVENT_TYPES.has(type) ||
    typeof streamId !== "string" ||
    streamId.trim() === "" ||
    typeof symbol !== "string" ||
    symbol.trim() === "" ||
    !isNonNegativeSafeInteger(value["sequence"]) ||
    !isFiniteNumber(value["eventTime"]) ||
    !isFiniteNumber(value["receivedAt"])
  ) {
    return false;
  }

  switch (type) {
    case "candle.update":
    case "candle.final": {
      const timeframe = value["timeframe"];
      return (
        typeof timeframe === "string" &&
        isTimeframe(timeframe) &&
        isPositiveSafeInteger(value["revision"]) &&
        isCandlePayload(value["candle"], symbol, timeframe)
      );
    }
    case "market.status":
      return isMarketStatusPayload(value["status"], symbol);
    case "integrity.update":
      return isIntegritySnapshotPayload(value["integrity"], symbol);
    default:
      return false;
  }
}
