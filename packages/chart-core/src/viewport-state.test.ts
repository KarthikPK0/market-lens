import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle, SeriesDescriptor } from "@market-lens/shared";
import {
  createCandleViewportLimits,
  DEFAULT_TIME_VIEWPORT_LIMITS,
  panTimeViewport,
  zoomTimeViewport,
} from "./viewport.ts";
import {
  createChartCoreState,
  removeSeriesView,
  setCrosshair,
  setInteraction,
  setSeriesView,
  setViewport,
} from "./state.ts";

const BASE = 1_700_000_040_000;

const descriptor: SeriesDescriptor = {
  id: "series-1",
  symbol: "BTC/USD",
  timeframe: "1min",
  kind: "candles",
};

const sampleCandle: Candle = {
  symbol: "BTC/USD",
  timeframe: "1min",
  timestamp: BASE,
  open: 100,
  high: 105,
  low: 95,
  close: 102,
  volume: null,
  isFinal: true,
};

test("candle viewport limits convert visible-bar bounds into time spans", () => {
  assert.deepEqual(createCandleViewportLimits(60_000, 8, 5_000), {
    minSpanMs: 480_000,
    maxSpanMs: 300_000_000,
  });
  assert.throws(() => createCandleViewportLimits(0), RangeError);
  assert.throws(() => createCandleViewportLimits(60_000, 10, 9), RangeError);
});

test("panning shifts the viewport by the proportional pixel distance", () => {
  const panned = panTimeViewport({ from: 0, to: 100_000 }, 100, 1000);
  assert.equal(panned.from, -10_000);
  assert.equal(panned.to, 90_000);
});

test("zooming keeps the anchor time fixed", () => {
  const before = { from: 0, to: 1_000_000 };
  const anchorPixel = 250;
  const anchorTime = before.from + (anchorPixel / 1000) * 1_000_000;

  const zoomed = zoomTimeViewport(before, anchorPixel, 1000, 0.5);
  const anchorAfter =
    zoomed.from + (anchorPixel / 1000) * (zoomed.to - zoomed.from);

  assert.ok(Math.abs(anchorAfter - anchorTime) < 1e-9);
  assert.equal(zoomed.to - zoomed.from, 500_000);
});

test("zoom limits clamp the span", () => {
  const viewport = { from: 0, to: DEFAULT_TIME_VIEWPORT_LIMITS.minSpanMs };
  const zoomed = zoomTimeViewport(viewport, 500, 1000, 0.001);
  assert.equal(
    zoomed.to - zoomed.from,
    DEFAULT_TIME_VIEWPORT_LIMITS.minSpanMs,
  );
});

test("invalid viewport geometry fails loudly", () => {
  assert.throws(() => panTimeViewport({ from: 10, to: 0 }, 0, 100), RangeError);
  assert.throws(() => panTimeViewport({ from: 0, to: 100 }, 0, 0), RangeError);
  assert.throws(
    () => zoomTimeViewport({ from: 0, to: 100 }, 0, 100, 0),
    RangeError,
  );
  assert.throws(
    () =>
      zoomTimeViewport({ from: 0, to: 100 }, 0, 100, 1, {
        minSpanMs: 10,
        maxSpanMs: 5,
      }),
    RangeError,
  );
});

test("default viewport limits are frozen and cannot be mutated in place", () => {
  assert.equal(Object.isFrozen(DEFAULT_TIME_VIEWPORT_LIMITS), true);
  const limits = DEFAULT_TIME_VIEWPORT_LIMITS as { minSpanMs: number };
  assert.throws(() => {
    limits.minSpanMs = 0;
  }, TypeError);
  assert.equal(DEFAULT_TIME_VIEWPORT_LIMITS.minSpanMs, 60_000);
});

test("state rejects invalid viewport dimensions and ranges", () => {
  const state = createChartCoreState("instance-guard");

  assert.throws(
    () =>
      setViewport(state, {
        timeRange: { from: Number.NaN, to: 60_000 },
        priceRange: null,
        plotWidth: 800,
        plotHeight: 400,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      setViewport(state, {
        timeRange: { from: 0, to: 60_000 },
        priceRange: null,
        plotWidth: -1,
        plotHeight: 400,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      setViewport(state, {
        timeRange: { from: 0, to: 60_000 },
        priceRange: null,
        plotWidth: 800,
        plotHeight: Number.POSITIVE_INFINITY,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      setViewport(state, {
        timeRange: { from: 0, to: 60_000 },
        priceRange: { min: 110, max: 90 },
        plotWidth: 800,
        plotHeight: 400,
      }),
    RangeError,
  );

  assert.throws(
    () =>
      setCrosshair(state, {
        pixel: { x: Number.NaN, y: 10 },
        timestamp: BASE,
        price: 100,
        candle: sampleCandle,
        candleIndex: 0,
        seriesId: descriptor.id,
      }),
    RangeError,
  );
  assert.throws(
    () =>
      setCrosshair(state, {
        pixel: { x: 10, y: 10 },
        timestamp: BASE,
        price: 100,
        candle: sampleCandle,
        candleIndex: -1,
        seriesId: descriptor.id,
      }),
    RangeError,
  );

  const cleared = setViewport(state, null);
  assert.equal(cleared.viewport, null);
});

test("chart state updates are immutable and isolated", () => {
  const initial = createChartCoreState("instance-1");
  assert.equal(initial.activeSeriesId, null);

  const withSeries = setSeriesView(initial, {
    descriptor,
    candles: [sampleCandle],
  });
  assert.equal(withSeries.activeSeriesId, descriptor.id);
  assert.equal(initial.series.size, 0);
  assert.equal(withSeries.series.size, 1);

  const withViewportState = setViewport(withSeries, {
    timeRange: { from: 0, to: 60_000 },
    priceRange: { min: 90, max: 110 },
    plotWidth: 800,
    plotHeight: 400,
  });
  assert.equal(withSeries.viewport, null);
  assert.equal(withViewportState.viewport?.plotWidth, 800);

  const withCrosshair = setCrosshair(withViewportState, {
    pixel: { x: 10, y: 20 },
    timestamp: BASE,
    price: 102,
    candle: sampleCandle,
    candleIndex: 0,
    seriesId: descriptor.id,
  });
  assert.equal(withCrosshair.crosshair?.candleIndex, 0);

  const withInteraction = setInteraction(withCrosshair, "panning");
  assert.equal(withInteraction.interaction, "panning");
  assert.equal(withInteraction.revision, 4);
});

test("removing the active series selects the next available series", () => {
  const first = setSeriesView(createChartCoreState("instance-2"), {
    descriptor,
    candles: [sampleCandle],
  });
  const secondDescriptor: SeriesDescriptor = {
    ...descriptor,
    id: "series-2",
  };
  const second = setSeriesView(first, {
    descriptor: secondDescriptor,
    candles: [sampleCandle],
  });

  const removed = removeSeriesView(second, descriptor.id);
  assert.equal(removed.activeSeriesId, secondDescriptor.id);
  assert.equal(removed.series.size, 1);

  const removedLast = removeSeriesView(removed, secondDescriptor.id);
  assert.equal(removedLast.activeSeriesId, null);
});
