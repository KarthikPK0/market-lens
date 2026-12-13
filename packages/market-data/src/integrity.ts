import type { IntegrityGap, IntegritySnapshot } from "@market-lens/shared";

/**
 * Accumulates measured feed-quality counters for one backend stream/symbol.
 * Every value is reported as observed; nothing is estimated.
 */
export class IntegrityTracker {
  private duplicateEventCount = 0;
  private outOfOrderAppliedCount = 0;
  private outOfOrderRejectedCount = 0;
  private missingSequenceEventCount = 0;
  private gapList: IntegrityGap[] = [];
  private lastObservedSequence: number | null = null;
  private lastReconciledTimestamp: number | null = null;

  recordDuplicateEvent(count = 1): void {
    this.assertNonNegativeInteger(count, "count");
    this.duplicateEventCount += count;
  }

  recordOutOfOrderEvent(applied: boolean): void {
    if (applied) {
      this.outOfOrderAppliedCount += 1;
    } else {
      this.outOfOrderRejectedCount += 1;
    }
  }

  /** Records an observed sequence gap. Bounds are inclusive. */
  recordSequenceGap(fromSequence: number, toSequence: number): void {
    this.assertNonNegativeInteger(fromSequence, "fromSequence");
    this.assertNonNegativeInteger(toSequence, "toSequence");
    if (toSequence < fromSequence) {
      throw new RangeError("toSequence must be greater than or equal to fromSequence");
    }

    const missing = toSequence - fromSequence + 1;
    this.missingSequenceEventCount += missing;
    this.gapList.push({ fromSequence, toSequence });
  }

  setLastSequence(sequence: number): void {
    this.assertNonNegativeInteger(sequence, "sequence");
    this.lastObservedSequence = sequence;
  }

  markReconciled(timestamp: number): void {
    if (!Number.isFinite(timestamp)) {
      throw new RangeError("timestamp must be finite");
    }
    this.lastReconciledTimestamp = timestamp;
  }

  snapshot(symbol: string): IntegritySnapshot {
    return {
      symbol,
      duplicateEvents: this.duplicateEventCount,
      outOfOrderApplied: this.outOfOrderAppliedCount,
      outOfOrderRejected: this.outOfOrderRejectedCount,
      missingSequenceEvents: this.missingSequenceEventCount,
      gaps: [...this.gapList],
      lastSequence: this.lastObservedSequence,
      lastReconciledAt: this.lastReconciledTimestamp,
    };
  }

  reset(): void {
    this.duplicateEventCount = 0;
    this.outOfOrderAppliedCount = 0;
    this.outOfOrderRejectedCount = 0;
    this.missingSequenceEventCount = 0;
    this.gapList = [];
    this.lastObservedSequence = null;
    this.lastReconciledTimestamp = null;
  }

  private assertNonNegativeInteger(value: number, field: string): void {
    if (!Number.isInteger(value) || value < 0) {
      throw new RangeError(`${field} must be a non-negative integer`);
    }
  }
}
