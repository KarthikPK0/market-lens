import assert from "node:assert/strict";
import { test } from "node:test";
import { PriceCandleAggregator } from "./aggregation.ts";

const BASE = 1_700_000_040_000;
const MINUTE = 60_000;

function aggregator(): PriceCandleAggregator {
  return new PriceCandleAggregator({ symbol: "BTC/USD", timeframe: "1min" });
}

test("first tick opens a candle at the UTC bucket start", () => {
  const aggregatorUnderTest = aggregator();
  const result = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE + 1_234,
    receivedAt: BASE + 1_300,
  });

  assert.equal(result.status, "opened");
  assert.equal(result.candle?.timestamp, BASE);
  assert.equal(result.candle?.open, 100);
  assert.equal(result.candle?.high, 100);
  assert.equal(result.candle?.low, 100);
  assert.equal(result.candle?.close, 100);
  assert.equal(result.candle?.volume, null);
  assert.equal(result.candle?.isFinal, false);
  assert.equal(result.revision, 1);
});

test("same-bucket ticks update high, low and close and increment revision", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });

  const higher = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 110,
    timestamp: BASE + 1_000,
    receivedAt: BASE + 1_100,
  });
  assert.equal(higher.status, "updated");
  assert.equal(higher.candle?.high, 110);
  assert.equal(higher.candle?.close, 110);
  assert.equal(higher.revision, 2);

  const lower = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 90,
    timestamp: BASE + 2_000,
    receivedAt: BASE + 2_100,
  });
  assert.equal(lower.candle?.low, 90);
  assert.equal(lower.revision, 3);
});

test("repeated prices remain valid events and advance the revision", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });
  const repeated = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE + 1_000,
    receivedAt: BASE + 1_100,
  });

  assert.equal(repeated.status, "updated");
  assert.equal(repeated.revision, 2);
  assert.equal(repeated.candle?.volume, null);
});

test("rolling into a new bucket finalizes the prior candle without volume", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });

  const rolled = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 105,
    timestamp: BASE + MINUTE,
    receivedAt: BASE + MINUTE,
  });

  assert.equal(rolled.status, "rolled");
  assert.equal(rolled.finalized?.timestamp, BASE);
  assert.equal(rolled.finalized?.isFinal, true);
  assert.equal(rolled.finalized?.volume, null);
  assert.equal(rolled.finalizedRevision, 2);
  assert.equal(rolled.candle?.timestamp, BASE + MINUTE);
  assert.equal(rolled.candle?.open, 105);
  assert.equal(rolled.revision, 1);
  assert.equal(rolled.missingBuckets, 0);
});

test("missing buckets are counted, never fabricated", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });

  const rolled = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 105,
    timestamp: BASE + 3 * MINUTE,
    receivedAt: BASE + 3 * MINUTE,
  });

  assert.equal(rolled.missingBuckets, 2);
  assert.equal(aggregatorUnderTest.missingBucketCount, 2);
  assert.equal(rolled.finalized?.timestamp, BASE);
  assert.equal(rolled.candle?.timestamp, BASE + 3 * MINUTE);
});

test("late ticks are rejected without rewriting the closed bucket", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 105,
    timestamp: BASE + MINUTE,
    receivedAt: BASE + MINUTE,
  });
  const currentBefore = aggregatorUnderTest.getCurrent();

  const late = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 80,
    timestamp: BASE + 30_000,
    receivedAt: BASE + MINUTE + 1,
  });

  assert.equal(late.status, "late");
  assert.deepEqual(aggregatorUnderTest.getCurrent(), currentBefore);
  assert.equal(aggregatorUnderTest.lateTickCount, 1);
});

test("explicit finalization marks the current candle final and clears it", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });

  const finalized = aggregatorUnderTest.finalize(BASE + MINUTE);
  assert.equal(finalized?.candle.isFinal, true);
  assert.equal(finalized?.revision, 2);
  assert.equal(aggregatorUnderTest.getCurrent(), null);
  assert.equal(aggregatorUnderTest.finalize(BASE + 2 * MINUTE), null);
  assert.equal(aggregatorUnderTest.prematureFinalizeAttemptCount, 0);
});

test("premature finalization is rejected and leaves the bucket open", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });

  const premature = aggregatorUnderTest.finalize(BASE + MINUTE - 1);
  assert.equal(premature, null);
  assert.equal(aggregatorUnderTest.getCurrent()?.isFinal, false);
  assert.equal(aggregatorUnderTest.currentCandleRevision, 1);
  assert.equal(aggregatorUnderTest.prematureFinalizeAttemptCount, 1);

  assert.throws(() => aggregatorUnderTest.finalize(Number.NaN), RangeError);
});

test("a finalized bucket is not reopened by a late tick", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });
  aggregatorUnderTest.finalize(BASE + MINUTE);

  const late = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 80,
    timestamp: BASE + 30_000,
    receivedAt: BASE + MINUTE + 1,
  });

  assert.equal(late.status, "late");
  assert.equal(late.candle, null);
  assert.equal(aggregatorUnderTest.getCurrent(), null);
  assert.equal(aggregatorUnderTest.lateTickCount, 1);

  const nextBucket = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 101,
    timestamp: BASE + MINUTE,
    receivedAt: BASE + MINUTE + 2,
  });
  assert.equal(nextBucket.status, "opened");
  assert.equal(nextBucket.candle?.timestamp, BASE + MINUTE);
});

test("gaps after explicit finalization are still measured", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });
  aggregatorUnderTest.finalize(BASE + MINUTE);

  const reopened = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 104,
    timestamp: BASE + 3 * MINUTE,
    receivedAt: BASE + 3 * MINUTE,
  });

  assert.equal(reopened.status, "opened");
  assert.equal(reopened.missingBuckets, 2);
  assert.equal(aggregatorUnderTest.missingBucketCount, 2);
});

test("an older tick inside the current bucket cannot move the close backwards", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE + 2_000,
    receivedAt: BASE + 2_000,
  });

  const older = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 80,
    timestamp: BASE + 1_000,
    receivedAt: BASE + 3_000,
  });

  assert.equal(older.status, "late");
  assert.equal(older.candle?.close, 100);
  assert.equal(older.revision, 1);
  assert.equal(aggregatorUnderTest.lateTickCount, 1);
  assert.equal(aggregatorUnderTest.acceptedTickCount, 1);
});

test("equal timestamps with different prices preserve arrival order", () => {
  const aggregatorUnderTest = aggregator();
  aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE + 5_000,
    receivedAt: BASE + 5_000,
  });

  const second = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: 104,
    timestamp: BASE + 5_000,
    receivedAt: BASE + 5_100,
  });

  assert.equal(second.status, "updated");
  assert.equal(second.candle?.open, 100);
  assert.equal(second.candle?.high, 104);
  assert.equal(second.candle?.low, 100);
  assert.equal(second.candle?.close, 104);
  assert.equal(second.revision, 2);
  assert.equal(aggregatorUnderTest.acceptedTickCount, 2);
  assert.equal(aggregatorUnderTest.lateTickCount, 0);
});

test("invalid ticks do not change aggregation state", () => {
  const aggregatorUnderTest = aggregator();

  const wrongSymbol = aggregatorUnderTest.applyTick({
    symbol: "ETH/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });
  assert.equal(wrongSymbol.status, "invalid");
  assert.equal(aggregatorUnderTest.getCurrent(), null);

  const badPrice = aggregatorUnderTest.applyTick({
    symbol: "BTC/USD",
    price: Number.NaN,
    timestamp: BASE,
    receivedAt: BASE,
  });
  assert.equal(badPrice.status, "invalid");
  assert.equal(aggregatorUnderTest.getCurrent(), null);
});
