import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TIMEFRAMES,
  TIMEFRAME_MS,
  alignToBucket,
  isTimeframe,
  timeframeToMilliseconds,
} from "./timeframe.ts";
import { candleKey } from "./candle.ts";
import { isMarketEvent } from "./market-events.ts";

test("supported timeframes are exactly the documented set", () => {
  assert.deepEqual(TIMEFRAMES, [
    "1min",
    "5min",
    "15min",
    "1h",
    "4h",
    "1day",
  ]);
  assert.equal(isTimeframe("1min"), true);
  assert.equal(isTimeframe("1day"), true);
  assert.equal(isTimeframe("1m"), false);
  assert.equal(isTimeframe(60), false);
});

test("timeframe intervals are mapped in milliseconds", () => {
  assert.equal(timeframeToMilliseconds("1min"), 60_000);
  assert.equal(timeframeToMilliseconds("5min"), 300_000);
  assert.equal(timeframeToMilliseconds("15min"), 900_000);
  assert.equal(timeframeToMilliseconds("1h"), 3_600_000);
  assert.equal(timeframeToMilliseconds("4h"), 14_400_000);
  assert.equal(timeframeToMilliseconds("1day"), 86_400_000);
});

test("timeframe constants are frozen at runtime", () => {
  assert.equal(Object.isFrozen(TIMEFRAMES), true);
  assert.equal(Object.isFrozen(TIMEFRAME_MS), true);

  assert.throws(() => {
    (TIMEFRAMES as unknown as string[]).push("2min");
  }, TypeError);
  assert.throws(() => {
    (TIMEFRAME_MS as unknown as Record<string, number>)["1min"] = 1;
  }, TypeError);
  assert.equal(TIMEFRAME_MS["1min"], 60_000);
  assert.deepEqual(TIMEFRAMES, [
    "1min",
    "5min",
    "15min",
    "1h",
    "4h",
    "1day",
  ]);
});

test("bucket alignment is UTC epoch based", () => {
  assert.equal(alignToBucket(86_400_000, "1day"), 86_400_000);
  assert.equal(alignToBucket(86_400_000 + 1, "1day"), 86_400_000);
  assert.equal(alignToBucket(3_599_999, "1h"), 3_600_000 - 3_600_000);
  assert.equal(alignToBucket(1_700_000_099_999, "5min"), 1_700_000_100_000 - 300_000);
  assert.throws(() => alignToBucket(Number.NaN, "1min"), RangeError);
});

test("candle keys separate symbols and timeframes", () => {
  const base = {
    symbol: "BTC/USD",
    timeframe: "1min" as const,
    timestamp: 1_700_000_040_000,
  };
  assert.equal(candleKey(base), candleKey({ ...base }));
  assert.notEqual(candleKey(base), candleKey({ ...base, timeframe: "5min" }));
  assert.notEqual(candleKey(base), candleKey({ ...base, symbol: "ETH/USD" }));
});

test("market event guard accepts canonical events and rejects malformed payloads", () => {
  const valid = {
    type: "candle.update",
    streamId: "stream-1",
    sequence: 1,
    symbol: "BTC/USD",
    timeframe: "1min",
    eventTime: 1_700_000_040_000,
    receivedAt: 1_700_000_040_100,
    revision: 3,
    candle: {
      symbol: "BTC/USD",
      timeframe: "1min",
      timestamp: 1_700_000_040_000,
      open: 100,
      high: 105,
      low: 95,
      close: 102,
      volume: null,
      isFinal: false,
    },
  };

  assert.equal(isMarketEvent(valid), true);
  assert.equal(isMarketEvent({ ...valid, sequence: 1.5 }), false);
  assert.equal(isMarketEvent({ ...valid, sequence: -1 }), false);
  assert.equal(isMarketEvent({ ...valid, type: "order.update" }), false);
  assert.equal(isMarketEvent({ ...valid, candle: undefined }), false);
  assert.equal(isMarketEvent({ ...valid, revision: 0 }), false);
  assert.equal(
    isMarketEvent({ ...valid, candle: { ...valid.candle, symbol: "ETH/USD" } }),
    false,
  );
  assert.equal(isMarketEvent(null), false);
  assert.equal(isMarketEvent("candle.update"), false);

  const statusEvent = {
    type: "market.status",
    streamId: "stream-1",
    sequence: 2,
    symbol: "BTC/USD",
    eventTime: 1_700_000_040_000,
    receivedAt: 1_700_000_040_100,
    status: {
      symbol: "BTC/USD",
      feed: "connected",
      session: "unknown",
      serverTime: 1_700_000_040_100,
      lastEventAt: null,
    },
  };
  assert.equal(isMarketEvent(statusEvent), true);
  assert.equal(
    isMarketEvent({ ...statusEvent, status: { ...statusEvent.status, feed: "invalid" } }),
    false,
  );

  const integrityEvent = {
    type: "integrity.update",
    streamId: "stream-1",
    sequence: 3,
    symbol: "BTC/USD",
    eventTime: 1_700_000_040_000,
    receivedAt: 1_700_000_040_100,
    integrity: {
      symbol: "BTC/USD",
      duplicateEvents: 0,
      outOfOrderApplied: 0,
      outOfOrderRejected: 0,
      missingSequenceEvents: 0,
      gaps: [],
      lastSequence: null,
      lastReconciledAt: null,
    },
  };
  assert.equal(isMarketEvent(integrityEvent), true);
  assert.equal(
    isMarketEvent({
      ...integrityEvent,
      integrity: { ...integrityEvent.integrity, gaps: [{ fromSequence: 3, toSequence: 2 }] },
    }),
    false,
  );
});
