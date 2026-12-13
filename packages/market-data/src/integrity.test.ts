import assert from "node:assert/strict";
import { test } from "node:test";
import { IntegrityTracker } from "./integrity.ts";

test("integrity counters report measured values and gaps", () => {
  const tracker = new IntegrityTracker();
  tracker.recordDuplicateEvent();
  tracker.recordDuplicateEvent(2);
  tracker.recordOutOfOrderEvent(true);
  tracker.recordOutOfOrderEvent(false);
  tracker.recordSequenceGap(4, 6);
  tracker.setLastSequence(10);
  tracker.markReconciled(1_700_000_000_000);

  const snapshot = tracker.snapshot("BTC/USD");
  assert.equal(snapshot.duplicateEvents, 3);
  assert.equal(snapshot.outOfOrderApplied, 1);
  assert.equal(snapshot.outOfOrderRejected, 1);
  assert.equal(snapshot.missingSequenceEvents, 3);
  assert.deepEqual(snapshot.gaps, [{ fromSequence: 4, toSequence: 6 }]);
  assert.equal(snapshot.lastSequence, 10);
  assert.equal(snapshot.lastReconciledAt, 1_700_000_000_000);
});

test("snapshot gaps are a copy", () => {
  const tracker = new IntegrityTracker();
  tracker.recordSequenceGap(1, 2);
  const snapshot = tracker.snapshot("BTC/USD");
  (snapshot.gaps as { fromSequence: number; toSequence: number }[]).push({
    fromSequence: 9,
    toSequence: 9,
  });

  assert.equal(tracker.snapshot("BTC/USD").gaps.length, 1);
});

test("reset clears every counter", () => {
  const tracker = new IntegrityTracker();
  tracker.recordDuplicateEvent();
  tracker.recordOutOfOrderEvent(true);
  tracker.recordSequenceGap(1, 1);
  tracker.setLastSequence(2);
  tracker.markReconciled(1);
  tracker.reset();

  assert.deepEqual(tracker.snapshot("BTC/USD"), {
    symbol: "BTC/USD",
    duplicateEvents: 0,
    outOfOrderApplied: 0,
    outOfOrderRejected: 0,
    missingSequenceEvents: 0,
    gaps: [],
    lastSequence: null,
    lastReconciledAt: null,
  });
});

test("invalid integrity inputs throw", () => {
  const tracker = new IntegrityTracker();
  assert.throws(() => tracker.recordSequenceGap(3, 2), RangeError);
  assert.throws(() => tracker.recordSequenceGap(-1, 1), RangeError);
  assert.throws(() => tracker.recordDuplicateEvent(-1), RangeError);
  assert.throws(() => tracker.setLastSequence(1.5), RangeError);
});
