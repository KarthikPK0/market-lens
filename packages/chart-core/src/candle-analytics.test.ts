import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle } from "@market-lens/shared";
import {
  calculateAtr14,
  calculateCandleAnalytics,
  calculateTrueRange,
} from "./candle-analytics.ts";

const MINUTE = 60_000;

function candle(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
): Candle {
  return {
    symbol: "BTC/USD",
    timeframe: "1min",
    timestamp: index * MINUTE,
    open,
    high,
    low,
    close,
    volume: null,
    isFinal: true,
  };
}

test("bullish candle analytics calculate body and both wicks", () => {
  const metrics = calculateCandleAnalytics([candle(0, 10, 18, 8, 15)], 0);
  assert.equal(metrics.bodySize, 5);
  assert.equal(metrics.upperWick, 3);
  assert.equal(metrics.lowerWick, 2);
  assert.equal(metrics.totalRange, 10);
  assert.equal(metrics.bodyToRangePercent, 50);
  assert.equal(metrics.atr14, null);
  assert.equal(metrics.atrNormalizedRange, null);
});

test("bearish candle analytics use open and close extrema for wicks", () => {
  const metrics = calculateCandleAnalytics([candle(0, 18, 20, 7, 10)], 0);
  assert.equal(metrics.bodySize, 8);
  assert.equal(metrics.upperWick, 2);
  assert.equal(metrics.lowerWick, 3);
  assert.equal(metrics.totalRange, 13);
  assert.equal(metrics.bodyToRangePercent, (8 / 13) * 100);
});

test("zero-range candle avoids division by zero", () => {
  const flat = candle(0, 12, 12, 12, 12);
  const metrics = calculateCandleAnalytics([flat], 0);
  assert.equal(metrics.bodySize, 0);
  assert.equal(metrics.upperWick, 0);
  assert.equal(metrics.lowerWick, 0);
  assert.equal(metrics.totalRange, 0);
  assert.equal(metrics.bodyToRangePercent, null);
  assert.equal(metrics.atrNormalizedRange, null);
});

test("invalid OHLC returns unavailable metrics and true range", () => {
  const invalid = candle(0, 11, 10, 9, 10);
  const metrics = calculateCandleAnalytics([invalid], 0);
  assert.deepEqual(metrics, {
    bodySize: null,
    upperWick: null,
    lowerWick: null,
    totalRange: null,
    bodyToRangePercent: null,
    atr14: null,
    atrNormalizedRange: null,
  });
  assert.equal(calculateTrueRange(invalid), null);
});

test("ATR(14) is unavailable until fourteen valid true ranges exist", () => {
  const history = Array.from({ length: 13 }, (_, index) => candle(index, 0, 2, 0, 1));
  assert.equal(calculateAtr14(history, history.length - 1), null);
});

test("ATR(14) seeds with the arithmetic mean of the first fourteen true ranges", () => {
  const history = Array.from({ length: 14 }, (_, index) => candle(index, 0, index + 1, 0, 0));
  assert.equal(calculateAtr14(history, 13), 7.5);
  assert.equal(calculateCandleAnalytics(history, 13).atrNormalizedRange, 14 / 7.5);
});

test("ATR(14) applies Wilder smoothing after its seed", () => {
  const history = Array.from({ length: 14 }, (_, index) => candle(index, 0, index + 1, 0, 0));
  history.push(candle(14, 0, 16, 0, 0));
  assert.equal(calculateAtr14(history, 14), (7.5 * 13 + 16) / 14);
});

test("missing candles are skipped without synthesizing values", () => {
  const history: (Candle | null)[] = Array.from({ length: 7 }, (_, index) => candle(index, 10, 12, 10, 11));
  history.push(null);
  history.push(...Array.from({ length: 7 }, (_, index) => candle(index + 8, 10, 12, 10, 11)));
  assert.equal(calculateAtr14(history, 14), 2);
  assert.equal(history.filter((item) => item !== null).length, 14);
});

test("true range includes gaps from the previous close", () => {
  assert.equal(calculateTrueRange(candle(1, 12, 15, 11, 14), 8), 7);
});
