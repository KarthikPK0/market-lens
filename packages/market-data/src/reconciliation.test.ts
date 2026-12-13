import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle, LiveCandleUpdate } from "@market-lens/shared";
import { reconcileHistoryWithLive } from "./reconciliation.ts";

const BASE = 1_700_000_040_000;
const MINUTE = 60_000;

function candle(timestamp: number, overrides: Partial<Candle> = {}): Candle {
  return {
    symbol: "BTC/USD",
    timeframe: "1min",
    timestamp,
    open: 100,
    high: 105,
    low: 95,
    close: 102,
    volume: null,
    isFinal: true,
    ...overrides,
  };
}

function update(
  incoming: Candle,
  revision: number,
  overrides: Partial<LiveCandleUpdate> = {},
): LiveCandleUpdate {
  return {
    candle: incoming,
    revision,
    eventTime: incoming.timestamp + 60_000,
    receivedAt: incoming.timestamp + 60_100,
    ...overrides,
  };
}

test("non-final history advances and new live buckets append", () => {
  const history = [
    candle(BASE, { isFinal: true }),
    candle(BASE + MINUTE, { isFinal: false, close: 103 }),
  ];
  const result = reconcileHistoryWithLive(history, [
    update(candle(BASE + MINUTE, { isFinal: true, close: 104, high: 106 }), 2),
    update(candle(BASE + 2 * MINUTE, { isFinal: false }), 1),
  ]);

  assert.equal(result.candles.length, 3);
  assert.equal(result.appliedLive, 2);
  assert.equal(result.retainedHistory, 0);
  assert.equal(result.candles[1]?.close, 104);
  assert.equal(result.candles[1]?.isFinal, true);
  assert.equal(result.candles[2]?.timestamp, BASE + 2 * MINUTE);
});

test("conflicting final history is retained and reported", () => {
  const historyCandle = candle(BASE);
  const conflicting = candle(BASE, { close: 99, low: 94 });
  const result = reconcileHistoryWithLive([historyCandle], [
    update(conflicting, 5),
  ]);

  assert.equal(result.candles[0], historyCandle);
  assert.equal(result.retainedHistory, 1);
  assert.equal(result.appliedLive, 0);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0]?.reason, "final-candles-differ");
});

test("final history is not replaced by an open overlapping update", () => {
  const historyCandle = candle(BASE);
  const result = reconcileHistoryWithLive([historyCandle], [
    update(candle(BASE, { isFinal: false, close: 100 }), 3),
  ]);

  assert.equal(result.candles[0], historyCandle);
  assert.equal(result.retainedHistory, 1);
  assert.equal(result.conflicts.length, 0);
});

test("historical volume is preserved when a live update has no volume", () => {
  const history = [candle(BASE, { isFinal: false, volume: 12.5 })];
  const result = reconcileHistoryWithLive(history, [
    update(candle(BASE, { isFinal: false, close: 108, volume: null }), 2),
  ]);

  assert.equal(result.candles[0]?.close, 108);
  assert.equal(result.candles[0]?.volume, 12.5);
});

test("highest revision wins per bucket; equal revisions keep the first", () => {
  const result = reconcileHistoryWithLive([], [
    update(candle(BASE, { isFinal: false, close: 101 }), 2),
    update(candle(BASE, { isFinal: false, close: 103 }), 4),
    update(candle(BASE, { isFinal: false, close: 104 }), 4),
  ]);

  assert.equal(result.candles.length, 1);
  assert.equal(result.candles[0]?.close, 103);
});

test("gaps remain gaps rather than synthetic candles", () => {
  const result = reconcileHistoryWithLive(
    [candle(BASE)],
    [update(candle(BASE + 3 * MINUTE), 1)],
  );

  assert.deepEqual(
    result.candles.map((item) => item.timestamp),
    [BASE, BASE + 3 * MINUTE],
  );
});

test("duplicate history timestamps are rejected instead of silently resolved", () => {
  assert.throws(
    () => reconcileHistoryWithLive([candle(BASE), candle(BASE)], []),
    RangeError,
  );
});

test("final history volume conflicts are reported separately from OHLC", () => {
  const historyCandle = candle(BASE, { volume: 10 });
  const liveCandle = candle(BASE, { volume: 20 });
  const result = reconcileHistoryWithLive([historyCandle], [
    update(liveCandle, 2),
  ]);

  assert.equal(result.candles[0], historyCandle);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0]?.reason, "final-volume-differs");
});

test("reconciliation treats null volume as unavailable, not conflicting", () => {
  const scenarios: ReadonlyArray<{
    readonly name: string;
    readonly historyVolume: number | null;
    readonly liveVolume: number | null;
    readonly conflicts: boolean;
  }> = [
    {
      name: "known history with unavailable live volume",
      historyVolume: 10,
      liveVolume: null,
      conflicts: false,
    },
    {
      name: "known history with a different known live volume",
      historyVolume: 10,
      liveVolume: 20,
      conflicts: true,
    },
    {
      name: "both volumes unavailable",
      historyVolume: null,
      liveVolume: null,
      conflicts: false,
    },
    {
      name: "unavailable history with a known live volume",
      historyVolume: null,
      liveVolume: 20,
      conflicts: false,
    },
  ];

  for (const scenario of scenarios) {
    const historyCandle = candle(BASE, { volume: scenario.historyVolume });
    const liveCandle = candle(BASE, { volume: scenario.liveVolume });
    const result = reconcileHistoryWithLive([historyCandle], [
      update(liveCandle, 2),
    ]);

    assert.equal(result.candles[0], historyCandle, scenario.name);
    assert.equal(result.retainedHistory, 1, scenario.name);
    assert.equal(
      result.candles[0]?.volume,
      scenario.historyVolume,
      scenario.name,
    );

    if (scenario.conflicts) {
      assert.equal(result.conflicts.length, 1, scenario.name);
      assert.equal(
        result.conflicts[0]?.reason,
        "final-volume-differs",
        scenario.name,
      );
    } else {
      assert.equal(result.conflicts.length, 0, scenario.name);
    }
  }
});

test("cross-symbol and cross-timeframe data are reported, not merged", () => {
  const result = reconcileHistoryWithLive([candle(BASE)], [
    update(candle(BASE + MINUTE, { symbol: "ETH/USD" }), 1),
    update(candle(BASE + 2 * MINUTE, { timeframe: "5min" }), 1),
    update(candle(BASE + 3 * MINUTE), 1),
  ]);

  assert.deepEqual(
    result.candles.map((item) => item.timestamp),
    [BASE, BASE + 3 * MINUTE],
  );
  assert.equal(result.appliedLive, 1);
  assert.equal(result.issues.length, 2);
  assert.ok(result.issues.some((issue) => issue.code === "symbol-mismatch"));
  assert.ok(result.issues.some((issue) => issue.code === "timeframe-mismatch"));
});

test("explicit series identity filters mismatched history as well", () => {
  const result = reconcileHistoryWithLive(
    [
      candle(BASE),
      candle(BASE + MINUTE, { symbol: "ETH/USD" }),
      candle(BASE + 2 * MINUTE, { timeframe: "5min" }),
    ],
    [],
    { expectedSeries: { symbol: "BTC/USD", timeframe: "1min" } },
  );

  assert.deepEqual(
    result.candles.map((item) => item.timestamp),
    [BASE],
  );
  assert.equal(result.issues.length, 2);
});
