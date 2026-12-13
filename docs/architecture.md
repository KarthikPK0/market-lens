# Market Lens Architecture

Status: foundation. This document describes the intended system and what is
already implemented. It is not a claim that the complete chart engine or data
pipeline exists.

---

## 1. Product boundary

Market Lens is a reusable charting library, plus a demonstration application.

```
Twelve Data (planned)          Hackathon backend             Browser app
─────────────────────          ─────────────────             ───────────
REST history / WS prices  →    normalise + validate     →    @market-lens/web
                               canonical events               │
                               integrity counters             │ public API
                                                              ▼
                                                    @market-lens/chart-renderer
                                                              │
                                                              ▼
                                                       @market-lens/chart-core
```

Only the server knows about Twelve Data. Only the renderer knows about Canvas or
the DOM. `chart-core` and the public contracts are portable.

The charting library must be usable without this backend. A consumer can supply
its own history, live updates and integrity reports.

---

## 2. Workspace dependency graph

```
market-data → shared
chart-core → shared
chart-renderer → chart-core, shared
server → market-data, shared
web → chart-renderer, shared
```

The graph is acyclic and verified by `npm run check:boundaries`.

| Workspace | Kind | May depend on | Must not depend on |
| --- | --- | --- | --- |
| `@market-lens/shared` | library | nothing | rendering, provider, apps |
| `@market-lens/market-data` | library | shared | DOM, Canvas, server |
| `@market-lens/chart-core` | library | shared | DOM, Canvas, Node, market-data, renderer, apps |
| `@market-lens/chart-renderer` | library | chart-core, shared | server, web, provider SDKs |
| `@market-lens/server` | app | shared, market-data | renderer, web |
| `@market-lens/web` | app | public library exports | internal renderer/core files |

Provider adapters belong in the server (or another host), not in the reusable
library.

---

## 3. Layers inside the chart library

### 3.1 Contracts (`@market-lens/shared`)

Owns stable value shapes:

- `Candle`, `Timeframe`, `SeriesOptions`, `SeriesDescriptor`.
- Chart configuration and public API types.
- Canonical backend event envelopes (`candle.update`, `candle.final`,
  `market.status`, `integrity.update`).
- Validation issue/result shapes.
- Integrity snapshots and market status.

No implementation-specific rendering or provider data belongs here.

### 3.2 Market data (`@market-lens/market-data`)

Pure TypeScript processing:

- Candle validation and bucket alignment checks.
- Stable history sorting and duplicate-timestamp reporting.
- Backend stream sequence tracking.
- Price-tick aggregation with explicit finalisation and gap counting.
- History/live reconciliation.
- In-memory candle store with revision gating.
- Measured integrity counters.

The package has no timers and no I/O. Callers own clocks, connections and
persistence. This keeps the policies testable and portable.

### 3.3 Chart engine (`@market-lens/chart-core`)

Pure TypeScript mathematics and state:

- Linear, time and price scales.
- Visible-range and nearest-candle lookup.
- Pan/zoom viewport transforms.
- Crosshair resolution to time, price and candle.
- Immutable chart-core state containers.

No browser or Node globals. The architecture guard rejects them, and tests run
without a DOM.

### 3.4 Browser renderer (`@market-lens/chart-renderer`)

Browser-only adapter:

- Owns the two-canvas surface, DPR scaling and resize observation.
- Schedules coalesced draws with `requestAnimationFrame`.
- Provides pointer coordinate normalization and listener cleanup.
- Will render candles, axes, grid, optional volume and interaction overlays.
- Consumes chart-core state; must not reimplement scale mathematics.

The foundation currently implements the surface and pointer lifecycle only.

---

## 4. Rendering design

Three logical layers:

1. **Geometry/state** — chart-core produces viewport, scales, visible range and
   crosshair resolution.
2. **Main visualization** — one main canvas for grid, axes, candles and optional
   volume.
3. **Interaction overlay** — one transparent canvas for crosshair, hover and
   selection.

Why two canvases: a crosshair move at pointer frequency must not force a full
candle repaint. The main canvas repaints for data, viewport or resize changes;
the overlay repaints independently. One canvas per layer avoids unnecessary
surfaces.

Other rules:

- Backing-store size is logical size × device pixel ratio.
- Context transforms map logical CSS pixels to device pixels.
- Draw scheduling coalesces multiple updates into at most one draw per layer per
  frame.
- `destroy()` cancels frames, disconnects observers, removes listeners and
  removes owned DOM. It is idempotent.
- Each chart instance owns a separate surface and state; nothing mutable is
  shared at module scope.

Device-pixel-ratio handling: `ChartSurface` resolves the ratio on construction
and on every `resize()`. Unless an explicit ratio override is supplied, a
`matchMedia("(resolution: Ndppx)")` watcher re-arms whenever the ratio changes,
so moving the window between monitors updates the backing store and context
transform without requiring a manual resize. Explicit overrides remain fixed.

---

## 5. Data ownership and protection

- Incoming candle objects are treated as immutable values.
- History arrays are copied on insertion; `getCandles()` returns a new array so a
  consumer cannot mutate stored structure.
- Invalid history never replaces valid stored history.
- Duplicate history timestamps are rejected with issues rather than resolved by
  guessing.
- Final history is protected from conflicting live data.
- Conflicting data is reported for source reconciliation; it is not silently
  overwritten.
- Trimming policies for long sessions are not implemented yet. When added, they
  must not silently remove visible or unacknowledged data.

The chart API will expose inspection snapshots, not mutable internal series
buffers.

---

## 6. Event ordering and reconciliation (summary)

Detailed contracts live in [data-contracts.md](./data-contracts.md).

- Backend `sequence` detects missing/duplicate transport messages.
- Candle `revision` determines whether an incremental candle update is newer.
- Event time and receive time are separate fields.
- Sequence gaps produce measured integrity data; they never create candles.
- Live updates are reconciled against history on reconnect.
- Final-history conflicts are reported and retained.

---

## 7. Interaction architecture

- The renderer converts browser pointer/touch events to logical CSS pixels.
- chart-core receives coordinates and deterministic scale state.
- Crosshair resolution is pure and testable.
- Interaction state (`idle`, `panning`, `zooming`) is separate from rendering.
- Pan and zoom operate on a UTC time viewport with explicit span limits.
- Touch support will reuse the same coordinate/geometry core through adapter
  layers; gesture recognition stays outside chart-core.

The full gesture engine, kinetic scrolling and manual price-axis zoom are not
implemented yet.

---

## 8. Server architecture

Foundation endpoints:

- `GET /api/health`
- `GET /api/metadata`
- `GET /api/history?symbol=BTC/USD&timeframe=...`
- `GET /api/stream?timeframe=...` (Server-Sent Events)

Implemented live pipeline:

- Server-only Twelve Data price socket with BTC/USD subscription and 10-second
  heartbeat messages.
- Provider timestamp and price validation, backend event sequencing,
  timeframe aggregation, revision-gated in-memory storage, and finalization.
- Exponential reconnect delay and historical reconciliation after reconnect.
- SSE clients receive a timeframe snapshot followed by canonical
  `market.status`, `candle.update`, and `candle.final` JSON events.

The upstream price event has no unique event id or sequence. Equal timestamps
and repeated prices are processed in arrival order; the server does not
deduplicate by price. The price stream does not provide candle volume, so volume
remains `null`.

The server will hold provider credentials. The browser will never receive them.

---

## 9. Build and distribution

- Single npm workspace lockfile at the root.
- Strict TypeScript.
- Library packages emit ESM plus declarations into `dist/`.
- `exports` expose only documented entry points.
- Source imports use `.ts`; TypeScript rewrites them to `.js` on build.
- The root build runs packages in dependency order.
- Vite builds the web app.
- No third-party chart engine, framework or heavy build tool is present.

`@market-lens/chart-renderer` is the intended browser-facing public package. It
will expose `createChart(...)` once the renderer implementation exists. Core
types come from `@market-lens/shared`; future native renderers can reuse
`@market-lens/chart-core` directly.

Distribution metadata is configured, but no package is published. The license is
undecided (`UNLICENSED` placeholder).

---

## 10. Architectural invariants

1. The library works without the demo app, backend or Twelve Data.
2. chart-core remains platform-free and unit-testable without a browser.
3. Provider payloads never become the public data model.
4. Raw historical data is never silently overwritten or discarded.
5. Missing data is not fabricated.
6. Volume is never inferred from prices or daily aggregates.
7. Every owned resource is released by `destroy()`.
8. Multiple chart instances do not share mutable state.
9. Public entry points are documented and stable; internals stay private.
10. Performance claims require real measurements.
