import './style.css'
import type {
  Candle,
  FeedConnectionState,
  HistoryResponse,
  IntegritySnapshot,
  MarketStatus,
  Timeframe,
} from '@market-lens/shared'
import { TIMEFRAMES, isMarketEvent } from '@market-lens/shared'
import {
  calculateCandleAnalytics,
  type AnalyticsCandle,
  type CandleAnalytics,
} from '@market-lens/chart-core'
import { CandlestickChart, type HoveredCandleSelection } from '@market-lens/chart-renderer'

const SYMBOL = 'BTC/USD'
const rawApiBaseUrl: unknown = import.meta.env.VITE_API_BASE_URL
const API_BASE_URL =
  typeof rawApiBaseUrl === 'string' ? rawApiBaseUrl.trim().replace(/\/+$/, '') : ''

function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE_URL}${normalizedPath}`
}

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `<main class="shell"><header class="topbar"><a class="brand" href="#"><span class="brand-mark">M</span><span>MARKET<span class="brand-light">LENS</span></span></a><div class="top-meta"><span id="top-status-dot" class="status-dot" data-state="connecting"></span> <span id="stream-mode">CONNECTING STREAM</span> <span class="divider"></span> BTC / USD</div><div class="top-right">TWELVE DATA <span id="live-pill" class="live-pill" data-state="connecting">CONNECTING</span></div></header><section class="workspace"><aside class="rail"><span class="rail-active">◫</span><span>⌁</span><span>◷</span><span>⚙</span></aside><div class="content"><div class="heading-row"><div><div class="eyebrow">MARKET OVERVIEW <span>/</span> SPOT MARKETS</div><h1>Bitcoin <span class="muted-title">/ US Dollar</span></h1><div class="symbol-line"><span class="symbol">BTC/USD</span><span class="market-open"><i></i> 24/7 MARKET</span></div></div><div class="price-block"><span class="price-label">LATEST AVAILABLE PRICE</span><strong id="latest-price">—</strong><span id="price-time" class="price-time">Waiting for historical data</span></div></div><div class="toolbar"><div class="timeframes" id="timeframes"></div><div class="toolbar-right"><span id="stream-status" class="stream-status" data-state="connecting"><i></i><span>Connecting…</span></span><span class="toolbar-sep"></span><span class="timezone">UTC</span></div></div><section class="chart-card"><div class="chart-head"><div class="chart-head-left"><span class="chart-title">BTC/USD</span><span class="chart-unit">· USD</span><span id="chart-tf-badge" class="chart-tf-badge">1MIN</span><span id="tf-feedback" class="tf-feedback" aria-live="polite"></span></div><div class="chart-legend"><span><i class="bull"></i> Bullish</span><span><i class="bear"></i> Bearish</span></div></div><div class="chart-wrap"><div id="chart" class="chart"></div><div id="state" class="chart-state"><span class="spinner"></span><span>Loading historical candles…</span></div></div><div class="inspector-bar" aria-label="Candle Intelligence Inspector"><div class="inspector-summary"><span class="inspector-title">Candle Inspector</span><span id="inspector-dir" class="inspector-dir" data-dir="idle">Idle</span><span id="inspector-time" class="inspector-time">Hover a candlestick</span></div><div class="inspector-metrics"><div class="inspector-item"><span>Body</span><strong id="inspector-body" data-tone="muted">N/A</strong></div><div class="inspector-item"><span>Upper Wick</span><strong id="inspector-upper" data-tone="muted">N/A</strong></div><div class="inspector-item"><span>Lower Wick</span><strong id="inspector-lower" data-tone="muted">N/A</strong></div><div class="inspector-item"><span>Range</span><strong id="inspector-range" data-tone="muted">N/A</strong></div><div class="inspector-item"><span>Body / Range</span><strong id="inspector-body-pct" data-tone="muted">N/A</strong></div><div class="inspector-item"><span>ATR(14)</span><strong id="inspector-atr" data-tone="muted">N/A</strong></div><div class="inspector-item"><span>ATR Norm</span><strong id="inspector-atr-norm" data-tone="muted">N/A</strong></div></div></div><div class="chart-foot"><span>OHLC · UTC BUCKETS</span><span id="candle-count">— candles</span></div></section><section class="integrity-panel" aria-label="Market Data Integrity Lens"><div class="integrity-head"><div class="integrity-title-wrap"><span class="integrity-title">Market Data Integrity Lens</span><span class="integrity-sub">STREAM TELEMETRY</span></div><span id="integrity-badge" class="integrity-badge" data-tone="warning"><i></i><span>Connecting</span></span></div><div class="integrity-grid"><div class="integrity-cell"><span class="integrity-label">Feed Status</span><strong id="integrity-feed" class="integrity-value" data-tone="warning">Connecting</strong><span id="integrity-feed-note" class="integrity-meta">SSE stream</span></div><div class="integrity-cell"><span class="integrity-label">Last Update</span><strong id="integrity-last-update" class="integrity-value" data-tone="muted">—</strong><span id="integrity-last-age" class="integrity-meta">Awaiting update</span></div><div class="integrity-cell"><span class="integrity-label">Duplicate Events</span><strong id="integrity-duplicates" class="integrity-value" data-tone="muted">—</strong><span id="integrity-duplicates-meta" class="integrity-meta">Unavailable</span></div><div class="integrity-cell"><span class="integrity-label">Out-of-Order Rejected</span><strong id="integrity-ooo-rejected" class="integrity-value" data-tone="muted">—</strong><span id="integrity-ooo-meta" class="integrity-meta">Unavailable</span></div><div class="integrity-cell"><span class="integrity-label">Missing Sequences</span><strong id="integrity-missing-seq" class="integrity-value" data-tone="muted">—</strong><span id="integrity-missing-meta" class="integrity-meta">Unavailable</span></div><div class="integrity-cell"><span class="integrity-label">Detected Data Gaps</span><strong id="integrity-gaps" class="integrity-value" data-tone="muted">—</strong><span id="integrity-gaps-meta" class="integrity-meta">Unavailable</span></div></div></section><footer><span>MARKET LENS <b>FOUNDATION</b></span><span>Prices and candles provided by Twelve Data</span></footer></div></section></main>`

const chart = new CandlestickChart(document.querySelector<HTMLElement>('#chart')!, {
  timeframe: '1min',
  onHoverChange: (selection) => handleHoverChange(selection),
})
const stateEl = document.querySelector<HTMLDivElement>('#state')!
const timeframesEl = document.querySelector<HTMLDivElement>('#timeframes')!
const latestPriceEl = document.querySelector<HTMLElement>('#latest-price')!
const priceTimeEl = document.querySelector<HTMLElement>('#price-time')!
const candleCountEl = document.querySelector<HTMLElement>('#candle-count')!
const chartTfBadgeEl = document.querySelector<HTMLElement>('#chart-tf-badge')!
const tfFeedbackEl = document.querySelector<HTMLElement>('#tf-feedback')!
const topStatusDotEl = document.querySelector<HTMLElement>('#top-status-dot')!
const streamModeEl = document.querySelector<HTMLElement>('#stream-mode')!
const livePillEl = document.querySelector<HTMLElement>('#live-pill')!
const streamStatusEl = document.querySelector<HTMLElement>('#stream-status')!
const integrityBadgeEl = document.querySelector<HTMLElement>('#integrity-badge')!
const integrityFeedEl = document.querySelector<HTMLElement>('#integrity-feed')!
const integrityFeedNoteEl = document.querySelector<HTMLElement>('#integrity-feed-note')!
const integrityLastUpdateEl = document.querySelector<HTMLElement>('#integrity-last-update')!
const integrityLastAgeEl = document.querySelector<HTMLElement>('#integrity-last-age')!
const integrityDuplicatesEl = document.querySelector<HTMLElement>('#integrity-duplicates')!
const integrityDuplicatesMetaEl = document.querySelector<HTMLElement>('#integrity-duplicates-meta')!
const integrityOooRejectedEl = document.querySelector<HTMLElement>('#integrity-ooo-rejected')!
const integrityOooMetaEl = document.querySelector<HTMLElement>('#integrity-ooo-meta')!
const integrityMissingSeqEl = document.querySelector<HTMLElement>('#integrity-missing-seq')!
const integrityMissingMetaEl = document.querySelector<HTMLElement>('#integrity-missing-meta')!
const integrityGapsEl = document.querySelector<HTMLElement>('#integrity-gaps')!
const integrityGapsMetaEl = document.querySelector<HTMLElement>('#integrity-gaps-meta')!
const inspectorDirEl = document.querySelector<HTMLElement>('#inspector-dir')!
const inspectorTimeEl = document.querySelector<HTMLElement>('#inspector-time')!
const inspectorBodyEl = document.querySelector<HTMLElement>('#inspector-body')!
const inspectorUpperEl = document.querySelector<HTMLElement>('#inspector-upper')!
const inspectorLowerEl = document.querySelector<HTMLElement>('#inspector-lower')!
const inspectorRangeEl = document.querySelector<HTMLElement>('#inspector-range')!
const inspectorBodyPctEl = document.querySelector<HTMLElement>('#inspector-body-pct')!
const inspectorAtrEl = document.querySelector<HTMLElement>('#inspector-atr')!
const inspectorAtrNormEl = document.querySelector<HTMLElement>('#inspector-atr-norm')!

function formatPriceMetric(value: number | null): string {
  return value === null
    ? 'N/A'
    : `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function setInspectorMetric(el: HTMLElement, text: string, tone: 'bullish' | 'bearish' | 'neutral' | 'muted'): void {
  el.textContent = text
  el.dataset['tone'] = tone
}

function renderInspectorAnalytics(selection: HoveredCandleSelection | null, analytics: CandleAnalytics | null): void {
  if (!selection || !analytics) {
    inspectorDirEl.dataset['dir'] = 'idle'
    inspectorDirEl.textContent = 'Idle'
    inspectorTimeEl.textContent = 'Hover a candlestick'
    setInspectorMetric(inspectorBodyEl, 'N/A', 'muted')
    setInspectorMetric(inspectorUpperEl, 'N/A', 'muted')
    setInspectorMetric(inspectorLowerEl, 'N/A', 'muted')
    setInspectorMetric(inspectorRangeEl, 'N/A', 'muted')
    setInspectorMetric(inspectorBodyPctEl, 'N/A', 'muted')
    setInspectorMetric(inspectorAtrEl, 'N/A', 'muted')
    setInspectorMetric(inspectorAtrNormEl, 'N/A', 'muted')
    return
  }

  const { candle } = selection
  const direction: 'bullish' | 'bearish' | 'neutral' =
    candle.close > candle.open ? 'bullish' : candle.close < candle.open ? 'bearish' : 'neutral'
  const dirLabel = direction === 'bullish' ? 'Bullish' : direction === 'bearish' ? 'Bearish' : 'Neutral'

  inspectorDirEl.dataset['dir'] = direction
  inspectorDirEl.textContent = dirLabel
  inspectorTimeEl.textContent = `${utcTimeFormatter.format(candle.timestamp)} UTC`

  setInspectorMetric(inspectorBodyEl, formatPriceMetric(analytics.bodySize), analytics.bodySize === null ? 'muted' : direction)
  setInspectorMetric(inspectorUpperEl, formatPriceMetric(analytics.upperWick), analytics.upperWick === null ? 'muted' : 'neutral')
  setInspectorMetric(inspectorLowerEl, formatPriceMetric(analytics.lowerWick), analytics.lowerWick === null ? 'muted' : 'neutral')
  setInspectorMetric(inspectorRangeEl, formatPriceMetric(analytics.totalRange), analytics.totalRange === null ? 'muted' : 'neutral')
  setInspectorMetric(
    inspectorBodyPctEl,
    analytics.bodyToRangePercent === null ? 'N/A' : `${analytics.bodyToRangePercent.toFixed(1)}%`,
    analytics.bodyToRangePercent === null ? 'muted' : direction,
  )
  setInspectorMetric(inspectorAtrEl, formatPriceMetric(analytics.atr14), analytics.atr14 === null ? 'muted' : 'neutral')
  setInspectorMetric(
    inspectorAtrNormEl,
    analytics.atrNormalizedRange === null ? 'N/A' : `${analytics.atrNormalizedRange.toFixed(2)}×`,
    analytics.atrNormalizedRange === null ? 'muted' : 'neutral',
  )
}

function handleHoverChange(selection: HoveredCandleSelection | null): void {
  if (!selection) {
    renderInspectorAnalytics(null, null)
    return
  }
  const analytics = calculateCandleAnalytics(
    selection.candles as readonly AnalyticsCandle[],
    selection.candleIndex,
  )
  renderInspectorAnalytics(selection, analytics)
}

const utcTimeFormatter = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
})

const utcClockFormatter = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZone: 'UTC',
})

interface BufferedEvent {
  readonly kind: 'snapshot' | 'candle' | 'status' | 'integrity'
  readonly raw: string
}

interface SnapshotPayload {
  readonly candles: readonly Candle[]
  readonly streamId?: string
  readonly status?: MarketStatus
  readonly integrity?: IntegritySnapshot
}

let activeTimeframe: Timeframe = '1min'
let committedTimeframe: Timeframe | null = null
let requestedTimeframe: Timeframe = '1min'
let activeGeneration = 0
let activeAbortController: AbortController | null = null
let activeCleanupStream: (() => void) | null = null
let currentFeedState: FeedConnectionState = 'connecting'
let currentFeedNote: string | undefined
let currentIntegrity: IntegritySnapshot | null = null
let lastUpdateAt: number | null = null

timeframesEl.innerHTML = TIMEFRAMES.map(
  (tf) => `<button class="timeframe${tf === activeTimeframe ? ' selected' : ''}" data-timeframe="${tf}">${tf}</button>`,
).join('')

function formatAge(timestamp: number): string {
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSeconds < 2) return 'just now'
  if (diffSeconds < 60) return `${diffSeconds}s ago`
  const minutes = Math.floor(diffSeconds / 60)
  const seconds = diffSeconds % 60
  if (minutes < 60) return seconds > 0 ? `${minutes}m ${seconds}s ago` : `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  return remMinutes > 0 ? `${hours}h ${remMinutes}m ago` : `${hours}h ago`
}

function renderLastUpdate(): void {
  if (lastUpdateAt === null) {
    integrityLastUpdateEl.textContent = '—'
    integrityLastUpdateEl.dataset['tone'] = 'muted'
    integrityLastAgeEl.textContent = 'Awaiting update'
    return
  }
  integrityLastUpdateEl.textContent = `${utcClockFormatter.format(lastUpdateAt)} UTC`
  integrityLastUpdateEl.dataset['tone'] = 'healthy'
  integrityLastAgeEl.textContent = formatAge(lastUpdateAt)
}

function renderIntegrityPanel(): void {
  const feedLabels: Record<FeedConnectionState, string> = {
    connecting: 'Connecting',
    connected: 'Connected',
    reconnecting: 'Reconnecting',
    stale: 'Stale',
    disconnected: 'Disconnected',
  }
  const feedTone =
    currentFeedState === 'connected'
      ? 'healthy'
      : currentFeedState === 'disconnected'
        ? 'disconnected'
        : 'warning'

  integrityFeedEl.textContent = feedLabels[currentFeedState]
  integrityFeedEl.dataset['tone'] = feedTone
  integrityFeedNoteEl.textContent = currentFeedNote ?? 'SSE stream'

  renderLastUpdate()

  if (currentIntegrity === null) {
    integrityDuplicatesEl.textContent = '—'
    integrityDuplicatesEl.dataset['tone'] = 'muted'
    integrityDuplicatesMetaEl.textContent = 'Unavailable'

    integrityOooRejectedEl.textContent = '—'
    integrityOooRejectedEl.dataset['tone'] = 'muted'
    integrityOooMetaEl.textContent = 'Unavailable'

    integrityMissingSeqEl.textContent = '—'
    integrityMissingSeqEl.dataset['tone'] = 'muted'
    integrityMissingMetaEl.textContent = 'Unavailable'

    integrityGapsEl.textContent = '—'
    integrityGapsEl.dataset['tone'] = 'muted'
    integrityGapsMetaEl.textContent = 'Unavailable'
    integrityGapsMetaEl.removeAttribute('title')
  } else {
    const {
      duplicateEvents,
      outOfOrderApplied,
      outOfOrderRejected,
      missingSequenceEvents,
      gaps,
      lastSequence,
    } = currentIntegrity

    integrityDuplicatesEl.textContent = duplicateEvents.toLocaleString('en-US')
    integrityDuplicatesEl.dataset['tone'] = duplicateEvents > 0 ? 'warning' : 'healthy'
    integrityDuplicatesMetaEl.textContent = duplicateEvents > 0 ? 'Ignored duplicates' : 'No duplicates'

    integrityOooRejectedEl.textContent = outOfOrderRejected.toLocaleString('en-US')
    integrityOooRejectedEl.dataset['tone'] = outOfOrderRejected > 0 ? 'warning' : 'healthy'
    integrityOooMetaEl.textContent =
      outOfOrderApplied > 0 ? `${outOfOrderApplied} applied` : 'Stale rejected'

    integrityMissingSeqEl.textContent = missingSequenceEvents.toLocaleString('en-US')
    integrityMissingSeqEl.dataset['tone'] = missingSequenceEvents > 0 ? 'warning' : 'healthy'
    integrityMissingMetaEl.textContent =
      lastSequence !== null ? `Last seq #${lastSequence.toLocaleString('en-US')}` : 'Sequence tracking'

    if (gaps.length === 0) {
      integrityGapsEl.textContent = 'None'
      integrityGapsEl.dataset['tone'] = 'healthy'
      integrityGapsMetaEl.textContent = 'Continuous sequence'
      integrityGapsMetaEl.removeAttribute('title')
    } else {
      integrityGapsEl.textContent = `${gaps.length} ${gaps.length === 1 ? 'gap' : 'gaps'}`
      integrityGapsEl.dataset['tone'] = 'warning'
      const formattedRanges = gaps.map((gap) =>
        gap.fromSequence === gap.toSequence
          ? `#${gap.fromSequence}`
          : `#${gap.fromSequence}–${gap.toSequence}`,
      )
      const preview = formattedRanges.slice(0, 2).join(', ')
      integrityGapsMetaEl.textContent =
        formattedRanges.length > 2 ? `${preview} +${formattedRanges.length - 2}` : preview
      integrityGapsMetaEl.title = formattedRanges.join(', ')
    }
  }

  const hasIntegrityWarning =
    currentIntegrity !== null &&
    (currentIntegrity.missingSequenceEvents > 0 ||
      currentIntegrity.gaps.length > 0 ||
      currentIntegrity.outOfOrderRejected > 0)

  let badgeTone: 'healthy' | 'warning' | 'disconnected' = 'healthy'
  let badgeText = 'Healthy'
  if (currentFeedState === 'disconnected') {
    badgeTone = 'disconnected'
    badgeText = 'Disconnected'
  } else if (currentFeedState !== 'connected') {
    badgeTone = 'warning'
    badgeText = feedLabels[currentFeedState]
  } else if (hasIntegrityWarning) {
    badgeTone = 'warning'
    badgeText = 'Anomalies'
  }

  integrityBadgeEl.dataset['tone'] = badgeTone
  const badgeLabel = integrityBadgeEl.querySelector('span')
  if (badgeLabel) badgeLabel.textContent = badgeText
}

function recordUpdateTimestamp(timestamp: number | null): void {
  if (timestamp === null || !Number.isFinite(timestamp)) return
  if (lastUpdateAt === null || timestamp > lastUpdateAt) {
    lastUpdateAt = timestamp
    renderLastUpdate()
  }
}

function setConnectionStatus(feed: FeedConnectionState, note?: string): void {
  const labels: Record<FeedConnectionState, { pill: string; mode: string; toolbar: string }> = {
    connecting: { pill: 'CONNECTING', mode: 'CONNECTING STREAM', toolbar: 'Connecting…' },
    connected: { pill: 'LIVE', mode: 'LIVE MARKET STREAM', toolbar: 'Live' },
    reconnecting: { pill: 'RECONNECTING', mode: 'RECONNECTING STREAM', toolbar: 'Reconnecting…' },
    stale: { pill: 'STALE', mode: 'STALE MARKET FEED', toolbar: 'Stale' },
    disconnected: { pill: 'OFFLINE', mode: 'STREAM OFFLINE', toolbar: 'Offline' },
  }
  const text = labels[feed]
  currentFeedState = feed
  currentFeedNote = note
  topStatusDotEl.dataset['state'] = feed
  livePillEl.dataset['state'] = feed
  livePillEl.textContent = text.pill
  streamModeEl.textContent = text.mode
  streamStatusEl.dataset['state'] = feed
  const statusLabel = streamStatusEl.querySelector('span')
  if (statusLabel) statusLabel.textContent = text.toolbar
  if (note) {
    streamStatusEl.title = note
    livePillEl.title = note
  } else {
    streamStatusEl.removeAttribute('title')
    livePillEl.removeAttribute('title')
  }
  renderIntegrityPanel()
}

function updateSummaryUi(): void {
  const count = chart.getCandleCount()
  const latest = chart.getLatestCandle()
  latestPriceEl.textContent = latest
    ? `$${latest.close.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : '—'
  priceTimeEl.textContent = latest ? `${utcTimeFormatter.format(latest.timestamp)} UTC` : 'No candles returned'
  candleCountEl.textContent = `${count} candles`
  stateEl.className = count > 0 ? 'chart-state hidden' : 'chart-state empty'
  stateEl.textContent = count > 0 ? '' : 'No historical candles are available for this interval.'
}

function isValidCandle(value: unknown, timeframe: Timeframe): value is Candle {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  const volume = record['volume']
  return (
    record['symbol'] === SYMBOL &&
    record['timeframe'] === timeframe &&
    typeof record['timestamp'] === 'number' &&
    Number.isSafeInteger(record['timestamp']) &&
    record['timestamp'] >= 0 &&
    typeof record['open'] === 'number' &&
    Number.isFinite(record['open']) &&
    typeof record['high'] === 'number' &&
    Number.isFinite(record['high']) &&
    typeof record['low'] === 'number' &&
    Number.isFinite(record['low']) &&
    typeof record['close'] === 'number' &&
    Number.isFinite(record['close']) &&
    (volume === null || (typeof volume === 'number' && Number.isFinite(volume) && volume >= 0)) &&
    typeof record['isFinal'] === 'boolean'
  )
}

function isValidStatus(value: unknown): value is MarketStatus {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  const feed = record['feed']
  return (
    record['symbol'] === SYMBOL &&
    (feed === 'connecting' ||
      feed === 'connected' ||
      feed === 'reconnecting' ||
      feed === 'stale' ||
      feed === 'disconnected')
  )
}

function isValidIntegritySnapshot(value: unknown): value is IntegritySnapshot {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  const gaps = record['gaps']
  const lastSequence = record['lastSequence']
  const lastReconciledAt = record['lastReconciledAt']
  if (
    !(
      record['symbol'] === SYMBOL &&
      typeof record['duplicateEvents'] === 'number' &&
      Number.isSafeInteger(record['duplicateEvents']) &&
      record['duplicateEvents'] >= 0 &&
      typeof record['outOfOrderApplied'] === 'number' &&
      Number.isSafeInteger(record['outOfOrderApplied']) &&
      record['outOfOrderApplied'] >= 0 &&
      typeof record['outOfOrderRejected'] === 'number' &&
      Number.isSafeInteger(record['outOfOrderRejected']) &&
      record['outOfOrderRejected'] >= 0 &&
      typeof record['missingSequenceEvents'] === 'number' &&
      Number.isSafeInteger(record['missingSequenceEvents']) &&
      record['missingSequenceEvents'] >= 0 &&
      Array.isArray(gaps) &&
      (lastSequence === null ||
        (typeof lastSequence === 'number' && Number.isSafeInteger(lastSequence) && lastSequence >= 0)) &&
      (lastReconciledAt === null || (typeof lastReconciledAt === 'number' && Number.isFinite(lastReconciledAt)))
    )
  ) {
    return false
  }
  return gaps.every(
    (gap) =>
      typeof gap === 'object' &&
      gap !== null &&
      typeof (gap as Record<string, unknown>)['fromSequence'] === 'number' &&
      typeof (gap as Record<string, unknown>)['toSequence'] === 'number',
  )
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

function parseSnapshot(raw: string, timeframe: Timeframe): SnapshotPayload | null {
  const parsed = parseJson(raw)
  if (typeof parsed !== 'object' || parsed === null) return null
  const record = parsed as Record<string, unknown>
  if (typeof record['symbol'] === 'string' && record['symbol'] !== SYMBOL) return null
  if (typeof record['timeframe'] === 'string' && record['timeframe'] !== timeframe) return null

  const candles: Candle[] = []
  if (Array.isArray(record['candles'])) {
    for (const item of record['candles']) {
      if (isValidCandle(item, timeframe)) candles.push(item)
    }
  }
  for (const key of ['activeCandle', 'latestCandle', 'candle'] as const) {
    const candidate = record[key]
    if (isValidCandle(candidate, timeframe)) candles.push(candidate)
  }

  return {
    candles,
    streamId: typeof record['streamId'] === 'string' ? record['streamId'] : undefined,
    status: isValidStatus(record['status']) ? record['status'] : undefined,
    integrity: isValidIntegritySnapshot(record['integrity']) ? record['integrity'] : undefined,
  }
}

function setTimeframeButtons(selected: Timeframe): void {
  for (const button of timeframesEl.querySelectorAll<HTMLButtonElement>('.timeframe')) {
    button.classList.toggle('selected', button.dataset['timeframe'] === selected)
  }
}

function setTimeframeFeedback(mode: 'idle' | 'loading' | 'error', message?: string): void {
  if (mode === 'idle') {
    tfFeedbackEl.className = 'tf-feedback'
    tfFeedbackEl.textContent = ''
    delete tfFeedbackEl.dataset['tone']
    return
  }
  tfFeedbackEl.className = 'tf-feedback visible'
  tfFeedbackEl.dataset['tone'] = mode
  if (mode === 'loading') {
    tfFeedbackEl.innerHTML = '<span class="mini-spinner"></span><span></span>'
    const label = tfFeedbackEl.querySelector('span:last-child')
    if (label) label.textContent = message ?? 'Loading…'
  } else {
    tfFeedbackEl.textContent = message ?? 'Switch failed'
  }
}

function cleanupSession(): void {
  activeAbortController?.abort()
  activeAbortController = null
  activeCleanupStream?.()
  activeCleanupStream = null
}

async function selectTimeframe(timeframe: Timeframe, reconnectOnly = false): Promise<void> {
  const hasRetainedData = committedTimeframe !== null && chart.getCandleCount() > 0
  const generation = ++activeGeneration
  requestedTimeframe = timeframe
  activeTimeframe = timeframe
  cleanupSession()
  setTimeframeButtons(timeframe)

  if (!hasRetainedData) {
    stateEl.className = 'chart-state'
    stateEl.innerHTML = '<span class="spinner"></span><span>Loading historical candles…</span>'
    chartTfBadgeEl.textContent = timeframe.toUpperCase()
    setTimeframeFeedback('idle')
    currentIntegrity = null
    lastUpdateAt = null
    setConnectionStatus('connecting')
  } else if (!reconnectOnly) {
    setTimeframeFeedback('loading', `Loading ${timeframe}…`)
  }

  const abortController = new AbortController()
  activeAbortController = abortController

  let historySettled = reconnectOnly
  let currentStreamId: string | null = null
  const revisions = new Map<number, number>()
  const pendingEvents: BufferedEvent[] = []

  const isCurrentSession = (): boolean =>
    generation === activeGeneration && activeTimeframe === timeframe

  const syncStreamId = (streamId: string): void => {
    if (currentStreamId !== streamId) {
      currentStreamId = streamId
      revisions.clear()
    }
  }

  const applyIntegrity = (integrity: IntegritySnapshot): void => {
    currentIntegrity = integrity
    renderIntegrityPanel()
  }

  const applyStatusEvent = (raw: string): void => {
    const parsed = parseJson(raw)
    if (!isMarketEvent(parsed) || parsed.type !== 'market.status' || parsed.symbol !== SYMBOL) return
    recordUpdateTimestamp(parsed.status.lastEventAt)
    setConnectionStatus(parsed.status.feed, parsed.status.note)
  }

  const applyIntegrityEvent = (raw: string): void => {
    const parsed = parseJson(raw)
    if (!isMarketEvent(parsed) || parsed.type !== 'integrity.update' || parsed.symbol !== SYMBOL) return
    recordUpdateTimestamp(parsed.receivedAt)
    applyIntegrity(parsed.integrity)
  }

  const applySnapshot = (raw: string): void => {
    const snapshot = parseSnapshot(raw, timeframe)
    if (!snapshot) return
    if (snapshot.streamId) syncStreamId(snapshot.streamId)
    if (snapshot.status) {
      recordUpdateTimestamp(snapshot.status.lastEventAt)
      setConnectionStatus(snapshot.status.feed, snapshot.status.note)
    }
    if (snapshot.integrity) applyIntegrity(snapshot.integrity)
    if (chart.mergeCandles(snapshot.candles, timeframe)) {
      updateSummaryUi()
    }
  }

  const applyCandleEvent = (raw: string): void => {
    const parsed = parseJson(raw)
    if (!isMarketEvent(parsed)) return
    if (parsed.type !== 'candle.update' && parsed.type !== 'candle.final') return
    if (parsed.symbol !== SYMBOL || parsed.timeframe !== timeframe) return

    recordUpdateTimestamp(parsed.receivedAt)
    syncStreamId(parsed.streamId)
    const previousRevision = revisions.get(parsed.candle.timestamp)
    if (previousRevision !== undefined && parsed.revision <= previousRevision) return
    revisions.set(parsed.candle.timestamp, parsed.revision)

    if (chart.applyCandle(parsed.candle)) {
      updateSummaryUi()
    }
  }

  const eventSource = new EventSource(apiUrl(`/api/stream?timeframe=${encodeURIComponent(timeframe)}`))

  const onOpen = (): void => {
    if (!isCurrentSession()) return
    setConnectionStatus('connected')
  }

  const onError = (): void => {
    if (!isCurrentSession()) return
    setConnectionStatus(eventSource.readyState === EventSource.CLOSED ? 'disconnected' : 'reconnecting')
  }

  const onMarketStatus = (event: MessageEvent<string>): void => {
    if (!isCurrentSession()) return
    if (!historySettled) {
      pendingEvents.push({ kind: 'status', raw: event.data })
      return
    }
    applyStatusEvent(event.data)
  }

  const onIntegrityUpdate = (event: MessageEvent<string>): void => {
    if (!isCurrentSession()) return
    if (!historySettled) {
      pendingEvents.push({ kind: 'integrity', raw: event.data })
      return
    }
    applyIntegrityEvent(event.data)
  }

  const onSnapshot = (event: MessageEvent<string>): void => {
    if (!isCurrentSession()) return
    if (!historySettled) {
      pendingEvents.push({ kind: 'snapshot', raw: event.data })
      return
    }
    applySnapshot(event.data)
  }

  const onCandle = (event: MessageEvent<string>): void => {
    if (!isCurrentSession()) return
    if (!historySettled) {
      pendingEvents.push({ kind: 'candle', raw: event.data })
      return
    }
    applyCandleEvent(event.data)
  }

  eventSource.addEventListener('open', onOpen)
  eventSource.addEventListener('error', onError)
  eventSource.addEventListener('market.status', onMarketStatus as EventListener)
  eventSource.addEventListener('integrity.update', onIntegrityUpdate as EventListener)
  eventSource.addEventListener('snapshot', onSnapshot as EventListener)
  eventSource.addEventListener('candle.update', onCandle as EventListener)
  eventSource.addEventListener('candle.final', onCandle as EventListener)

  activeCleanupStream = () => {
    eventSource.removeEventListener('open', onOpen)
    eventSource.removeEventListener('error', onError)
    eventSource.removeEventListener('market.status', onMarketStatus as EventListener)
    eventSource.removeEventListener('integrity.update', onIntegrityUpdate as EventListener)
    eventSource.removeEventListener('snapshot', onSnapshot as EventListener)
    eventSource.removeEventListener('candle.update', onCandle as EventListener)
    eventSource.removeEventListener('candle.final', onCandle as EventListener)
    eventSource.close()
  }

  const flushPending = (): void => {
    for (const buffered of pendingEvents) {
      if (buffered.kind === 'snapshot') applySnapshot(buffered.raw)
      else if (buffered.kind === 'candle') applyCandleEvent(buffered.raw)
      else if (buffered.kind === 'status') applyStatusEvent(buffered.raw)
      else applyIntegrityEvent(buffered.raw)
    }
    pendingEvents.length = 0
  }

  if (reconnectOnly) return

  try {
    const response = await fetch(
      apiUrl(`/api/history?symbol=BTC%2FUSD&timeframe=${encodeURIComponent(timeframe)}`),
      { signal: abortController.signal },
    )
    const payload: unknown = await response.json()
    if (!isCurrentSession()) return
    if (!response.ok) {
      const message =
        typeof payload === 'object' && payload !== null && 'message' in payload
          ? String(payload.message)
          : 'Historical data could not be loaded.'
      throw new Error(message)
    }

    const result = payload as HistoryResponse
    committedTimeframe = timeframe
    chartTfBadgeEl.textContent = timeframe.toUpperCase()
    setTimeframeFeedback('idle')
    currentIntegrity = result.integrity ?? null
    chart.setHistory(result.candles, timeframe)
    if (result.streamId) syncStreamId(result.streamId)
    historySettled = true
    flushPending()
    updateSummaryUi()
    renderIntegrityPanel()
  } catch (error) {
    if (abortController.signal.aborted || !isCurrentSession()) return
    if (hasRetainedData && committedTimeframe !== null) {
      setTimeframeFeedback('error', `${timeframe} failed · showing ${committedTimeframe}`)
      void selectTimeframe(committedTimeframe, true)
      return
    }
    historySettled = true
    chart.setHistory([], timeframe)
    flushPending()
    if (chart.getCandleCount() > 0) {
      committedTimeframe = timeframe
      updateSummaryUi()
    } else {
      latestPriceEl.textContent = '—'
      priceTimeEl.textContent = 'Price unavailable'
      candleCountEl.textContent = '0 candles'
      stateEl.className = 'chart-state error'
      stateEl.textContent = error instanceof Error ? error.message : 'Historical data could not be loaded.'
    }
  }
}

timeframesEl.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-timeframe]')
  const next = button?.dataset['timeframe']
  if (next && TIMEFRAMES.includes(next as Timeframe)) {
    if (next === requestedTimeframe && next === committedTimeframe) return
    void selectTimeframe(next as Timeframe)
  }
})

void selectTimeframe(activeTimeframe)

const ageTimer = window.setInterval(renderLastUpdate, 1000)

window.addEventListener(
  'pagehide',
  () => {
    window.clearInterval(ageTimer)
    activeGeneration++
    cleanupSession()
    chart.destroy()
  },
  { once: true },
)
