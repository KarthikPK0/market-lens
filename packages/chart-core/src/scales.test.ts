import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle } from "@market-lens/shared";
import { createLinearScale } from "./linear-scale.ts";
import {
  computeAutoPriceRange,
  createPriceScale,
} from "./price-scale.ts";
import { createTimeScale } from "./time-scale.ts";
import {
  findNearestCandleIndex,
  findVisibleCandleRange,
} from "./visible-range.ts";
import { resolveCrosshair } from "./crosshair.ts";

const MINUTE = 60_000;

function candle(timestamp: number, low: number, high: number): Candle {
  return {
    symbol: "BTC/USD",
    timeframe: "1min",
    timestamp,
    open: low,
    high,
    low,
    close: high,
    volume: null,
    isFinal: true,
  };
}

test("linear scale maps and inverts deterministically", () => {
  const scale = createLinearScale(0, 10, 0, 100);
  assert.equal(scale.toRange(0), 0);
  assert.equal(scale.toRange(5), 50);
  assert.equal(scale.toRange(10), 100);
  assert.equal(scale.toDomain(25), 2.5);
  assert.equal(scale.degenerate, false);
});

test("zero-span linear domain maps to the range midpoint", () => {
  const scale = createLinearScale(42, 42, 0, 100);
  assert.equal(scale.degenerate, true);
  assert.equal(scale.toRange(42), 50);
  assert.equal(scale.toRange(1000), 50);
  assert.equal(scale.toDomain(0), 42);
  assert.equal(scale.toDomain(100), 42);
});

test("zero-span linear range inverts to the domain midpoint without NaN", () => {
  const scale = createLinearScale(10, 20, 50, 50);
  assert.equal(scale.degenerate, false);
  assert.equal(scale.degenerateRange, true);
  assert.equal(scale.toRange(15), 50);
  assert.equal(scale.toDomain(0), 15);
  assert.equal(scale.toDomain(50), 15);
  assert.equal(Number.isFinite(scale.toDomain(50)), true);
});

test("zero-width time scale keeps a finite inverse mapping", () => {
  const scale = createTimeScale({ from: 1_000, to: 1_000 }, 0);
  assert.equal(Number.isFinite(scale.toX(1_000)), true);
  assert.equal(Number.isFinite(scale.toTime(0)), true);
  assert.equal(scale.toTime(0), 1_000);
});

test("non-finite scale inputs fail loudly", () => {
  assert.throws(() => createLinearScale(0, 1, 0, Number.NaN), RangeError);
  assert.throws(() => createLinearScale(1, 0, 0, 100), RangeError);
  assert.throws(() => createTimeScale({ from: 0, to: 1 }, Number.NaN), RangeError);
  assert.throws(() => createTimeScale({ from: 0, to: 1 }, -1), RangeError);
  assert.throws(() => createPriceScale({ min: 0, max: 1 }, 0, Number.NaN), RangeError);
  assert.throws(() => createPriceScale({ min: 1, max: 0 }, 0, 100), RangeError);
});

test("price scale increases downward and inverts", () => {
  const scale = createPriceScale({ min: 100, max: 200 }, 0, 500);
  assert.equal(scale.toY(100), 500);
  assert.equal(scale.toY(200), 0);
  assert.equal(scale.toY(150), 250);
  assert.equal(scale.toPrice(250), 150);
});

test("auto price range pads only the display range", () => {
  const range = computeAutoPriceRange([
    candle(0, 90, 110),
    candle(MINUTE, 95, 100),
  ]);
  assert.ok(range !== null);
  assert.ok(Math.abs((range?.min ?? 0) - 88.4) < 1e-9);
  assert.ok(Math.abs((range?.max ?? 0) - 111.6) < 1e-9);
});

test("flat visible prices still produce a usable range", () => {
  const range = computeAutoPriceRange([candle(0, 100, 100)]);
  assert.ok(range !== null);
  assert.ok((range?.min ?? 0) < 100);
  assert.ok((range?.max ?? 0) > 100);
  assert.equal(computeAutoPriceRange([]), null);
});

test("time scale maps left-to-right and inverts", () => {
  const scale = createTimeScale({ from: 0, to: 120_000 }, 1200);
  assert.equal(scale.toX(0), 0);
  assert.equal(scale.toX(60_000), 600);
  assert.equal(scale.toX(120_000), 1200);
  assert.equal(scale.toTime(900), 90_000);
});

test("visible candle range uses binary search and includes an overlapping body", () => {
  const candles = [
    candle(0, 90, 110),
    candle(MINUTE, 90, 110),
    candle(2 * MINUTE, 90, 110),
    candle(3 * MINUTE, 90, 110),
  ];

  const overlapping = findVisibleCandleRange(
    candles,
    { from: 30_000, to: 150_000 },
    MINUTE,
  );
  assert.equal(overlapping.startIndex, 0);
  assert.equal(overlapping.endIndex, 3);
  assert.equal(overlapping.count, 3);

  const aligned = findVisibleCandleRange(
    candles,
    { from: MINUTE, to: 3 * MINUTE },
    MINUTE,
  );
  assert.equal(aligned.startIndex, 1);
  assert.equal(aligned.endIndex, 3);

  const empty = findVisibleCandleRange([], { from: 0, to: MINUTE }, MINUTE);
  assert.equal(empty.count, 0);
  assert.throws(
    () => findVisibleCandleRange([], { from: MINUTE, to: 0 }, MINUTE),
    RangeError,
  );
});

test("nearest candle selection uses bucket centres", () => {
  const candles = [
    candle(0, 90, 110),
    candle(MINUTE, 90, 110),
    candle(2 * MINUTE, 90, 110),
  ];

  assert.equal(findNearestCandleIndex(candles, 20_000, MINUTE), 0);
  assert.equal(findNearestCandleIndex(candles, 70_000, MINUTE), 1);
  assert.equal(findNearestCandleIndex([], 70_000, MINUTE), null);
});

test("crosshair resolution combines time, price and nearest candle", () => {
  const timeScale = createTimeScale({ from: 0, to: 120_000 }, 1200);
  const priceScale = createPriceScale({ min: 100, max: 200 }, 0, 400);
  const candles = [
    candle(0, 100, 120),
    candle(MINUTE, 110, 130),
    candle(2 * MINUTE, 120, 140),
  ];

  const resolution = resolveCrosshair(
    { x: 700, y: 300 },
    timeScale,
    priceScale,
    candles,
    MINUTE,
  );

  assert.ok(resolution !== null);
  assert.equal(resolution?.timestamp, 70_000);
  assert.equal(resolution?.price, 125);
  assert.equal(resolution?.candleIndex, 1);
  assert.equal(resolution?.candle?.timestamp, MINUTE);

  assert.equal(
    resolveCrosshair(
      { x: Number.NaN, y: 300 },
      timeScale,
      priceScale,
      candles,
      MINUTE,
    ),
    null,
  );
});
