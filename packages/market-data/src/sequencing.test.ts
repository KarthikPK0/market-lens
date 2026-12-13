import assert from "node:assert/strict";
import { test } from "node:test";
import { SequenceTracker } from "./sequencing.ts";

test("sequence tracker accepts ordered events", () => {
  const tracker = new SequenceTracker();

  const first = tracker.accept(1);
  assert.equal(first.disposition, "applied");
  assert.equal(first.missingEvents, 0);

  const second = tracker.accept(2);
  assert.equal(second.disposition, "applied");
  assert.equal(tracker.lastSequence, 2);
});

test("sequence tracker distinguishes duplicates and stale events", () => {
  const tracker = new SequenceTracker();
  tracker.accept(10);

  assert.equal(tracker.accept(10).disposition, "duplicate");
  assert.equal(tracker.accept(9).disposition, "out-of-order");
  assert.equal(tracker.lastSequence, 10);
});

test("sequence tracker reports missing events without inventing data", () => {
  const tracker = new SequenceTracker();
  tracker.accept(2);

  const decision = tracker.accept(5);
  assert.equal(decision.disposition, "gap");
  assert.equal(decision.missingEvents, 2);
  assert.equal(decision.previousSequence, 2);
  assert.equal(tracker.lastSequence, 5);
});

test("invalid sequence numbers are rejected", () => {
  const tracker = new SequenceTracker();
  assert.throws(() => tracker.accept(-1), RangeError);
  assert.throws(() => tracker.accept(1.5), RangeError);
});

test("reset forgets stream position", () => {
  const tracker = new SequenceTracker();
  tracker.accept(4);
  tracker.reset();
  assert.equal(tracker.lastSequence, null);
  assert.equal(tracker.accept(1).disposition, "applied");
});
