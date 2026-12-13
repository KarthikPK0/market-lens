# Market Lens

A precision-first, framework-independent real-time financial charting library,
with a vanilla TypeScript demonstration application built for the Twelve Data
Hackathon.

> **Status: historical and live data backend MVP.** The demo loads Twelve Data
> BTC/USD history and renders Canvas 2D candles. The server also aggregates its
> price stream and exposes canonical updates by SSE. No sample market data is
> served or fabricated.

---

## Why this exists

The hackathon requires a chart engine built from scratch, not a wrapper around an
existing charting library. Market Lens is therefore split into reusable packages:

- a platform-free chart core (state, scales, geometry, interaction math);
- provider-independent market-data processing (validation, aggregation,
  ordering, reconciliation);
- a browser Canvas 2D renderer;
- a server that will own Twelve Data integration and credentials;
- a demo app that consumes the library through its public API.

The library is the primary product. The demo is its first integration.

---

## Technology

- TypeScript (strict) and vanilla JavaScript/TypeScript only
- npm workspaces monorepo
- Canvas 2D rendering (no third-party chart engine)
- Node.js built-in test runner (`node:test`)
- Vite for the demo web app
- Node built-in HTTP server for the backend shell

No React, Vue, Angular, Chart.js, TradingView Lightweight Charts, uPlot,
Highcharts, amCharts, ECharts or D3 chart engine is present.

---

## Workspace overview

| Package | Purpose |
| --- | --- |
| `@market-lens/shared` | Candle, timeframe, series, chart API, event and integrity contracts |
| `@market-lens/market-data` | Validation, normalisation, tick aggregation, sequencing, reconciliation, in-memory store |
| `@market-lens/chart-core` | Pure scales, visible range, crosshair, pan/zoom and immutable chart state |
| `@market-lens/chart-renderer` | Browser canvas lifecycle, DPR/resize, RAF scheduling, pointer adapter |
| `@market-lens/server` | Node backend shell; future Twelve Data ingestion and API |
| `@market-lens/web` | Vite demo application shell |

Dependency direction is acyclic and checked mechanically. See
[`docs/architecture.md`](./docs/architecture.md).

---

## Getting started

Requirements:

- Node.js `>=22.12.0` (verified on Node `24.12.0`)
- npm `11.x` (verified with `11.6.2`)

On Windows systems where PowerShell blocks `npm.ps1`, use `npm.cmd`. Set
`TWELVE_DATA_API_KEY` in the server process environment, then start the server
and web app in separate terminals:

```powershell
$env:TWELVE_DATA_API_KEY = "your Twelve Data API key"
npm.cmd run dev:server
```

```powershell
npm.cmd run dev
```

The web app runs at `http://localhost:5173` and proxies `/api` requests to the
server at `http://127.0.0.1:8787`. The server does not load `.env.local` itself.
Health check: `http://127.0.0.1:8787/api/health`.

---

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite demo app |
| `npm run dev:server` | Build shared contracts, then run the Node server in watch mode |
| `npm run build` | Build library packages, server and web app |
| `npm run typecheck` | Strict TypeScript check for all workspaces, including tests |
| `npm test` | Build libraries, then run the `node:test` suite |
| `npm run check:boundaries` | Verify workspace names, acyclic dependencies, prohibited deps and chart-core purity |
| `npm run check` | Typecheck + boundaries + tests |
| `npm run preview` | Preview the built web app |

Commands are run from the repository root. Only commands actually configured are
listed; verification results are reported at the end of each implementation task.

---

## Current implementation status

### Implemented

- npm workspace structure and strict TypeScript baseline.
- Canonical, provider-independent data contracts.
- Candle validation and OHLC invariant checks.
- Stable history sorting, duplicate-timestamp reporting, atomic history rejection.
- Backend sequence tracking and measured integrity counters.
- Price-tick aggregation with UTC buckets, finalisation and gap counting.
- History/live reconciliation with final-history protection.
- In-memory candle store with revision gating and defensive reads.
- Pure linear/time/price scales, visible-range lookup, crosshair resolution and
  pan/zoom viewport math.
- Browser `ChartSurface`: two canvases, device-pixel-ratio handling including a
  `matchMedia` watcher, resize observation, coalesced `requestAnimationFrame`
  draws and idempotent cleanup.
- Browser pointer coordinate adapter with listener cleanup.
- Canvas 2D candle, price-axis and time-axis rendering with timeframe controls.
- Twelve Data historical BTC/USD retrieval and `GET /api/history`.
- Server-only Twelve Data price WebSocket, candle aggregation, reconnect
  reconciliation, and `GET /api/stream` SSE events.
- Minimal server health/metadata endpoints.
- Existing Vite frontend migrated to `apps/web`.
- Automated package tests and targeted history-provider adapter tests.

### Not implemented yet

- Volume rendering (volume is unavailable when the provider omits it).
- Full pan/zoom/crosshair interaction engine.
- Frontend subscription to the live SSE endpoint.
- Full gapless recovery beyond the provider history window.
- Market Data Integrity Lens UI.
- Candle Intelligence Inspector.
- Deployment, authentication, persistence.

---

## Planned runtime architecture

```
Twelve Data REST + WebSocket
            │ (server only; secrets stay server-side)
            ▼
   @market-lens/server
   normalise → validate → sequence → integrity
            │ canonical events
            ▼
   @market-lens/web (demo)
            │ public API
            ▼
 @market-lens/chart-renderer (Canvas 2D)
            │ pure geometry/state
            ▼
    @market-lens/chart-core
```

The chart library does not import the server. It can be used with any host that
provides canonical candles and incremental updates.

---

## Original capabilities (planned)

### Market Data Integrity Lens

Surfaces measured feed quality: connection state, stale/reconnecting status,
duplicate and out-of-order counts, sequence gaps, missing intervals and
reconciliation state. No invented health scores or thresholds.

### Candle Intelligence Inspector

Shows body and wick sizes, body-to-range percentage, ATR-normalised range and —
only with a reliable volume source — relative volume. Unavailable inputs remain
unavailable; they are never estimated.

Details and rationale: [`docs/research-decisions.md`](./docs/research-decisions.md).

---

## Data and volume policy

- UTC timestamps internally; bucket-start candles.
- Repeated prices are valid events, not duplicates.
- Duplicates/revisions are handled explicitly; no price-based deduplication.
- Missing candles and intervals are never fabricated.
- Final history is not overwritten by conflicting live data.
- Volume stays `null` unless a validated source supplies it.
- The tested Twelve Data price feed supplies **no trade volume**; `day_volume`
  is never used as candle volume.

Full contracts: [`docs/data-contracts.md`](./docs/data-contracts.md).

---

## Project documentation

- [`AGENTS.md`](./AGENTS.md) — mandatory rules and completion-report standard.
- [`docs/architecture.md`](./docs/architecture.md) — layers, portability,
  rendering, distribution.
- [`docs/data-contracts.md`](./docs/data-contracts.md) — candle/timeframe model,
  ordering, protocol and data hygiene.
- [`docs/public-api.md`](./docs/public-api.md) — provisional public API design.
- [`docs/research-decisions.md`](./docs/research-decisions.md) — research basis,
  alternatives, product judgment, open validation.

---

## Security

- Provider secrets stay server-side.
- Never add provider keys to frontend code or `VITE_*` variables.
- `.env.local` is ignored by Git and preserved byte-for-byte.
- `.env.example` contains placeholders only.
- `tools/ws-test.cjs` is a preserved manual diagnostic that prompts for a key at
  runtime and does not log it.

---

## Known limitations

- No chart is drawn yet; the renderer foundation is a surface/lifecycle shell.
- No live feed or backend pipeline exists yet.
- No performance benchmark has been run. Do not cite performance numbers until a
  documented measurement exists.
- Server endpoints return health/metadata only.
- The web app still contains the migrated Vite scaffold; the product UI is the
  next phase.
- Device-pixel-ratio changes are detected through a `matchMedia` watcher unless an
  explicit pixel-ratio override is supplied; browsers without `matchMedia` update
  the ratio on the next resize event or explicit `resize()`.
- Exchange session/time-zone metadata and daily rollover policy are not modelled.
- The public API is provisional and not published to npm.

---

## License

License not yet determined. Packages currently declare `UNLICENSED`. Do not
publish. See [`LICENSE`](./LICENSE).
