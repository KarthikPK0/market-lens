# AGENTS.md — Market Lens Operating Instructions

This file is the single source of truth for every coding agent working in this
repository. Read it completely before inspecting, planning or editing code. If a
task conflicts with these rules, stop and ask for a decision instead of quietly
changing the architecture.

The official Twelve Data Hackathon requirements are authoritative. This file
records how this repository implements them and what must remain true as the
product grows.

---

## 1. Project mission

Build a reusable, framework-independent, real-time financial charting library
with exceptional visual quality, accurate market data, smooth interaction and a
clean integration API.

The charting library is the primary product. The hackathon web application is
its first demonstration and integration environment, not the centre of the
project. Do not let application scaffolding, backend complexity or unnecessary
infrastructure distract from chart correctness, performance and usability.

Initial demonstration instrument: **BTC/USD**. It is demo configuration, never a
hard-coded assumption in chart-core.

Initial timeframes: `1min`, `5min`, `15min`, `1h`, `4h`, `1day`.

Initial storage: in-memory behind an interface.

---

## 2. Non-negotiable constraints

- Use npm workspaces.
- Use strict TypeScript.
- Use vanilla TypeScript for the web application.
- Do **not** use React, Vue, Angular or another frontend framework.
- Do **not** use Chart.js, TradingView Lightweight Charts, uPlot, Highcharts,
  amCharts, ECharts, D3 or any third-party charting library as the chart engine.
- Do not add a database, Kafka, microservices, authentication, payments or user
  profiles during the initial build.
- Do not publish packages to npm.
- Do not commit secrets. Preserve `.env.local` exactly and never print its
  contents.
- Do not reset Git, delete `.git`, revert user work or create commits unless
  explicitly asked.
- Do not fabricate market data, candles, volume, benchmarks or test results.

The architecture guard (`npm run check:boundaries`) mechanically enforces the
prohibited dependency and chart-core platform rules.

---

## 3. Repository map

```
market-chart-app/
├── AGENTS.md
├── README.md
├── package.json                 # workspace root and verification commands
├── package-lock.json            # single lockfile
├── tsconfig.base.json           # strict shared compiler baseline
├── apps/
│   ├── web/                     # @market-lens/web — Vite demo application
│   └── server/                  # @market-lens/server — Node backend shell
├── packages/
│   ├── shared/                  # @market-lens/shared — contracts only
│   ├── market-data/             # @market-lens/market-data — data processing
│   ├── chart-core/              # @market-lens/chart-core — portable engine
│   └── chart-renderer/          # @market-lens/chart-renderer — Canvas 2D
├── docs/
│   ├── architecture.md
│   ├── data-contracts.md
│   ├── research-decisions.md
│   └── public-api.md
└── tools/
    ├── ws-test.cjs              # preserved Twelve Data WebSocket diagnostic
    └── check-boundaries.mjs     # architecture guard
```

Workspace dependency direction (must stay acyclic):

```
shared          ← no workspace dependencies
market-data     → shared
chart-core      → shared
chart-renderer  → chart-core, shared
server          → shared
web             → (may consume chart-renderer/shared through public exports)
```

Never introduce a circular workspace dependency. Never make the standalone
chart library depend on `apps/server` or `apps/web`.

---

## 4. Architecture rules

### 4.1 Separation of concerns

- Keep chart-core independent of browser APIs, DOM, Canvas, Node.js and
  framework packages.
- Keep chart rendering separate from chart mathematics.
- Keep market-data processing separate from rendering.
- Keep the public API separate from internal implementation details.
- Keep the charting library independent of Twelve Data and of our backend.
- Keep provider-specific payloads out of the library's public data model.
- Keep interaction state separate from rendering.
- Keep coordinate mapping explicit and deterministic.
- Preserve the possibility of porting chart-core to Flutter or another native
  rendering environment.
- Avoid unnecessary abstractions, indirection and dependencies.

### 4.2 Package responsibilities

`@market-lens/shared`
: Contracts and pure shared types: candle and series models, timeframe
definitions, configuration types, public API types, canonical market events,
REST/WebSocket message contracts and validation result shapes. No browser code,
no rendering, no provider-specific logic.

`@market-lens/market-data`
: Provider-independent processing: candle validation and OHLC normalisation,
price-event aggregation, duplicate/out-of-order policies, history/live
reconciliation, gap and integrity detection, storage interfaces and the
in-memory MVP implementation. No Canvas, DOM or provider authentication here
unless a deliberate provider-adapter boundary is introduced and documented.

`@market-lens/chart-core`
: Portable engine: chart/series/viewport state, time scale, price scale,
coordinate transforms, visible ranges, pan/zoom mathematics, crosshair state and
interaction state. Strictly no `document`, `window`, `HTMLCanvasElement`,
`CanvasRenderingContext2D`, `requestAnimationFrame`, `devicePixelRatio`, Node.js
modules or framework packages. It must be testable with plain Node tests.

`@market-lens/chart-renderer`
: Browser-specific Canvas 2D adapter: canvas lifecycle, candle/axis/grid/volume
rendering, crosshair and hover overlays, DPR, resize, pointer/touch adapters,
animation scheduling and cleanup. It consumes chart-core calculations and must
not duplicate chart mathematics.

`@market-lens/server`
: Persistent Node backend for the demo. Future owner of Twelve Data REST and
WebSocket integration, payload normalisation, canonical processing, REST API,
WebSocket broadcast, market status and integrity status. It must never become a
dependency of the charting library. The foundation intentionally serves only
health and metadata endpoints.

`@market-lens/web`
: Hackathon shell and integration environment: symbol/timeframe controls,
public-library integration, connection/integrity indicators, Candle Intelligence
Inspector and Market Data Integrity Lens UI. It must not duplicate chart-core
calculations or reach into renderer internals.

### 4.3 Rendering layers

Use a logical three-layer design:

1. Chart state and geometry (chart-core).
2. Main data visualization (candles, axes, grid, optional volume).
3. Interaction overlay (crosshair, hover inspection, selection).

The initial implementation uses two canvases: a main surface and a lightweight
overlay. Do not add unnecessary canvases. Pointer movement should repaint the
overlay without repainting historical candles when possible.

---

## 5. Public library rules

The library must be a standalone package suitable for eventual npm publication.

- Consumers import documented public entry points, never internal source files.
- The library supports independent initialization and multiple chart instances.
- It accepts history, incremental live updates, resizing and appropriate
  configuration changes.
- It exposes chart state and inspection data through documented APIs.
- It provides deterministic destruction.
- It makes no assumptions about the host framework.
- It has no mandatory dependency on our backend or on Twelve Data.
- It supports different web contexts and a future native renderer.

Twelve Data integration belongs outside the charting library. Do not expose
provider-specific payloads as the library's public data model.

Public packages build declarations and ESM output into `dist/`. Package
`exports` point only at built files. Do not require consumers to import from
`src/`. Do not add a heavy build system; TypeScript plus Vite is sufficient until
a real requirement appears.

---

## 6. Financial data correctness

These rules protect users from plausible-looking but false charts.

- Never fabricate prices, candles, volume or missing intervals.
- Never interpret repeated prices as duplicates solely because values match.
- Distinguish market event timestamps from server receive timestamps.
- Do not assume provider timestamps uniquely identify events.
- Handle duplicate and out-of-order events explicitly.
- Validate OHLC invariants: finite values, `high >= low`, open and close within
  the low-high range, valid bucket alignment, non-negative volume when present.
- Preserve UTC timestamps internally.
- Preserve relevant exchange timezone metadata when it becomes available.
- Never silently replace or discard valid historical data.
- Do not fabricate missing candles.
- Reconcile history and live updates after reconnects.
- Keep volume `null` or unavailable unless a valid source supplies it.
- Never use daily volume as per-candle volume.
- Never estimate or fabricate live volume.
- Document candle aggregation boundaries and finalisation rules.

### 6.1 Ordering and revision policy

- Transport sequence numbers identify missing/duplicate backend messages. They
  do not prove which candle state is newer.
- Candle revisions are monotonic per symbol/timeframe/bucket and are the
  authority for incremental candle updates.
- Duplicate revisions are ignored; lower revisions are stale and rejected.
- A higher revision may be accepted even when its market event time is older;
  the store records this outcome so integrity metrics remain honest.
- Never deduplicate history by matching prices. Only identical bucket identity
  is a duplicate-timestamp concern, and conflicts must be reported rather than
  guessed at.

### 6.2 Finality and aggregation

- A candle bucket is final only when the bucket's close has passed or the next
  bucket proves it closed.
- Price-tick aggregation creates OHLC from observed prices only.
- Repeated price ticks still advance candle revision.
- Empty buckets are skipped; gap counts are measurements, not candles.
- Tick-to-candle volume is always unavailable because the tested Twelve Data
  price feed does not provide trade volume.

### 6.3 History/live reconciliation

- Final history is never overwritten by conflicting final live data; the
  conflict is surfaced for source reconciliation.
- Non-final history may be advanced by live updates.
- A live update without volume must not erase a valid historical volume value.
- Overlap and conflict handling must be documented whenever it changes.

---

## 7. Rendering and performance

- Prioritise correctness and visual quality over feature count.
- Avoid framework-style state churn and unnecessary data copying.
- Render only the visible data range where practical.
- Use `requestAnimationFrame` for scheduled rendering.
- Coalesce updates so one live event does not create a frame backlog.
- Pointer movement should update the interaction overlay without unnecessarily
  redrawing historical candles.
- Handle device pixel ratio correctly, including backing-store size and context
  transforms.
- Avoid flicker, layout shifts and avoidable full-chart redraws.
- Clean up every listener, observer, animation frame, timer and resource owned
  by the library in `destroy()`. Destruction must be idempotent.
- Do not interfere with unrelated host-page resources.
- Ensure multiple chart instances do not share mutable state accidentally.

No performance claim may be made without an actual measurement on a documented
machine, dataset and build.

---

## 8. Interaction and portability

- Support mouse, pointer and touch interaction.
- Do not couple chart mathematics to browser input events.
- Keep coordinate mapping explicit (logical CSS pixels vs device pixels).
- Keep time and price scale calculations deterministic.
- Keep interaction state separate from rendering.
- Make the renderer replaceable in the future.
- Do not add browser-specific assumptions to chart-core.

---

## 9. Security

- Never hardcode API keys.
- Never expose Twelve Data secrets in frontend code.
- Never use Vite client-exposed environment variables (`VITE_*`) for server
  credentials.
- Keep secrets in server-side environment variables.
- Never print secret values in logs, reports, tests or commit messages.
- Never commit `.env` files. `.env.local` is ignored by Git and must be
  preserved byte-for-byte.
- `.env.example` must contain placeholders only.
- Do not read or copy the contents of `.env.local` into source files.

The existing `tools/ws-test.cjs` is a manual diagnostic. It prompts for a key at
runtime and must not be changed to read or log secrets.

---

## 10. Coding discipline

- Inspect before modifying.
- Modify only files relevant to the task.
- Do not silently remove functionality.
- Do not replace working code without justification.
- Do not add unnecessary dependencies.
- Prefer small, focused modules.
- Use strict TypeScript; avoid `any` unless justified in a comment.
- Document non-obvious financial calculations and ordering policies.
- Ask for approval before changing established architecture or public contracts.
- Keep source imports explicit (`.ts` in source, rewritten to `.js` by the
  build). Do not create a second lockfile or nested `node_modules`.
- Do not claim something was tested unless the command actually ran.
- Update documentation whenever architecture or public contracts change.

---

## 11. Verification commands

Run from the repository root using `npm.cmd` on Windows systems where the
PowerShell execution policy blocks `npm.ps1`.

```bash
npm run dev              # Vite demo app at http://localhost:5173
npm run dev:server       # build shared, then Node watch server
npm run build            # build libraries, server and web app
npm run typecheck        # strict typecheck, including tests
npm test                 # build libraries, then run Node test suite
npm run check:boundaries # dependency and chart-core platform guard
npm run check            # typecheck + boundaries + tests
```

The test runner uses Node's built-in `node:test` and native TypeScript type
stripping. Do not add Jest/Vitest or a DOM emulator unless a real testing need
is documented and approved.

---

## 12. Required completion report

Every implementation task must end with:

1. Changed files.
2. Dependencies added or removed and why.
3. Commands actually executed.
4. Actual test/build/typecheck results.
5. Known limitations.
6. Outstanding issues.
7. Architectural decisions made.

Never report a command as successful if it was not run successfully.

---

## 13. Current foundation state

Implemented in this foundation:

- npm workspace monorepo and strict TypeScript baseline.
- Provider-independent contracts for candles, timeframes, series, charts,
  events, integrity and the provisional public API.
- Pure market-data utilities with tests: validation, normalisation, sequencing,
  tick aggregation, reconciliation and in-memory storage.
- Pure chart-core mathematics with tests: linear/time/price scales, visible
  range, crosshair resolution, pan/zoom viewport, immutable state.
- Browser `ChartSurface` and pointer adapter foundation (canvas lifecycle, DPR,
  resize, RAF scheduling, cleanup) with no candle rendering.
- Minimal server health/metadata shell with no provider connection.
- Migrated Vite frontend scaffold.
- Root documentation and architecture guard.

Intentionally **not** implemented yet:

- Candlestick/axis/volume renderer.
- Full interaction engine.
- Twelve Data REST/WebSocket ingestion and normalisation.
- Server REST/WebSocket broadcasting.
- Reconnect/resync orchestration.
- Market Data Integrity Lens UI.
- Candle Intelligence Inspector.
- Deployment, auth, persistence and databases.

Do not begin these phases without an explicit task. Do not fake them with
placeholder market data.

---

## 14. Decision authority

Before changing any of the following, obtain approval and update the relevant
docs:

- Package names, responsibilities or dependency direction.
- Public data contracts or public API signatures.
- Timeframe set or candle bucket semantics.
- Volume policy.
- Duplicate/out-of-order/reconciliation policies.
- Rendering layer strategy.
- Backend event protocol.
- Licensing or publication metadata.

When in doubt, prefer a smaller change, preserve raw data and report the
uncertainty.
