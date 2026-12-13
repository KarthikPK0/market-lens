# Research and Product Decisions

Status: foundation decision record.

---

## 1. Research basis and honesty statement

This document synthesises:

1. The official Twelve Data Hackathon requirements.
2. The prior Gemini Deep Research report supplied as project input.
3. Direct, limited observations from the team's existing Twelve Data test
   session, captured in the task brief and `tools/ws-test.cjs`.

**No independent benchmark, load test, usability study or comparative scoring was
performed during this foundation task.** Subjective observations are labelled as
such. Performance and compatibility claims must be validated later on documented
hardware, datasets and builds.

Those observations are account- and session-specific. They do not guarantee that
all Twelve Data plans, symbols, endpoints or permissions behave identically.

---

## 2. Requirements that drive the design

- Build the chart engine from scratch; third-party chart engines are prohibited.
- Real-time updates around one event per second per symbol, with reconnects,
  duplicates and out-of-order events.
- Correct price/time scaling, pan, zoom, crosshair, timeframes and resize
  stability.
- Portable architecture separating state, data rules, scale mathematics,
  rendering and browser integration.
- Framework-agnostic TypeScript, no heavy frontend framework.
- Clear initialization, history, live update, resize and destruction API.
- Research-led product decisions with at least two genuinely useful original
  capabilities.
- Data hygiene and protection of raw series are explicitly judged.

The chart is the primary product. The backend exists to supply honest data, not
to add architectural theatre.

---

## 3. Selected approach

| Area | Decision |
| --- | --- |
| Chart engine | Custom Canvas 2D renderer, built in-house |
| Core | Pure TypeScript, no DOM/Node/framework |
| Package model | npm workspaces, publishable library packages + demo apps |
| Public data model | Provider-independent canonical candles/events |
| Demo app | Vanilla TypeScript + Vite |
| Data ingestion | Node server owns Twelve Data credentials and connection (planned) |
| Storage | In-memory MVP behind a store interface |
| Real-time transport | Server-owned WebSocket with sequence numbers (planned) |
| Rendering layers | Main data canvas + lightweight interaction overlay |
| Initial instrument | BTC/USD (demo configuration only) |
| Initial timeframes | 1m, 5m, 15m, 1h, 4h, 1d |
| Original features | Market Data Integrity Lens + Candle Intelligence Inspector |

### Why custom Canvas 2D

- The organisers require our own chart logic and rendering.
- Canvas 2D is sufficient for candles, axes, crosshair and overlays at the
  initial scale, without WebGL complexity.
- It remains portable in concept: chart-core produces geometry; a future native
  or GPU renderer can replace the drawing adapter.
- It gives full control over pixel alignment, DPR, redraw scope and interaction
  latency — the areas explicitly judged.

WebGL is not adopted initially because it raises complexity without a measured
need at one update per second per symbol. That decision must be revisited with
real benchmarks.

### Why a separate data package

Reconnect reconciliation, duplicate detection, revision ordering and gap
reporting are correctness problems independent of drawing. Keeping them in pure
TypeScript makes them testable without a browser and reusable by a future
backend or native client.

### Why server-side provider integration

The API key must never reach the browser. The server also provides one place to
normalise provider payloads, assign stream sequences and coordinate
reconnect/backfill. The chart library remains usable without this server.

---

## 4. Alternatives considered

### 4.1 Third-party charting libraries

TradingView Lightweight Charts, Highcharts Stock, amCharts, ECharts, uPlot and D3
were considered as references and as potential shortcuts.

They are **excluded as the chart engine** because the hackathon explicitly
prohibits using third-party charting libraries for the core. Using them only as
visual references is permitted; copying their implementation is not.

| Alternative | Useful ideas observed | Why not adopted as engine |
| --- | --- | --- |
| TradingView Lightweight Charts | Focused API, smooth pan/zoom, clean crosshair | Explicitly prohibited; also limits control over custom data/integrity features |
| Highcharts Stock | Polished axes, tooltips, dense financial presentation | Prohibited; commercial licensing and heavy surface area |
| amCharts | Strong theming and chart composition | Prohibited; large framework-like surface |
| ECharts | Canvas renderer, large dataset options | Prohibited; general-purpose abstraction and bundle weight |
| uPlot | Very fast time-series rendering | Explicitly named as prohibited; its minimal performance-first mindset informed our redraw discipline |
| D3 | Scales, data joins, flexible primitives | Prohibited as chart engine; importing D3 pieces would still undermine the “build it” requirement and add dependency surface |

No benchmark comparison between these libraries and Market Lens was run. We do
not claim our engine is faster than any of them.

### 4.2 React / framework UI

Rejected. The requirements prohibit React/Vue/Angular and the chart core must not
depend on a framework. Vanilla TypeScript also keeps DOM ownership explicit,
which matters for deterministic cleanup and canvas performance.

### 4.3 Heavy backend, database, Kafka, microservices

Rejected for the initial build. They do not improve chart correctness and would
consume implementation time. In-memory storage is sufficient for a single-symbol
demo, behind an interface so it can be replaced.

### 4.4 Client-side provider connection

Rejected because it exposes credentials and makes normalisation/reconnect logic
part of the browser product. The server owns ingestion; the chart accepts
provider-independent data.

### 4.5 WebGL / offscreen workers immediately

Deferred. No measured need yet. The architecture keeps rendering replaceable and
chart-core free of platform assumptions, so this remains an optimization path.

---

## 5. Product decisions

### 5.1 Precision-first, narrow scope

The product is a precision-first real-time chart, not an indicator supermarket.
Initial scope excludes large indicator suites, AI pattern recognition, drawing
tools, multiple layouts, complex session shading, authentication, payments,
profiles, databases, Kafka and microservices.

Rationale: the judged surface is chart accuracy, live-feed edge cases, API
quality, architecture, UX and original value. Breadth would dilute that.

### 5.2 Small timeframe set

`1min`, `5min`, `15min`, `1h`, `4h`, `1day` cover realistic intraday and swing
inspection without a timeframe combinatorics problem. Provider interval names
are mapped at the adapter boundary.

### 5.3 BTC/USD as demo instrument

BTC/USD is continuously traded, recognizable and available in the tested price
feed. It is configuration, not a core assumption. The API is symbol-aware.

### 5.4 Honest volume

The tested Twelve Data price feed provides price events, not trade volume. The
product will therefore omit volume unless a validated source exists.

Rejected alternatives:

- use `day_volume` as candle volume — wrong semantics;
- estimate volume from tick count or price movement — fabrication;
- show an empty volume panel — implies missing data rather than unavailable data.

### 5.5 Raw data protection

Decisions:

- history input is never mutated;
- duplicate timestamps are reported, not guessed at;
- invalid history never replaces valid stored history;
- final history is not overwritten by conflicting live data;
- live updates are revision-gated;
- getters return defensive array copies.

These are product features because trust is the core value of a financial chart.

### 5.6 Two original capabilities

#### Market Data Integrity Lens

Goal: make feed and data quality visible instead of hiding it behind a spinner.

Planned measured information:

- feed state (connecting/connected/reconnecting/stale/disconnected);
- last event time and receive time, clearly distinguished;
- duplicate transport events;
- out-of-order events applied vs rejected;
- sequence gaps and missing-event count;
- history/live reconciliation status;
- explicit stale/unknown states.

No health scores, thresholds or “data quality percentages” are invented. Counts
come from actual tracker measurements. The foundation implements the counters and
snapshot contracts; the UI and live integration remain future work.

#### Candle Intelligence Inspector

Goal: answer “what is unusual about this candle?” without adding a full indicator
suite.

Planned information and honest formulas:

- body size = `|close - open|`;
- upper wick = `high - max(open, close)`;
- lower wick = `min(open, close) - low`;
- candle range = `high - low`;
- body-to-range percentage = `body / range × 100`, or unavailable when range is
  zero (a zero-range candle has no meaningful ratio);
- ATR-normalised range: requires a defined ATR window and sufficient prior
  candles; unavailable until those exist, never estimated with a partial window
  unless the policy is explicit;
- relative volume: only when a validated volume source and a defined baseline
  exist; otherwise unavailable.

The inspector is not implemented in the foundation. Its calculations must be
pure and tested, and must return unavailable rather than fabricate inputs.

### 5.7 Two canvases, not many

A main canvas and a transparent interaction overlay. This avoids crosshair
repaints forcing candle repaints without the complexity of a canvas per series.
Additional canvases require a measured reason.

### 5.8 API that does not fetch

The library accepts history and updates rather than calling a provider. This
keeps it standalone, testable and portable. The host controls authentication,
retries and backfill.

---

## 6. Decisions still requiring validation

The following are explicitly unvalidated and must not be presented as settled:

1. **Actual rendering performance benchmarks** — frame time, memory, long
   sessions, large histories, multiple instances, DPR changes, low-end hardware.
2. **Detailed public API signatures** — `createChart` naming, batch update shape,
   chart-level vs series-level history, option merging, error semantics.
3. **Touch interaction behaviour** — one-finger pan, pinch zoom, inertia, tap vs
   drag, page-scroll conflict, pointer capture on mobile browsers.
4. **Scale behaviour and edge cases** — flat price windows, extreme gaps,
   zero/negative prices, manual price zoom, axis tick density, resize during
   interaction.
5. **Data aggregation policies** — tick-to-candle rules under sparse events,
   finalisation timing, late ticks after finalisation, exchange session
   boundaries and daily rollover time zones.
6. **Reconnect and reconciliation behaviour** — backfill ranges, sequence resets,
   deduplication across sources, conflict escalation, stale UI policy.
7. **Deployment platform limitations** — WebSocket proxies, serverless limits,
   TLS, rate limits, provider plan differences.
8. **Volume availability** — whether any Twelve Data endpoint available to this
   account can supply trustworthy per-candle volume; `day_volume` is not an
   acceptable substitute.
9. **ATR/inspector thresholds** — window length, normalization method, what counts
   as “unusual”; these are product decisions requiring user-value testing.
10. **Accessibility** — canvas text alternatives, keyboard navigation,
    screen-reader strategy.

---

## 7. Provider observations (scope-limited)

Verified only within the team's tested session:

- REST history retrieval works with the `Authorization` header.
- Tested WebSocket endpoint:
  `wss://ws.twelvedata.com/v1/quotes/price?apikey=...`.
- Tested subscription:
  `{"action":"subscribe","params":{"symbols":"BTC/USD"}}`.
- Price events include symbol, Unix timestamp in seconds and price.
- Multiple events can share one timestamp.
- Repeated price values occur.
- The price feed does not supply trade volume.

These observations drive the data model and volume policy, but are not treated as
a universal provider contract. Provider adapters must validate actual payloads
and account permissions.

---

## 8. Rejected shortcuts and future traps

- Fake or generated demo candles — rejected. They would make screenshots easy and
  correctness meaningless.
- Mapping daily volume onto candles — rejected.
- Deduplicating by equal price — rejected.
- Filling gaps with previous close — rejected.
- Hiding feed state behind optimistic UI — rejected.
- Making the chart library call our server implicitly — rejected.
- Adding a framework wrapper before the core API is stable — deferred.
- Adding indicators because they are easy to list — rejected for scope.

---

## 9. Success criteria for later phases

1. Candles and scales remain accurate through pan, zoom, resize, timeframe
   changes and live updates.
2. The live path survives reconnects, duplicates, gaps and out-of-order events
   without corrupting raw history.
3. A consumer can initialize, load, update, resize and destroy the chart using
   only documented public APIs.
4. chart-core remains platform-free and native-portable.
5. The Integrity Lens shows measured truth, including uncomfortable states.
6. The Inspector adds decision value rather than another indicator list.
7. Performance is demonstrated with real measurements, not assertions.
