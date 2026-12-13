export type RenderLayer = "main" | "overlay";

export interface SurfaceSize {
  /** Logical CSS pixels. */
  readonly width: number;
  /** Logical CSS pixels. */
  readonly height: number;
  readonly pixelRatio: number;
}

export interface SurfaceLayers {
  readonly root: HTMLDivElement;
  readonly main: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
}

export interface ChartSurfaceOptions {
  /** Override device pixel ratio. Values must be finite and greater than zero. */
  readonly pixelRatio?: number;
  readonly onResize?: (size: SurfaceSize) => void;
}

export type SurfaceDraw = (
  context: CanvasRenderingContext2D,
  size: SurfaceSize,
) => void;

/**
 * Owns the browser-only canvas lifecycle for one chart instance.
 *
 * Two surfaces implement the initial layer split:
 * 1. `main` for candles, grid, axes and volume.
 * 2. `overlay` for crosshair, hover and selection visuals.
 *
 * The overlay canvas is cleared by the interaction layer independently, so
 * pointer movement does not require redrawing historical candles.
 *
 * This class contains no chart mathematics and no market data. It does not
 * draw anything until a caller supplies a draw function.
 */
export class ChartSurface {
  readonly layers: SurfaceLayers;

  private readonly container: HTMLElement;
  private readonly mainContext: CanvasRenderingContext2D | null;
  private readonly overlayContext: CanvasRenderingContext2D | null;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly windowResizeHandler: (() => void) | null;
  private readonly frameHandles: Record<RenderLayer, number | null> = {
    main: null,
    overlay: null,
  };
  private readonly pendingDraws: Record<RenderLayer, SurfaceDraw | null> = {
    main: null,
    overlay: null,
  };
  private readonly explicitPixelRatio: number | null;
  private pixelRatioWatcher: MediaQueryList | null = null;
  private watchedPixelRatio: number | null = null;

  private readonly handlePixelRatioChange = (): void => {
    this.resize();
  };

  private currentSize: SurfaceSize;
  private resizeCallback: ((size: SurfaceSize) => void) | null;
  private destroyed = false;

  constructor(container: HTMLElement, options: ChartSurfaceOptions = {}) {
    if (!(container instanceof HTMLElement)) {
      throw new TypeError("ChartSurface requires an HTMLElement container");
    }

    const explicitPixelRatio = options.pixelRatio ?? null;
    if (
      explicitPixelRatio !== null &&
      (!Number.isFinite(explicitPixelRatio) || explicitPixelRatio <= 0)
    ) {
      throw new RangeError("pixelRatio must be a finite positive number");
    }

    this.container = container;
    this.explicitPixelRatio = explicitPixelRatio;
    this.resizeCallback = options.onResize ?? null;
    const pixelRatio = this.resolvePixelRatio();

    const root = document.createElement("div");
    root.dataset["marketLensSurface"] = "";
    root.style.position = "relative";
    root.style.width = "100%";
    root.style.height = "100%";
    root.style.overflow = "hidden";
    root.style.touchAction = "none";

    const main = this.createCanvas(root, "market-lens-main", true);
    const overlay = this.createCanvas(root, "market-lens-overlay", false);

    this.mainContext = main.getContext("2d", { alpha: false });
    this.overlayContext = overlay.getContext("2d", { alpha: true });

    if (this.mainContext !== null) {
      this.mainContext.imageSmoothingEnabled = true;
    }
    if (this.overlayContext !== null) {
      this.overlayContext.imageSmoothingEnabled = true;
    }

    this.layers = { root, main, overlay };
    this.currentSize = {
      width: 0,
      height: 0,
      pixelRatio,
    };

    container.appendChild(root);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this.resizeObserver.observe(container);
      this.windowResizeHandler = null;
    } else {
      this.resizeObserver = null;
      this.windowResizeHandler = () => {
        this.resize();
      };
      window.addEventListener("resize", this.windowResizeHandler, { passive: true });
    }

    this.observePixelRatio();
    this.resize();
  }

  get size(): SurfaceSize {
    return this.currentSize;
  }

  /**
   * Re-measures the container, refreshes the device pixel ratio (unless an
   * explicit ratio was supplied) and updates backing-store dimensions.
   */
  resize(): void {
    if (this.destroyed) {
      return;
    }

    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const ratio = this.resolvePixelRatio();

    if (
      width === this.currentSize.width &&
      height === this.currentSize.height &&
      ratio === this.currentSize.pixelRatio
    ) {
      return;
    }

    this.currentSize = { width, height, pixelRatio: ratio };

    this.applyBackingStore(this.layers.main, this.mainContext, width, height, ratio);
    this.applyBackingStore(this.layers.overlay, this.overlayContext, width, height, ratio);

    // Re-arm the media query for the new ratio so a later monitor change is
    // still observed.
    this.observePixelRatio();
    this.resizeCallback?.(this.currentSize);
  }

  clearLayer(layer: RenderLayer): void {
    if (this.destroyed) {
      return;
    }

    const context = layer === "main" ? this.mainContext : this.overlayContext;
    const { width, height } = this.currentSize;
    if (context === null) {
      return;
    }

    context.clearRect(0, 0, width, height);
  }

  /**
   * Schedules one draw per layer per animation frame. Scheduling again before
   * the frame runs replaces the pending callback, which avoids a backlog during
   * bursts of live updates.
   *
   * The callback is responsible for clearing/repainting its layer.
   */
  scheduleDraw(layer: RenderLayer, draw: SurfaceDraw): void {
    if (this.destroyed) {
      return;
    }

    this.pendingDraws[layer] = draw;
    if (this.frameHandles[layer] !== null) {
      return;
    }

    this.frameHandles[layer] = requestAnimationFrame(() => {
      this.frameHandles[layer] = null;
      const pending = this.pendingDraws[layer];
      this.pendingDraws[layer] = null;

      if (pending === null || this.destroyed) {
        return;
      }

      const context = layer === "main" ? this.mainContext : this.overlayContext;
      if (context !== null) {
        pending(context, this.currentSize);
      }
    });
  }

  /** Removes all resources owned by this surface. Safe to call twice. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.resizeCallback = null;

    for (const layer of ["main", "overlay"] as const) {
      const handle = this.frameHandles[layer];
      if (handle !== null) {
        cancelAnimationFrame(handle);
        this.frameHandles[layer] = null;
      }
      this.pendingDraws[layer] = null;
    }

    this.resizeObserver?.disconnect();
    this.disconnectPixelRatioWatcher();
    if (this.windowResizeHandler !== null) {
      window.removeEventListener("resize", this.windowResizeHandler);
    }

    this.layers.main.width = 0;
    this.layers.main.height = 0;
    this.layers.overlay.width = 0;
    this.layers.overlay.height = 0;

    if (this.layers.root.parentNode === this.container) {
      this.container.removeChild(this.layers.root);
    }
  }

  private resolvePixelRatio(): number {
    if (this.explicitPixelRatio !== null) {
      return this.explicitPixelRatio;
    }

    const ratio = window.devicePixelRatio;
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  }

  private observePixelRatio(): void {
    if (
      this.explicitPixelRatio !== null ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    if (
      this.pixelRatioWatcher !== null &&
      this.watchedPixelRatio === this.currentSize.pixelRatio
    ) {
      return;
    }

    this.disconnectPixelRatioWatcher();

    try {
      const watcher = window.matchMedia(
        `(resolution: ${this.currentSize.pixelRatio}dppx)`,
      );
      watcher.addEventListener("change", this.handlePixelRatioChange);
      this.pixelRatioWatcher = watcher;
      this.watchedPixelRatio = this.currentSize.pixelRatio;
    } catch {
      this.pixelRatioWatcher = null;
      this.watchedPixelRatio = null;
    }
  }

  private disconnectPixelRatioWatcher(): void {
    this.watchedPixelRatio = null;
    if (this.pixelRatioWatcher === null) {
      return;
    }

    this.pixelRatioWatcher.removeEventListener(
      "change",
      this.handlePixelRatioChange,
    );
    this.pixelRatioWatcher = null;
  }

  private createCanvas(
    root: HTMLDivElement,
    className: string,
    isMain: boolean,
  ): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.className = className;
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.position = "absolute";
    canvas.style.inset = "0";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";

    if (isMain) {
      canvas.style.pointerEvents = "none";
    } else {
      canvas.style.pointerEvents = "auto";
      canvas.style.zIndex = "1";
    }

    root.appendChild(canvas);
    return canvas;
  }

  private applyBackingStore(
    canvas: HTMLCanvasElement,
    context: CanvasRenderingContext2D | null,
    width: number,
    height: number,
    pixelRatio: number,
  ): void {
    const backingWidth = Math.max(0, Math.round(width * pixelRatio));
    const backingHeight = Math.max(0, Math.round(height * pixelRatio));

    if (
      canvas.width !== backingWidth ||
      canvas.height !== backingHeight
    ) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }

    if (context !== null) {
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    }
  }
}
