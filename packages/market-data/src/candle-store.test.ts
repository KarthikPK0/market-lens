import assert from "node:assert/strict";
import { test } from "node:test";
import type { Candle, LiveCandleUpdate } from "@market-lens/shared";
import { InMemoryCandleStore } from "./candle-store.ts";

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

function live(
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

test("valid history is stored sorted and returned as a defensive copy", () => {
  const store = new InMemoryCandleStore();
  const later = candle(BASE + MINUTE);
  const earlier = candle(BASE);

  const result = store.setHistory("BTC/USD", "1min", [later, earlier]);
  assert.equal(result.status, "accepted");
  assert.equal(result.count, 2);

  const candles = store.getCandles("BTC/USD", "1min");
  assert.deepEqual(
    candles.map((item) => item.timestamp),
    [BASE, BASE + MINUTE],
  );

  const mutableCopy = candles as Candle[];
  mutableCopy.push(candle(BASE + 2 * MINUTE));
  assert.equal(store.getCandleCount("BTC/USD", "1min"), 2);
});

test("invalid or duplicate history never replaces valid stored history", () => {
  const store = new InMemoryCandleStore();
  store.setHistory("BTC/USD", "1min", [candle(BASE)]);

  const duplicate = store.setHistory("BTC/USD", "1min", [
    candle(BASE, { close: 101 }),
    candle(BASE, { close: 103 }),
  ]);
  assert.equal(duplicate.status, "rejected");
  assert.ok(duplicate.issues.some((issue) => issue.code === "duplicate-timestamp"));
  assert.equal(store.getCandles("BTC/USD", "1min")[0]?.close, 102);

  const invalid = store.setHistory("BTC/USD", "1min", [
    candle(BASE + MINUTE, { high: 90, low: 95 }),
  ]);
  assert.equal(invalid.status, "rejected");
  assert.equal(store.getCandleCount("BTC/USD", "1min"), 1);
});

test("history with the wrong series identity is rejected", () => {
  const store = new InMemoryCandleStore();
  const result = store.setHistory("BTC/USD", "1min", [
    candle(BASE, { timeframe: "5min", timestamp: BASE - (BASE % 300_000) }),
  ]);

  assert.equal(result.status, "rejected");
  assert.ok(result.issues.some((issue) => issue.code === "timeframe-mismatch"));
});

test("live updates insert, replace non-final candles and preserve volume", () => {
  const store = new InMemoryCandleStore();
  store.setHistory("BTC/USD", "1min", [
    candle(BASE, { isFinal: true }),
    candle(BASE + 2 * MINUTE, { isFinal: true }),
  ]);

  const inserted = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE + MINUTE, { isFinal: false }), 1),
  );
  assert.equal(inserted.status, "applied");
  assert.deepEqual(
    store.getCandles("BTC/USD", "1min").map((item) => item.timestamp),
    [BASE, BASE + MINUTE, BASE + 2 * MINUTE],
  );

  const knownVolume = store.setHistory("BTC/USD", "1min", [
    candle(BASE, { isFinal: false, volume: 7.5 }),
  ]);
  assert.equal(knownVolume.status, "accepted");

  const updated = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: false, close: 104, volume: null }), 3),
  );
  assert.equal(updated.status, "applied");
  assert.equal(updated.candle?.close, 104);
  assert.equal(updated.candle?.volume, 7.5);
});

test("revision gates duplicate and stale updates", () => {
  const store = new InMemoryCandleStore();
  store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: false }), 2),
  );

  assert.equal(
    store.applyUpdate(
      "BTC/USD",
      "1min",
      live(candle(BASE, { isFinal: false, close: 103 }), 2),
    ).status,
    "duplicate",
  );
  assert.equal(
    store.applyUpdate(
      "BTC/USD",
      "1min",
      live(candle(BASE, { isFinal: false, close: 104 }), 1),
    ).status,
    "stale",
  );
  assert.equal(store.getCandles("BTC/USD", "1min")[0]?.close, 102);
});

test("final history is protected from open and conflicting final updates", () => {
  const store = new InMemoryCandleStore();
  store.setHistory("BTC/USD", "1min", [candle(BASE)]);

  const openOverlap = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: false, close: 100 }), 1),
  );
  assert.equal(openOverlap.status, "history-protected");
  assert.equal(store.getCandles("BTC/USD", "1min")[0]?.close, 102);

  const conflict = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { close: 90, low: 89 }), 2),
  );
  assert.equal(conflict.status, "conflict");
  assert.ok(conflict.issues.some((issue) => issue.code === "final-candle-conflict"));
  assert.equal(store.getCandles("BTC/USD", "1min")[0]?.close, 102);

  const identical = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE), 3),
  );
  assert.equal(identical.status, "history-protected");
});

test("invalid updates are rejected without mutating storage", () => {
  const store = new InMemoryCandleStore();

  const wrongSymbol = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { symbol: "ETH/USD" }), 1),
  );
  assert.equal(wrongSymbol.status, "invalid");
  assert.equal(store.hasSeries("BTC/USD", "1min"), false);

  const badRevision = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE), 0),
  );
  assert.equal(badRevision.status, "invalid");
  assert.equal(store.hasSeries("BTC/USD", "1min"), false);
});

test("open candle revisions are inspectable", () => {
  const store = new InMemoryCandleStore();
  store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: false }), 4),
  );

  assert.equal(store.getOpenCandleRevision("BTC/USD", "1min", BASE), 4);
  assert.equal(store.getOpenCandleRevision("BTC/USD", "1min", BASE + MINUTE), null);

  store.clearSeries("BTC/USD", "1min");
  assert.equal(store.getCandleCount("BTC/USD", "1min"), 0);
});

test("final history volume conflicts are reported instead of hidden", () => {
  const store = new InMemoryCandleStore();
  store.setHistory("BTC/USD", "1min", [candle(BASE, { volume: 10 })]);

  const result = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { volume: 20 }), 2),
  );

  assert.equal(result.status, "conflict");
  assert.ok(
    result.issues.some((issue) => issue.code === "final-candle-volume-conflict"),
  );
  assert.equal(store.getCandles("BTC/USD", "1min")[0]?.volume, 10);
});

test("volume conflicts require two known volumes; null means unavailable", () => {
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
    const store = new InMemoryCandleStore();
    store.setHistory("BTC/USD", "1min", [
      candle(BASE, { volume: scenario.historyVolume }),
    ]);

    const result = store.applyUpdate(
      "BTC/USD",
      "1min",
      live(candle(BASE, { volume: scenario.liveVolume }), 2),
    );

    if (scenario.conflicts) {
      assert.equal(result.status, "conflict", scenario.name);
      assert.ok(
        result.issues.some(
          (issue) => issue.code === "final-candle-volume-conflict",
        ),
        scenario.name,
      );
    } else {
      assert.equal(result.status, "history-protected", scenario.name);
      assert.equal(result.issues.length, 0, scenario.name);
    }

    // Historical volume is authoritative: it is neither erased nor invented.
    assert.equal(
      store.getCandles("BTC/USD", "1min")[0]?.volume,
      scenario.historyVolume,
      scenario.name,
    );
  }
});

test("a higher revision with an older event time is reported as out-of-order", () => {
  const store = new InMemoryCandleStore();

  const first = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: false }), 2, {
      eventTime: BASE + 2 * MINUTE,
    }),
  );
  assert.equal(first.outOfOrderApplied, false);

  const second = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: false, close: 103 }), 3, {
      eventTime: BASE + MINUTE,
    }),
  );
  assert.equal(second.status, "applied");
  assert.equal(second.outOfOrderApplied, true);
  assert.equal(store.getCandles("BTC/USD", "1min")[0]?.close, 103);
});

test("an optional store clock rejects premature final candles", () => {
  let now = BASE + 30_000;
  const store = new InMemoryCandleStore({ now: () => now });

  const rejected = store.setHistory("BTC/USD", "1min", [candle(BASE)]);
  assert.equal(rejected.status, "rejected");
  assert.ok(
    rejected.issues.some((issue) => issue.code === "finality-premature"),
  );
  assert.equal(store.hasSeries("BTC/USD", "1min"), false);

  const accepted = store.setHistory("BTC/USD", "1min", [
    candle(BASE, { isFinal: false }),
  ]);
  assert.equal(accepted.status, "accepted");

  const premature = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: true, close: 104 }), 2),
  );
  assert.equal(premature.status, "invalid");
  assert.ok(
    premature.issues.some((issue) => issue.code === "finality-premature"),
  );

  now = BASE + MINUTE;
  const final = store.applyUpdate(
    "BTC/USD",
    "1min",
    live(candle(BASE, { isFinal: true, close: 104 }), 3),
  );
  assert.equal(final.status, "applied");
  assert.equal(final.candle?.isFinal, true);
});
