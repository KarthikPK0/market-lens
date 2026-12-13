import type { Candle, CandleFinalEvent, CandleUpdateEvent, HistoryResponse, IntegritySnapshot, MarketEvent, MarketStatusEvent, Timeframe } from "@market-lens/shared";
import { TIMEFRAMES, timeframeToMilliseconds } from "@market-lens/shared";
import { InMemoryCandleStore, IntegrityTracker, PriceCandleAggregator, SequenceTracker, reconcileHistoryWithLive, type PriceTick } from "@market-lens/market-data";
import { getHistory } from "./history.ts";

const PROVIDER_URL = "wss://ws.twelvedata.com/v1/quotes/price?apikey=";
const SYMBOL = "BTC/USD";

interface SocketMessage { readonly data: unknown }
export interface ProviderSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event?: SocketMessage) => void): void;
}

export interface LiveSnapshot {
  readonly type: "snapshot";
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly candles: readonly Candle[];
  readonly streamId: string;
  readonly throughSequence: number;
  readonly integrity: IntegritySnapshot;
}

export type LiveStreamMessage = MarketEvent | LiveSnapshot;
export type LiveListener = (message: LiveStreamMessage) => void;

export interface LivePipelineOptions {
  readonly apiKey: string;
  readonly createSocket?: (url: string) => ProviderSocket;
  readonly now?: () => number;
  readonly reconnectBaseMs?: number;
  readonly maxReconnectMs?: number;
  readonly fetchHistory?: (timeframe: Timeframe, apiKey: string) => Promise<HistoryResponse>;
}

function defaultSocket(url: string): ProviderSocket {
  return new WebSocket(url) as unknown as ProviderSocket;
}

function parsePriceEvent(value: unknown, receivedAt: number): PriceTick | null {
  if (typeof value !== "object" || value === null) return null;
  const data = value as Record<string, unknown>;
  if (data["event"] !== "price" || data["symbol"] !== SYMBOL) return null;
  const rawTime = typeof data["timestamp"] === "string" ? Number(data["timestamp"]) : data["timestamp"];
  const rawPrice = typeof data["price"] === "string" ? Number(data["price"]) : data["price"];
  if (typeof rawTime !== "number" || !Number.isFinite(rawTime) || rawTime <= 0 || typeof rawPrice !== "number" || !Number.isFinite(rawPrice) || rawPrice <= 0) return null;
  const timestamp = rawTime < 100_000_000_000 ? rawTime * 1_000 : rawTime;
  if (!Number.isSafeInteger(timestamp)) return null;
  return { symbol: SYMBOL, price: rawPrice, timestamp, receivedAt };
}

/** Server-owned Twelve Data connection, canonical candle store, and event stream. */
export class LiveMarketPipeline {
  readonly streamId = `market-lens-btc-usd-${Date.now()}`;
  private readonly socketFactory: (url: string) => ProviderSocket;
  private readonly now: () => number;
  private readonly baseDelay: number;
  private readonly maxDelay: number;
  private readonly store = new InMemoryCandleStore();
  private readonly sequence = new SequenceTracker();
  private readonly integrity = new IntegrityTracker();
  private readonly aggregators = new Map<Timeframe, PriceCandleAggregator>();
  private readonly listeners = new Set<LiveListener>();
  private socket: ProviderSocket | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private finalizeTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private stopped = true;
  private connectedBefore = false;
  private status: "connecting" | "connected" | "reconnecting" | "disconnected" = "disconnected";
  private lastEventAt: number | null = null;
  private readonly options: LivePipelineOptions;

  constructor(options: LivePipelineOptions) {
    this.options = options;
    this.socketFactory = options.createSocket ?? defaultSocket;
    this.now = options.now ?? Date.now;
    this.baseDelay = options.reconnectBaseMs ?? 1_000;
    this.maxDelay = options.maxReconnectMs ?? 30_000;
    for (const timeframe of TIMEFRAMES) this.aggregators.set(timeframe, new PriceCandleAggregator({ symbol: SYMBOL, timeframe }));
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.status = this.connectedBefore ? "reconnecting" : "connecting";
    this.emitStatus();
    this.finalizeTimer = setInterval(() => this.finalizeClosedCandles(), 1_000);
    this.connect();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    if (this.finalizeTimer !== null) clearInterval(this.finalizeTimer);
    this.reconnectTimer = null; this.heartbeatTimer = null; this.finalizeTimer = null;
    const socket = this.socket; this.socket = null;
    if (socket && socket.readyState < 2) socket.close();
    this.status = "disconnected";
    this.emitStatus();
  }

  subscribe(listener: LiveListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot(timeframe: Timeframe): LiveSnapshot {
    return { type: "snapshot", symbol: SYMBOL, timeframe, candles: this.store.getCandles(SYMBOL, timeframe), streamId: this.streamId, throughSequence: this.sequence.lastSequence ?? 0, integrity: this.integrity.snapshot(SYMBOL) };
  }

  get connectionState(): string { return this.status; }

  private connect(): void {
    if (this.stopped) return;
    let socket: ProviderSocket;
    try {
      socket = this.socketFactory(PROVIDER_URL + encodeURIComponent(this.options.apiKey));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.addEventListener("open", () => {
      if (this.stopped || this.socket !== socket) return;
      this.reconnectAttempt = 0;
      this.status = "connected";
      socket.send(JSON.stringify({ action: "subscribe", params: { symbols: SYMBOL } }));
      this.heartbeatTimer = setInterval(() => {
        if (socket.readyState === 1) socket.send(JSON.stringify({ action: "heartbeat" }));
      }, 10_000);
      this.emitStatus();
      if (this.connectedBefore) void this.reconcileAfterReconnect();
      this.connectedBefore = true;
    });
    socket.addEventListener("message", (event) => this.onMessage(socket, event?.data));
    socket.addEventListener("error", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
      socket.close();
      this.scheduleReconnect();
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
      if (!this.stopped) this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer !== null) return;
    this.status = this.connectedBefore ? "reconnecting" : "connecting";
    this.emitStatus();
    const delay = Math.min(this.maxDelay, this.baseDelay * 2 ** Math.min(this.reconnectAttempt, 10));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private onMessage(socket: ProviderSocket, raw: unknown): void {
    if (socket !== this.socket || typeof raw !== "string") return;
    let value: unknown;
    try { value = JSON.parse(raw); } catch { return; }
    const tick = parsePriceEvent(value, this.now());
    if (tick === null) return;
    this.lastEventAt = tick.timestamp;
    for (const timeframe of TIMEFRAMES) {
      const aggregator = this.aggregators.get(timeframe);
      if (!aggregator) continue;
      const result = aggregator.applyTick(tick);
      if (result.status === "late") {
        this.integrity.recordOutOfOrderEvent(false);
        continue;
      }
      if (result.status === "invalid") continue;
      if (result.finalized && result.finalizedRevision !== null) this.publishCandle(result.finalized, result.finalizedRevision, tick.timestamp, tick.receivedAt, true);
      if (result.candle) this.publishCandle(result.candle, result.revision, tick.timestamp, tick.receivedAt, false);
    }
  }

  private publishCandle(candle: Candle, revision: number, eventTime: number, receivedAt: number, final: boolean): void {
    const stored = this.store.applyUpdate(SYMBOL, candle.timeframe, { candle, revision, eventTime, receivedAt });
    if (stored.status !== "applied") return;
    if (stored.outOfOrderApplied) this.integrity.recordOutOfOrderEvent(true);
    const sequence = (this.sequence.lastSequence ?? -1) + 1;
    const decision = this.sequence.accept(sequence);
    this.integrity.setLastSequence(sequence);
    if (decision.missingEvents > 0) this.integrity.recordSequenceGap(sequence - decision.missingEvents, sequence - 1);
    const event: CandleUpdateEvent | CandleFinalEvent = {
      type: final ? "candle.final" : "candle.update", streamId: this.streamId, sequence,
      symbol: SYMBOL, timeframe: candle.timeframe, eventTime, receivedAt, revision, candle: stored.candle ?? candle,
    };
    this.broadcast(event);
  }

  private finalizeClosedCandles(): void {
    const now = this.now();
    for (const aggregator of this.aggregators.values()) {
      const finalized = aggregator.finalize(now);
      if (finalized) this.publishCandle(finalized.candle, finalized.revision, finalized.candle.timestamp + timeframeToMilliseconds(finalized.candle.timeframe), now, true);
    }
  }

  private async reconcileAfterReconnect(): Promise<void> {
    for (const timeframe of TIMEFRAMES) {
      try {
        const history = await (this.options.fetchHistory ?? getHistory)(timeframe, this.options.apiKey);
        if (this.stopped) return;
        const live = this.store.getCandles(SYMBOL, timeframe).map((candle) => ({ candle, revision: this.store.getOpenCandleRevision(SYMBOL, timeframe, candle.timestamp) ?? 1, eventTime: candle.timestamp, receivedAt: this.now() }));
        const reconciled = reconcileHistoryWithLive(history.candles, live, { expectedSeries: { symbol: SYMBOL, timeframe } });
        const result = this.store.setHistory(SYMBOL, timeframe, reconciled.candles);
        if (result.status === "accepted") {
          this.integrity.markReconciled(this.now());
          this.broadcast(this.snapshot(timeframe));
        }
      } catch {
        // Preserve valid in-memory candles; a later reconnect can retry history reconciliation.
      }
    }
  }

  private emitStatus(): void {
    const receivedAt = this.now();
    const sequence = (this.sequence.lastSequence ?? -1) + 1;
    this.sequence.accept(sequence); this.integrity.setLastSequence(sequence);
    const event: MarketStatusEvent = { type: "market.status", streamId: this.streamId, sequence, symbol: SYMBOL, eventTime: receivedAt, receivedAt, status: { symbol: SYMBOL, feed: this.status, session: "unknown", serverTime: receivedAt, lastEventAt: this.lastEventAt } };
    this.broadcast(event);
  }

  private broadcast(message: LiveStreamMessage): void {
    for (const listener of this.listeners) listener(message);
  }
}
