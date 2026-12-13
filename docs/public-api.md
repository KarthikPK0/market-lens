# Public API Design

Status: provisional. The types in `@market-lens/shared` define the intended
shape; the full chart engine and `createChart()` factory are **not implemented
yet**. This document describes the contract future implementation must satisfy.
It does not claim the API is available for installation.

---

## 1. Design principles

- Framework-independent: no React/Vue/Angular integration requirement.
- Multiple independent chart instances with no shared mutable state.
- Provider-independent: the host supplies canonical candles and updates.
- The library never fetches market data or owns provider credentials.
- History is loaded once; live updates are incremental.
- All data flows through public entry points, never internal files.
- Destroying a chart releases every owned resource deterministically.
- Browser-specific concerns (mount element, input, canvas) stay in the browser
  renderer package.
- The public data model remains portable to a future native renderer.

---

## 2. Entry points

| Package | Role | Public entry |
| --- | --- | --- |
| `@market-lens/chart-renderer` | Browser Canvas 2D library | `createChart(container, options)` + upcoming chart handle |
| `@market-lens/shared` | Public types and contracts | types such as `Candle`, `ChartOptions`, `ChartSnapshot` |
| `@market-lens/chart-core` | Portable engine (advanced/adapter use) | pure scale/state helpers for native renderers |
| `@market-lens/market-data` | Provider-independent data utilities | validation, aggregation, store, reconciliation |

Consumers of the browser chart should import values from
`@market-lens/chart-renderer` and types from `@market-lens/shared`. They should
not import `src/` files or renderer internals.

The current foundation exports `ChartSurface` and `PointerAdapter` from the
renderer for verified lifecycle work. They are documented foundation building
blocks, not the final chart API.

---

## 3. Intended usage

```ts
import { createChart } from "@market-lens/chart-renderer";
import type { Candle, LiveCandleUpdate } from "@market-lens/shared";

const chart = createChart(container, {
  series: [
    {
      id: "btc-1m",
      symbol: "BTC/USD",
      timeframe: "1min",
      kind: "candles",
    },
  ],
  theme: {
    background: "#0b0f14",
    plotBackground: "#0b0f14",
    bullish: "#1fa67a",
    bearish: "#e05252",
  },
  displayTimeZone: "UTC",
});

const series = chart.getSeries("btc-1m");
if (series === null) {
  throw new Error("series missing");
}

const historyResult = series.setHistory(historyCandles);
if (historyResult.rejected) {
  console.error(historyResult.issues);
}

// Incremental update. Do not replace the full history for each event.
const updateResult = series.applyUpdates(liveUpdates);

chart.on("crosshairChange", (inspection) => {
  if (inspection !== null) {
    // Update host-owned tooltip, inspector panel, status UI, etc.
  }
});

chart.resize();   // optional host-triggered resize
chart.destroy();  // deterministic teardown
```

The snippet is an API design target. No `createChart` export exists yet.

---

## 4. Initialization

```ts
createChart(
  container: HTMLElement,
  options?: ChartOptions,
): ChartApi
```

- `container` is host-provided; the renderer creates and owns only its own child
  surfaces.
- Multiple calls create independent instances.
- Initial series can be declared in options or added through `addSeries`.
- Container resizing is observed automatically; `resize()` is also exposed for
  hosts that need explicit notification.
- The library does not read global market-data configuration.
- `ChartOptions` currently includes series configuration, scale behavior,
  interaction toggles, theme, display time zone, locale and a retention cap.
  Nested option normalization is implementation detail, not a public guarantee.

---

## 5. Series management

```ts
interface SeriesApi {
  readonly id: SeriesId;
  readonly descriptor: SeriesDescriptor;

  setHistory(candles: readonly Candle[]): SetHistoryResult;
  applyUpdates(updates: readonly LiveCandleUpdate[]): ApplyUpdatesResult;
  setTimeframe(timeframe: Timeframe): void;
  setVisible(visible: boolean): void;
  remove(): void;
}
```

### `setHistory`

- Replaces one series atomically.
- Validates identity, bucket alignment and OHLC invariants.
- Rejects invalid history without replacing previously valid data.
- Rejects duplicate bucket timestamps and reports them.
- Does not mutate the input array.
- Does not fetch or augment missing candles.
- Returns `accepted` count and structured validation issues.

### `applyUpdates`

- Applies incremental live updates; history is not resent.
- `revision` is monotonic per bucket; duplicate/stale revisions are ignored.
- Out-of-order acceptance is revision-driven and must be reported.
- Final history is protected from conflicting live data.
- Returns applied/duplicate/stale counts and issues.
- Hosts should batch updates, for example per network message or animation
  frame; renderer scheduling coalesces repaints.

### Timeframe switching

- `setTimeframe` does not resample or merge candles.
- Existing candles are cleared/marked incompatible; the host must supply history
  for the new timeframe.
- The chart must remain stable (no stale candles mislabeled under the new
  timeframe).
- Cross-timeframe aggregation is a product decision still to be validated.

### Series removal

- Per-series candles, overlays and subscriptions are released.
- Removing the active/only series leaves a valid empty chart, not a broken state.

---

## 6. Live updates and event ordering

```ts
interface LiveCandleUpdate {
  candle: Candle;
  revision: number;
  eventTime: number;  // market/provider time, UTC ms
  receivedAt: number; // host receive time, UTC ms
}
```

- `eventTime` and `receivedAt` are distinct and never substituted for each other.
- Revisions, not equal prices, determine duplicate candle updates.
- The library does not assume provider timestamps uniquely identify events.
- Same-timestamp events in an open bucket are genuine updates.
- Missing intervals are not filled.
- Volume remains `null` unless the host supplies a validated source.

The transport envelope with backend `streamId`/`sequence` lives in
`@market-lens/shared` and is used by the server/client integration. The chart
library's update API does not require a backend sequence.

---

## 7. Navigation, scale and configuration

Planned chart-level operations:

```ts
chart.setVisibleTimeRange(range: TimeRange): void;
chart.fitContent(seriesId?: SeriesId): void;
chart.setOptions(options: Partial<ChartOptions>): void;
```

Requirements:

- Time navigation is UTC-based and explicit.
- Timeframe changes preserve a valid viewport or deterministically reset it.
- Pan/zoom must preserve candle/scale consistency through resize and data
  updates.
- Manual price-scale zoom is not yet designed.
- Configuration changes must not corrupt data or silently reset inspection
  state.

Detailed signatures remain provisional pending renderer and interaction
implementation.

---

## 8. Inspection

```ts
interface CrosshairSnapshot {
  pixel: PixelPoint;
  timestamp: number;       // UTC ms under pointer
  price: number;           // price under pointer
  candle: Candle | null;   // nearest bucket
  candleIndex: number | null;
  seriesId: SeriesId | null;
}

chart.getCrosshair(): CrosshairSnapshot | null;
chart.getVisibleRange(seriesId): TimeRange | null;
chart.getSnapshot(): ChartSnapshot;

chart.on("crosshairChange", (snapshot) => { ... });
chart.on("viewportChange", (viewport) => { ... });
```

- Inspection values are derived without mutating series data.
- Pointer-to-data resolution belongs to chart-core and is pure.
- The host owns tooltip and inspector DOM. The library must not dictate
  application chrome.
- Event listeners return an unsubscribe function.
- Crosshair updates should repaint the interaction overlay, not historical
  candles.

### Analytical features

The Candle Intelligence Inspector will compute body size, wick sizes,
body-to-range percentage, ATR-normalised range and, only when reliable volume
exists, relative volume. These calculations are not implemented in the
foundation. They must be pure, documented and tested, and must return
`null`/unavailable rather than inventing inputs. They do not belong in the
Canvas renderer.

---

## 9. Market Data Integrity Lens

```ts
chart.setIntegrity(snapshot: IntegritySnapshot): IntegrityReportResult;
chart.setMarketStatus(status: MarketStatus): void;

chart.on("integrityChange", (snapshot) => { ... });
chart.on("marketStatusChange", (status) => { ... });
```

- The host/provider adapter measures duplicates, out-of-order events, sequence
  gaps and reconciliation state; the library reports and displays only supplied
  values.
- No thresholds, percentages or health scores may be invented.
- The demo UI can derive labels from documented policies, but must distinguish
  measured values from inferred status.
- Reconnect/stale state must not be represented as healthy.

The status/integrity UI itself is part of the demo application phase, not this
foundation.

---

## 10. Lifecycle and cleanup

```ts
const unsubscribe = chart.on("crosshairChange", handler);
unsubscribe();

chart.destroy();
```

`destroy()` must:

- cancel all animation frames and scheduled draws;
- disconnect ResizeObservers and any DPR/media listeners;
- remove pointer/keyboard/touch listeners;
- remove created DOM surfaces from the host container;
- drop series data references held only by the chart;
- make further API calls safe no-ops or documented errors;
- be idempotent.

It must not remove unrelated host DOM, global listeners or resources owned by
other chart instances.

Multiple charts in one page are supported and tested as independent instances at
the state level; full browser-instance integration tests are future work.

---

## 11. Framework and native portability

- No framework-specific wrapper is required for vanilla TypeScript.
- A host can write a thin lifecycle adapter for any framework later without
  changing chart-core.
- `chart-core` has no DOM/Node dependency and can be reused by a native
  renderer.
- A future native renderer substitutes the surface/input adapter and implements
  the same public data/state contracts. Public API names should remain stable
  where practical.
- Touch interaction is designed into the input adapter boundary; gestures must
  produce the same coordinate mathematics as mouse/pointer input.

---

## 12. Distribution readiness

Current package metadata:

- scoped names `@market-lens/*`, version `0.1.0`;
- ESM output and TypeScript declarations from `dist/`;
- `exports` maps only public entry points;
- `sideEffects: false`;
- `files: ["dist"]`;
- license placeholder `UNLICENSED` (final license undecided);
- root TypeScript build, no bundler for libraries;
- no packages published.

Still required before an npm release:

- implement and freeze the `createChart` API;
- smoke-test installation in an external consumer project;
- audit package contents and declaration imports;
- decide the license;
- per-package READMEs/changelog and semantic versioning policy;
- browser support matrix;
- real performance benchmarks and limitations;
- accessibility review (canvas text alternatives, keyboard interaction);
- security review of any future event/data ingestion.

---

## 13. Open API questions

- Exact `createChart` return naming (`ChartApi` vs `Chart`).
- Whether history replacement is per-series or chart-level for multi-series.
- Batch update maximum size and backpressure guidance.
- Price-axis manual scaling API.
- Timeframe switch viewport behavior.
- Model for non-candle series without prematurely abstracting.
- How integrity data reaches the chart in the standalone package: host method
  versus optional adapter.
- Native renderer target abstraction.
- Whether inspection analytics belong in `market-data`, a new analytics module,
  or chart-core.
