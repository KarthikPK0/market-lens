import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle } from "@market-lens/shared";
import { validateCandle, validateCandleList } from "./candle-validation.ts";
import { normalizeHistory } from "./normalization.ts";

const BASE_TIMESTAMP = 1_700_000_040_000;

function makeCandle(overrides: Partial<Candle> = {}): Candle {
  return {
    symbol: "BTC/USD",
    timeframe: "1min",
    timestamp: BASE_TIMESTAMP,
    open: 100,
    high: 105,
    low: 95,
    close: 102,
    volume: null,
    isFinal: true,
    ...overrides,
  };
}

test("valid candle passes validation", () => {
  const result = validateCandle(makeCandle());
  assert.equal(result.valid, true);
  assert.deepEqual(result.issues, []);
});

test("repeated prices are valid data, not duplicates", () => {
  const result = validateCandle(
    makeCandle({ open: 100, high: 100, low: 100, close: 100 }),
  );
  assert.equal(result.valid, true);
});

test("OHLC invariants reject high below low and body outside range", () => {
  const highBelowLow = validateCandle(makeCandle({ high: 90, low: 95 }));
  assert.equal(highBelowLow.valid, false);
  assert.ok(highBelowLow.issues.some((issue) => issue.code === "ohlc-high-below-low"));

  const openOutside = validateCandle(makeCandle({ open: 200 }));
  assert.equal(openOutside.valid, false);
  assert.ok(
    openOutside.issues.some((issue) => issue.code === "ohlc-open-outside-range"),
  );

  const closeOutside = validateCandle(makeCandle({ close: 1 }));
  assert.equal(closeOutside.valid, false);
  assert.ok(
    closeOutside.issues.some((issue) => issue.code === "ohlc-close-outside-range"),
  );
});

test("timestamps must be aligned to their timeframe bucket", () => {
  const result = validateCandle(makeCandle({ timestamp: BASE_TIMESTAMP + 1 }));
  assert.equal(result.valid, false);
  assert.ok(
    result.issues.some((issue) => issue.code === "timestamp-not-bucket-aligned"),
  );
});

test("volume may be null but must be non-negative when present", () => {
  assert.equal(validateCandle(makeCandle({ volume: null })).valid, true);
  assert.equal(validateCandle(makeCandle({ volume: 0 })).valid, true);

  const negative = validateCandle(makeCandle({ volume: -1 }));
  assert.equal(negative.valid, false);
  assert.ok(negative.issues.some((issue) => issue.code === "volume-invalid"));
});

test("NaN prices are rejected instead of silently plotted", () => {
  const result = validateCandle(makeCandle({ close: Number.NaN }));
  assert.equal(result.valid, false);
});

test("series identity mismatches are reported per candle", () => {
  const result = validateCandleList(
    [
      makeCandle(),
      makeCandle({ timestamp: BASE_TIMESTAMP + 60_000, symbol: "ETH/USD" }),
    ],
    { symbol: "BTC/USD", timeframe: "1min" },
  );

  assert.equal(result.valid, false);
  assert.deepEqual(result.invalidIndexes, [1]);
  assert.ok(result.issues.some((issue) => issue.code === "symbol-mismatch"));
});

test("finality is checked against a supplied clock", () => {
  const tooEarly = validateCandle(makeCandle({ isFinal: true }), {
    now: BASE_TIMESTAMP + 30_000,
  });
  assert.equal(tooEarly.valid, false);
  assert.ok(
    tooEarly.issues.some((issue) => issue.code === "finality-premature"),
  );

  const afterClose = validateCandle(makeCandle({ isFinal: true }), {
    now: BASE_TIMESTAMP + 60_000,
  });
  assert.equal(afterClose.valid, true);

  const openCandle = validateCandle(makeCandle({ isFinal: false }), {
    now: BASE_TIMESTAMP + 30_000,
  });
  assert.equal(openCandle.valid, true);

  assert.throws(
    () => validateCandle(makeCandle(), { now: Number.NaN }),
    RangeError,
  );
});

test("normalization sorts without mutating and reports duplicate timestamps", () => {
  const later = makeCandle({ timestamp: BASE_TIMESTAMP + 60_000 });
  const earlier = makeCandle({ timestamp: BASE_TIMESTAMP, close: 101 });
  const duplicate = makeCandle({ timestamp: BASE_TIMESTAMP, close: 103 });
  const input = [later, earlier, duplicate];

  const normalized = normalizeHistory(input);

  assert.equal(normalized.candles[0], earlier);
  assert.equal(normalized.candles[1], duplicate);
  assert.equal(normalized.candles[2], later);
  assert.deepEqual(normalized.duplicateTimestamps, [BASE_TIMESTAMP]);
  assert.deepEqual(input, [later, earlier, duplicate]);
});
