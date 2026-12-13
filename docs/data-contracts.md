# Data Contracts and Event Model

Status: provisional foundation contracts. The exact shape may evolve after the
full market-data implementation is designed and validated against real history
and live traffic. Changes to these contracts require an explicit decision and
documentation update.

---

## 1. Canonical candle

```ts
export interface Candle {
  symbol: string;
  timeframe: Timeframe;
  timestamp: number; // UTC Unix milliseconds, bucket start
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  isFinal: boolean;
}
```

Rules:

- `timestamp` is the **start** of the candle bucket in UTC Unix milliseconds.
- OHLC values are finite numbers.
- `high >= max(open, close, low)` and `low <= min(open, close, high)` must hold.
- `volume` is `null` unless a valid source supplies candle volume.
- `isFinal` is true only when the bucket has closed.
- Candles are immutable values once they enter the library.
- Provider payloads are never used directly as this model. A provider adapter
  maps them, including seconds → milliseconds conversion.

Implemented contract:
`packages/shared/src/candle.ts`. Validation:
`packages/market-data/src/candle-validation.ts`.

---

## 2. Timeframes

```ts
export type Timeframe = "1min" | "5min" | "15min" | "1h" | "4h" | "1day";
```

- Timeframe identifiers are chart/library identifiers, not provider strings.
- Bucket alignment is UTC epoch based using fixed millisecond intervals.
- Daily buckets currently begin at UTC midnight.
- Exchange-local session boundaries and daily rollover rules are not yet
  modelled. When exchange metadata is added, it must not silently change the
  meaning of existing UTC bucket timestamps.

Initial set is deliberately small. Adding timeframes is a public contract change.

---

## 3. Series identity

- A series is identified by `id` within one chart instance.
- A series belongs to one `symbol` and one `timeframe`.
- The same symbol/timeframe may appear in multiple chart instances; those
  instances must not share mutable buffers.
- History for a series must contain at most one candle per bucket timestamp.
- Series-specific storage keys combine symbol and timeframe.

Changing a series timeframe does not resample, merge or fabricate candles. The
series must receive compatible history for the new timeframe.

---

## 4. Timestamps: event time vs receive time

Three distinct times must never be conflated:

| Field | Meaning | Source |
| --- | --- | --- |
| candle `timestamp` | UTC start of the aggregated candle bucket | aggregation |
| `eventTime` | Provider/market time of the event | provider, converted to UTC ms |
| `receivedAt` | Time the backend/host received the event | backend/host clock |

- Internal ordering and display use UTC.
- `receivedAt` is never treated as market event time.
- Provider timestamps are **not assumed unique**. Multiple price events can share
  the same provider second.
- Local display time zones affect labels only, never stored values.

---

## 5. Identity, duplicates and ordering

### 5.1 What counts as a duplicate

A duplicate is established by an identity/revision rule, never by equal prices:

- same backend `streamId` + `sequence` → duplicate transport message;
- same candle bucket + same `revision` → duplicate candle revision;
- same bucket timestamp twice in one history payload → duplicate/conflicting
  history that must be reported.

Two events with identical prices at different times or different revisions are
valid market events and must both be processed.

### 5.2 Backend sequence

- `sequence` is a non-negative integer, strictly increasing within a `streamId`.
- A gap means messages were missed. It does not prove candle data is wrong.
- Sequence gaps increment measured integrity counters and can trigger history
  reconciliation.
- A late sequence may still carry the newest candle revision; the store decides
  using revision, not sequence.

Implemented: `SequenceTracker` in
`packages/market-data/src/sequencing.ts`.

### 5.3 Candle revision

- `revision` is a positive integer, monotonic per symbol/timeframe/bucket.
- Incremental updates with `revision <= storedRevision` are duplicates/stale and
  are not applied.
- A higher revision may be applied even if its `eventTime` is older than a
  previously seen event; this is recorded as an out-of-order application.
- Revisions are not global and must not be compared across buckets.

Implemented in `InMemoryCandleStore`
(`packages/market-data/src/candle-store.ts`).

### 5.4 Same-timestamp events

- Multiple price ticks may share the same provider timestamp.
- The aggregator processes them in arrival order within the current bucket.
- Repeated prices still update the close and advance the candle revision.
- Ticks for a bucket earlier than the current bucket are rejected as late by the
  aggregator; an already-final candle is never mutated.

### 5.5 Late and out-of-order policy

| Situation | Policy |
| --- | --- |
| Older provider timestamp in an open/current bucket | Rejected as late by aggregator |
| Stale transport sequence with newer candle revision | Candle may apply; counted as out-of-order applied |
| Stale transport sequence with old candle revision | Rejected; counted as out-of-order rejected |
| Live update overlapping final history | History retained |
| Conflicting final live/history candle | History retained, conflict reported |

---

## 6. Aggregation boundaries and finalisation

- A tick is assigned to `floor(timestamp / interval) * interval` in UTC.
- A bucket opens on its first observed tick with
  `open = high = low = close = price`, `volume = null`, `isFinal = false`.
- Same-bucket ticks update high/low/close and increment revision.
- A tick in a later bucket finalises the previous open candle and starts the new
  bucket.
- If one or more buckets were skipped, the aggregator counts them. It does not
  create carry-forward candles.
- `finalize(now)` explicitly closes the current bucket. The caller passes the
  current UTC Unix millisecond time; the aggregator rejects the call and leaves
  the bucket open when `now` is before the bucket's half-open close boundary.
  Premature attempts are counted (`prematureFinalizeAttemptCount`).
- A finalised bucket is never reopened. A late tick for it is rejected, and the
  host must use the finalised revision returned with the close (`finalizedRevision`
  on roll, `revision` on explicit finalisation) when publishing final candles.
  Both close paths return a revision strictly greater than the last open update
  for that bucket, so a store that gates on revisions accepts the final candle.
- Volume is always `null` for price-tick aggregation.
- Aggregation state is in-memory and is not an event log. Rebuild from canonical
  history after reconnect if necessary.

Implemented: `PriceCandleAggregator`
(`packages/market-data/src/aggregation.ts`).

---

## 7. Volume policy

Volume is a correctness issue, not a decoration.

- Historical volume is displayed only when the source supplies it and validation
  passes.
- Live volume is displayed only when a reliable live volume source exists.
- The tested Twelve Data quotes/price WebSocket provides price events, not trade
  volume.
- `day_volume` is not candle volume and must never be substituted.
- Do not derive, estimate or interpolate volume from prices or tick counts.
- When volume is unavailable, omit the volume panel cleanly rather than showing a
  misleading empty or zero series.
- A live update with `volume: null` does not erase a valid historical volume for
  the same bucket (implemented in the store/reconciler).
- `null` means "unavailable", never zero and never a conflicting value. A volume
  conflict is reported only when both the historical and live volumes are known
  (non-null) and differ. Volume is never inferred, estimated or carried from
  another source to fill a `null`.

No volume feature is implemented yet.

---

## 8. Validation

Validation returns structured issues rather than throwing on user/provider data.
Current error codes include:

- `symbol-invalid`, `timeframe-invalid`, `timestamp-invalid`
- `timestamp-not-bucket-aligned`
- `open-invalid`, `high-invalid`, `low-invalid`, `close-invalid`
- `ohlc-high-below-low`, `ohlc-open-outside-range`, `ohlc-close-outside-range`
- `volume-invalid`, `finality-invalid`
- `finality-premature` (when a host clock is supplied)
- `symbol-mismatch`, `timeframe-mismatch`
- `duplicate-timestamp`, `final-candle-conflict`,
  `final-candle-volume-conflict`
- `revision-invalid`, `event-time-invalid`, `received-at-invalid`

Validation result shape:

```ts
interface ValidationIssue {
  code: string;
  message: string;
  severity: "error" | "warning";
  field?: string;
}

interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}
```

Invalid history is rejected atomically and never replaces valid stored history.

---

## 9. History/live reconciliation

On initial load or after reconnect, the host supplies canonical history and
observed live updates. Reconciliation rules:

1. History is sorted ascending; duplicate timestamps are rejected, not resolved
   by guessing.
2. Series identity is checked against a supplied or inferred
   symbol/timeframe pair. Mismatched history and live candles are reported as
   issues and excluded instead of being merged into one series.
3. The highest revision per live bucket wins; equal revisions keep the first
   observed update.
4. Live buckets absent from history are appended; missing buckets are not filled.
5. Non-final history can be advanced by live updates.
6. Final history is retained against open or conflicting live updates.
7. Conflicting final candles are reported for source-level reconciliation. An
   OHLC difference and a volume-only difference are reported with distinct
   reasons (`final-candles-differ`, `final-volume-differs`). A `null` live
   volume means "unavailable" and is not a volume difference.
8. Known historical volume is preserved when an update has no volume. A `null`
   historical volume is not replaced by, or compared against, a live value.

Implemented: `reconcileHistoryWithLive`
(`packages/market-data/src/reconciliation.ts`).

A future integration phase must connect this to reconnect/resync orchestration.

---

## 10. Backend event protocol

Transport: Server-Sent Events from `@market-lens/server` to the demo client.
The event payloads use the canonical JSON contracts below. Each stream first
sends an `event: snapshot` payload containing the selected timeframe's current
in-memory candles, stream id, sequence high-water mark, and integrity snapshot.
Subsequent candle and status frames carry the common envelope.

```ts
interface MarketEventBase {
  streamId: string;   // independent ordered stream
  sequence: number;   // monotonically increasing within streamId
  symbol: string;
  eventTime: number;  // market/provider time, UTC Unix ms
  receivedAt: number; // backend receive time, UTC Unix ms
}
```

### 10.1 `candle.update`

```ts
interface CandleUpdateEvent extends MarketEventBase {
  type: "candle.update";
  timeframe: Timeframe;
  revision: number;
  candle: Candle;
}
```

Example:

```json
{
  "type": "candle.update",
  "streamId": "btc-usd-1min",
  "sequence": 1204,
  "symbol": "BTC/USD",
  "timeframe": "1min",
  "eventTime": 1700000045000,
  "receivedAt": 1700000045123,
  "revision": 7,
  "candle": {
    "symbol": "BTC/USD",
    "timeframe": "1min",
    "timestamp": 1700000040000,
    "open": 42150.1,
    "high": 42160.4,
    "low": 42148.7,
    "close": 42158.2,
    "volume": null,
    "isFinal": false
  }
}
```

### 10.2 `candle.final`

Same shape as `candle.update` with `type: "candle.final"` and a final candle.
The final event should increment revision once relative to the last open update.
If finality arrives as an update with `isFinal: true`, receivers still respect
the revision rule.

### 10.3 `market.status`

```ts
interface MarketStatusEvent extends MarketEventBase {
  type: "market.status";
  status: {
    symbol: string;
    feed: "connecting" | "connected" | "reconnecting" | "stale" | "disconnected";
    session: "pre-market" | "open" | "closed" | "unknown";
    serverTime: number;
    lastEventAt: number | null;
    note?: string;
  };
}
```

`session: "unknown"` is honest when the source cannot prove session state.

### 10.4 `integrity.update`

```ts
interface IntegrityUpdateEvent extends MarketEventBase {
  type: "integrity.update";
  integrity: IntegritySnapshot;
}
```

Measured counters only:

```ts
interface IntegritySnapshot {
  symbol: string;
  duplicateEvents: number;
  outOfOrderApplied: number;
  outOfOrderRejected: number;
  missingSequenceEvents: number;
  gaps: { fromSequence: number; toSequence: number }[];
  lastSequence: number | null;
  lastReconciledAt: number | null;
}
```

### 10.5 Gap detection and reconciliation request

Client behaviour:

1. Track the highest accepted `sequence` per `streamId`.
2. On `sequence > last + 1`, record `missingSequenceEvents` and a gap range.
3. Request history for the affected symbol/timeframe/range (REST contract below).
4. Reconcile with local history using the rules in section 9.
5. Resume applying live events; do not fabricate the missing messages.
6. If the stream cannot be resumed safely, mark state stale/reconnecting and
   request a full resnapshot.

Server-side sequence resets must use a new `streamId` or an explicit protocol
message; silently restarting numbering on the same stream is forbidden.

Provisional reconciliation request (not implemented):

```
GET /api/history?symbol=BTC%2FUSD&timeframe=1min&start=1700000040000&end=1700000100000
```

Provisional response:

```ts
interface HistoryResponse {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  streamId: string;
  throughSequence: number;
  integrity: IntegritySnapshot | null;
}
```

Sequence/order of messages on the server WebSocket, heartbeat policy, backfill
depth and resync protocol still require design and testing.

---

## 11. Raw-series protection

- Consumer input arrays are not mutated.
- Internal sorted arrays are copies.
- Store reads return a fresh array; internal structure cannot be mutated through
  the result.
- Candle objects are treated as immutable. Freezing is not currently performed
  because it would surprise hosts that reuse objects; the API contract and
  defensive array copies protect internal structure.
- Invalid input never partially replaces existing series data.
- No display-only transformation feeds back into stored market data.

---

## 12. Evolution and versioning

- Contracts are `0.1.0` and provisional.
- Additive fields are preferred.
- Renames or semantic changes require documentation, migration notes and a
  version bump.
- Do not silently reinterpret existing `timestamp`, `sequence`, `revision` or
  `volume` fields.
- Any change to ordering, finality or reconciliation policy must update both this
  document and AGENTS.md.
