export type SequenceDisposition =
  | "applied"
  | "gap"
  | "duplicate"
  | "out-of-order";

export interface SequenceDecision {
  readonly sequence: number;
  readonly previousSequence: number | null;
  readonly disposition: SequenceDisposition;
  /** Count of sequence numbers missing before this accepted event. */
  readonly missingEvents: number;
}

/**
 * Detects duplicate, stale and missing events on one ordered backend stream.
 *
 * Sequence numbers are transport-level. They do not replace candle revisions:
 * a stale transport event may still carry a newer valid candle revision.
 */
export class SequenceTracker {
  private lastAcceptedSequence: number | null = null;

  accept(sequence: number): SequenceDecision {
    if (!Number.isInteger(sequence) || sequence < 0) {
      throw new RangeError("sequence must be a non-negative integer");
    }

    const previousSequence = this.lastAcceptedSequence;

    if (previousSequence === null) {
      this.lastAcceptedSequence = sequence;
      return {
        sequence,
        previousSequence,
        disposition: "applied",
        missingEvents: 0,
      };
    }

    if (sequence === previousSequence) {
      return {
        sequence,
        previousSequence,
        disposition: "duplicate",
        missingEvents: 0,
      };
    }

    if (sequence < previousSequence) {
      return {
        sequence,
        previousSequence,
        disposition: "out-of-order",
        missingEvents: 0,
      };
    }

    const missingEvents = sequence - previousSequence - 1;
    this.lastAcceptedSequence = sequence;

    return {
      sequence,
      previousSequence,
      disposition: missingEvents > 0 ? "gap" : "applied",
      missingEvents,
    };
  }

  get lastSequence(): number | null {
    return this.lastAcceptedSequence;
  }

  reset(): void {
    this.lastAcceptedSequence = null;
  }
}
