import assert from "node:assert/strict";
import { test } from "node:test";
import { PriceCandleAggregator } from "./aggregation.ts";
import { InMemoryCandleStore } from "./candle-store.ts";

const BASE = 1_700_000_040_000;
const MINUTE = 60_000;

test("a rolled-over final candle is stored as final under a newer revision", () => {
  const aggregator = new PriceCandleAggregator({
    symbol: "BTC/USD",
    timeframe: "1min",
  });
  const store = new InMemoryCandleStore();

  const opened = aggregator.applyTick({
    symbol: "BTC/USD",
    price: 100,
    timestamp: BASE,
    receivedAt: BASE,
  });
  assert.equal(opened.status, "opened");
  assert.ok(opened.candle);

  const storedOpen = store.applyUpdate("BTC/USD", "1min", {
    candle: opened.candle,
    revision: opened.revision,
    eventTime: BASE,
    receivedAt: BASE,
  });
  assert.equal(storedOpen.status, "applied");
  assert.equal(storedOpen.candle?.isFinal, false);

  const rolled = aggregator.applyTick({
    symbol: "BTC/USD",
    price: 105,
    timestamp: BASE + MINUTE,
    receivedAt: BASE + MINUTE,
  });
  assert.equal(rolled.status, "rolled");
  assert.ok(rolled.finalized);
  assert.ok(rolled.finalizedRevision);
  assert.ok(rolled.finalizedRevision > opened.revision);

  const storedFinal = store.applyUpdate("BTC/USD", "1min", {
    candle: rolled.finalized,
    revision: rolled.finalizedRevision,
    eventTime: BASE + MINUTE,
    receivedAt: BASE + MINUTE,
  });

  assert.equal(storedFinal.status, "applied");
  assert.equal(storedFinal.candle?.isFinal, true);
  assert.ok(storedFinal.revision);
  assert.equal(storedFinal.revision, rolled.finalizedRevision);
  assert.ok(storedFinal.revision > opened.revision);

  const storedCandles = store.getCandles("BTC/USD", "1min");
  const finalCandle = storedCandles[0];
  assert.ok(finalCandle);
  assert.equal(finalCandle.timestamp, BASE);
  assert.equal(finalCandle.isFinal, true);
  assert.equal(store.getCandleCount("BTC/USD", "1min"), 1);
});
