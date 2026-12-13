import type { Candle, PixelPoint, TimeRange, Timeframe } from "@market-lens/shared";
import { timeframeToMilliseconds } from "@market-lens/shared";
import {
  computeAutoPriceRange,
  createCandleViewportLimits,
  createPriceScale,
  createTimeScale,
  findVisibleCandleRange,
  panTimeViewport,
  resolveCrosshair,
  zoomTimeViewport,
} from "@market-lens/chart-core";
import { ChartSurface } from "./chart-surface.ts";
import { clientToLogicalPoint, PointerAdapter } from "./pointer.ts";

export interface HoveredCandleSelection {
  readonly candle: Candle;
  readonly candleIndex: number;
  readonly candles: readonly Candle[];
}

export interface CandlestickChartOptions {
  readonly timeframe: Timeframe;
  readonly onHoverChange?: (selection: HoveredCandleSelection | null) => void;
}
interface Layout { left: number; right: number; top: number; bottom: number; plotWidth: number; plotHeight: number; plotRight: number; plotBottom: number }
interface Geometry { layout: Layout; range: TimeRange; startIndex: number; candles: readonly Candle[]; timeScale: ReturnType<typeof createTimeScale>; priceScale: ReturnType<typeof createPriceScale> }
const MIN_BARS = 8;
const MAX_BARS = 5_000;

/** History chart with canvas-only interaction state and rendering. */
export class CandlestickChart {
  private readonly surface: ChartSurface;
  private readonly pointer: PointerAdapter;
  private readonly wheelTarget: HTMLCanvasElement;
  private readonly onHoverChange: ((selection: HoveredCandleSelection | null) => void) | undefined;
  private candles: Candle[] = [];
  private timeframe: Timeframe;
  private range: TimeRange | null = null;
  private hover: PixelPoint | null = null;
  private dragX: number | null = null;
  private lastEmittedCandle: Candle | null = null;
  private ready = false;

  constructor(container: HTMLElement, options: CandlestickChartOptions) {
    this.timeframe = options.timeframe;
    this.onHoverChange = options.onHoverChange;
    this.surface = new ChartSurface(container, { onResize: () => { if (this.ready) this.redraw(); } });
    this.wheelTarget = this.surface.layers.overlay;
    this.pointer = new PointerAdapter(this.wheelTarget, {
      onDown: this.onPointerDown,
      onMove: this.onPointerMove,
      onUp: this.onPointerUp,
      onCancel: this.onPointerCancel,
      onLeave: this.onPointerLeave,
    });
    this.wheelTarget.addEventListener("wheel", this.onWheel, { passive: false });
    this.wheelTarget.style.cursor = "crosshair";
    this.wheelTarget.style.userSelect = "none";
    this.ready = true;
    this.redraw();
  }

  setHistory(candles: readonly Candle[], timeframe = this.timeframe): void {
    this.candles = [...candles].sort((a, b) => a.timestamp - b.timestamp);
    this.timeframe = timeframe;
    this.range = null;
    this.hover = null;
    this.emitHoverChange(null, null);
    this.redraw();
  }

  /** Incrementally insert or update a single candle without resetting viewport state. */
  applyCandle(candle: Candle): boolean {
    if (candle.timeframe !== this.timeframe) return false;
    const changed = this.upsertCandle(candle);
    if (!changed) return false;
    if (this.shouldRedrawForTimestamp(candle.timestamp)) this.redraw();
    return true;
  }

  /** Merge a batch of candles (e.g. an SSE snapshot) without resetting pan/zoom or duplicating buckets. */
  mergeCandles(candles: readonly Candle[], timeframe = this.timeframe): boolean {
    if (timeframe !== this.timeframe || candles.length === 0) return false;
    let changed = false;
    let needsRedraw = false;
    for (const candle of candles) {
      if (candle.timeframe !== this.timeframe) continue;
      if (this.upsertCandle(candle)) {
        changed = true;
        if (this.shouldRedrawForTimestamp(candle.timestamp)) needsRedraw = true;
      }
    }
    if (needsRedraw) this.redraw();
    return changed;
  }

  getCandleCount(): number {
    return this.candles.length;
  }

  getLatestCandle(): Candle | null {
    return this.candles.length > 0 ? this.candles[this.candles.length - 1]! : null;
  }

  destroy(): void {
    this.emitHoverChange(null, null);
    this.pointer.destroy();
    this.wheelTarget.removeEventListener("wheel", this.onWheel);
    this.surface.destroy();
  }

  private readonly onPointerDown = (point: PixelPoint, event: PointerEvent): void => {
    if (event.button !== 0 || !this.insidePlot(point)) return;
    event.preventDefault();
    this.dragX = point.x;
    this.hover = null;
    this.wheelTarget.style.cursor = "grabbing";
    this.drawOverlay();
  };

  private readonly onPointerMove = (point: PixelPoint, event: PointerEvent): void => {
    const geometry = this.geometry();
    if (this.dragX !== null && geometry !== null) {
      if (event.cancelable) event.preventDefault();
      const delta = point.x - this.dragX;
      this.dragX = point.x;
      if (delta !== 0) {
        this.range = panTimeViewport(this.range ?? geometry.range, delta, geometry.layout.plotWidth);
        this.redraw();
      }
    }
    this.hover = this.insidePlot(point) ? point : null;
    if (this.dragX === null) this.wheelTarget.style.cursor = this.hover === null ? "default" : "crosshair";
    this.drawOverlay();
  };

  private readonly onPointerUp = (): void => {
    this.dragX = null;
    this.wheelTarget.style.cursor = this.hover === null ? "crosshair" : "crosshair";
    this.drawOverlay();
  };

  private readonly onPointerCancel = (): void => {
    this.dragX = null;
    this.wheelTarget.style.cursor = "crosshair";
    this.drawOverlay();
  };

  private readonly onPointerLeave = (): void => {
    this.hover = null;
    this.wheelTarget.style.cursor = "default";
    this.drawOverlay();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    const point = clientToLogicalPoint(event.clientX, event.clientY, this.wheelTarget);
    const geometry = this.geometry();
    if (geometry === null || !this.insidePlot(point)) return;
    event.preventDefault();
    const limits = createCandleViewportLimits(timeframeToMilliseconds(this.timeframe), MIN_BARS, MAX_BARS);
    const factor = Math.exp(Math.max(-2, Math.min(2, event.deltaY * 0.001)));
    this.range = zoomTimeViewport(this.range ?? geometry.range, point.x - geometry.layout.left, geometry.layout.plotWidth, factor, limits);
    this.hover = point;
    this.redraw();
  };

  private insidePlot(point: PixelPoint): boolean {
    const layout = this.layout();
    return point.x >= layout.left && point.x <= layout.plotRight && point.y >= layout.top && point.y <= layout.plotBottom;
  }

  private layout(): Layout {
    const { width, height } = this.surface.size;
    const left = 18; const right = 86; const top = 22; const bottom = 38;
    const plotWidth = Math.max(1, width - left - right); const plotHeight = Math.max(1, height - top - bottom);
    return { left, right, top, bottom, plotWidth, plotHeight, plotRight: left + plotWidth, plotBottom: top + plotHeight };
  }

  private geometry(): Geometry | null {
    const { width, height } = this.surface.size;
    if (width < 120 || height < 100 || this.candles.length === 0) return null;
    const layout = this.layout();
    const interval = timeframeToMilliseconds(this.timeframe);
    const count = Math.max(MIN_BARS, Math.min(MAX_BARS, Math.floor(layout.plotWidth / 9)));
    const last = this.candles[this.candles.length - 1];
    if (!last) return null;
    const end = last.timestamp + interval * 4;
    const defaultRange = { from: end - count * interval, to: end };
    const range = this.range ?? defaultRange;
    const visible = findVisibleCandleRange(this.candles, range, interval);
    const candles = this.candles.slice(visible.startIndex, visible.endIndex);
    const priceRange = computeAutoPriceRange(candles);
    if (!priceRange || candles.length === 0) return null;
    return { layout, range, startIndex: visible.startIndex, candles, timeScale: createTimeScale(range, layout.plotWidth), priceScale: createPriceScale(priceRange, layout.top, layout.plotBottom) };
  }

  private redraw(): void {
    this.drawMain();
    this.drawOverlay();
  }

  private drawMain(): void {
    this.surface.scheduleDraw("main", (ctx, size) => {
      const { width, height } = size; const geometry = this.geometry();
      ctx.fillStyle = "#0b0f14"; ctx.fillRect(0, 0, width, height);
      const layout = geometry?.layout ?? this.layout();
      const { left, top, plotWidth, plotHeight, plotRight, plotBottom } = layout;
      ctx.font = "11px Inter, ui-sans-serif, system-ui, sans-serif"; ctx.textBaseline = "middle";
      if (geometry === null) return;
      const { range, candles, timeScale, priceScale } = geometry;
      const priceRange = priceScale.priceRange;
      for (let i = 0; i <= 5; i++) {
        const y = top + (plotHeight * i) / 5;
        const price = priceRange.max - ((priceRange.max - priceRange.min) * i) / 5;
        ctx.strokeStyle = "#202833"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(left, Math.round(y) + .5); ctx.lineTo(plotRight, Math.round(y) + .5); ctx.stroke();
        ctx.fillStyle = "#8994a3"; ctx.textAlign = "left"; ctx.fillText(price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), plotRight + 12, y);
      }
      const tickCount = Math.max(2, Math.floor(plotWidth / 130));
      for (let i = 0; i <= tickCount; i++) {
        const x = left + (plotWidth * i) / tickCount;
        ctx.strokeStyle = "#171f29"; ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, top); ctx.lineTo(Math.round(x) + .5, plotBottom); ctx.stroke();
        const stamp = range.from + ((range.to - range.from) * i) / tickCount;
        const options: Intl.DateTimeFormatOptions = this.timeframe === "1day" ? { month: "short", day: "2-digit", timeZone: "UTC" } : { hour: "2-digit", minute: "2-digit", timeZone: "UTC" };
        ctx.fillStyle = "#8994a3"; ctx.textAlign = "center"; ctx.fillText(new Intl.DateTimeFormat("en-US", options).format(stamp), x, plotBottom + 19);
      }
      const interval = timeframeToMilliseconds(this.timeframe);
      const slot = plotWidth / Math.max(MIN_BARS, Math.round((range.to - range.from) / interval));
      const bodyWidth = Math.max(1, Math.min(9, slot * .68));
      for (const candle of candles) {
        const x = left + timeScale.toX(candle.timestamp + interval / 2);
        if (x < left - bodyWidth || x > plotRight + bodyWidth) continue;
        const color = candle.close >= candle.open ? "#22c997" : "#f05d69";
        const high = priceScale.toY(candle.high); const low = priceScale.toY(candle.low);
        const open = priceScale.toY(candle.open); const close = priceScale.toY(candle.close);
        ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, high); ctx.lineTo(x, low); ctx.stroke();
        ctx.fillStyle = color; ctx.fillRect(Math.round(x - bodyWidth / 2), Math.min(open, close), Math.max(1, Math.floor(bodyWidth)), Math.max(1.25, Math.abs(close - open)));
      }
      const latest = candles[candles.length - 1];
      if (latest) {
        const y = priceScale.toY(latest.close); ctx.setLineDash([4, 4]); ctx.strokeStyle = "#36b6a1"; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(plotRight, y); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.strokeStyle = "#29323d"; ctx.beginPath(); ctx.moveTo(plotRight, top); ctx.lineTo(plotRight, plotBottom); ctx.stroke();
    });
  }

  private drawOverlay(): void {
    this.surface.scheduleDraw("overlay", (ctx, size) => {
      this.surface.clearLayer("overlay");
      const geometry = this.geometry(); const pointer = this.hover;
      if (!geometry || !pointer || !this.insidePlot(pointer)) {
        this.emitHoverChange(null, null);
        return;
      }
      const { layout, startIndex, candles, timeScale, priceScale } = geometry;
      const resolved = resolveCrosshair({ x: pointer.x - layout.left, y: pointer.y }, timeScale, priceScale, candles, timeframeToMilliseconds(this.timeframe));
      if (!resolved) {
        this.emitHoverChange(null, null);
        return;
      }
      const fullIndex = resolved.candleIndex === null ? null : startIndex + resolved.candleIndex;
      this.emitHoverChange(resolved.candle, fullIndex);
      const x = layout.left + timeScale.toX(resolved.timestamp); const y = pointer.y;
      ctx.save(); ctx.strokeStyle = "#a9b6c5aa"; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, layout.top); ctx.lineTo(Math.round(x) + .5, layout.plotBottom); ctx.moveTo(layout.left, Math.round(y) + .5); ctx.lineTo(layout.plotRight, Math.round(y) + .5); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = "11px Inter, ui-sans-serif, system-ui, sans-serif"; ctx.textBaseline = "middle";
      const priceText = resolved.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      ctx.fillStyle = "#16332f"; ctx.fillRect(layout.plotRight + 3, y - 10, layout.right - 7, 20); ctx.fillStyle = "#74dfc2"; ctx.textAlign = "left"; ctx.fillText(priceText, layout.plotRight + 9, y);
      const candle = resolved.candle;
      if (candle) {
        const timestamp = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" }).format(candle.timestamp) + " UTC";
        const line = `O ${candle.open.toLocaleString()}   H ${candle.high.toLocaleString()}   L ${candle.low.toLocaleString()}   C ${candle.close.toLocaleString()}`;
        const boxWidth = Math.min(380, size.width - 24); const boxX = layout.left + 10; const boxY = layout.top + 10;
        ctx.fillStyle = "#111923ee"; ctx.strokeStyle = "#354250"; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(boxX, boxY, boxWidth, 49, 5); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#c1ccd8"; ctx.textAlign = "left"; ctx.fillText(timestamp, boxX + 11, boxY + 14);
        ctx.fillStyle = candle.close >= candle.open ? "#65d9b4" : "#f4868f"; ctx.fillText(line, boxX + 11, boxY + 35);
      }
      ctx.restore();
    });
  }

  private upsertCandle(candle: Candle): boolean {
    const count = this.candles.length;
    if (count === 0) {
      this.candles.push(candle);
      return true;
    }

    const last = this.candles[count - 1]!;
    if (candle.timestamp > last.timestamp) {
      this.candles.push(candle);
      return true;
    }
    if (candle.timestamp === last.timestamp) {
      if (last.isFinal || candlesEqual(last, candle)) return false;
      this.candles[count - 1] = candle;
      return true;
    }

    let low = 0;
    let high = count - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const existing = this.candles[mid]!;
      if (existing.timestamp === candle.timestamp) {
        if (existing.isFinal || candlesEqual(existing, candle)) return false;
        this.candles[mid] = candle;
        return true;
      }
      if (existing.timestamp < candle.timestamp) {
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    this.candles.splice(low, 0, candle);
    return true;
  }

  private shouldRedrawForTimestamp(timestamp: number): boolean {
    if (this.range === null) return true;
    const interval = timeframeToMilliseconds(this.timeframe);
    return timestamp + interval >= this.range.from && timestamp <= this.range.to;
  }

  private emitHoverChange(candle: Candle | null, candleIndex: number | null): void {
    if (candle === this.lastEmittedCandle) return;
    this.lastEmittedCandle = candle;
    if (!this.onHoverChange) return;
    if (candle === null || candleIndex === null) {
      this.onHoverChange(null);
      return;
    }
    this.onHoverChange({ candle, candleIndex, candles: this.candles });
  }
}

function candlesEqual(a: Candle, b: Candle): boolean {
  return (
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.volume === b.volume &&
    a.isFinal === b.isFinal
  );
}
