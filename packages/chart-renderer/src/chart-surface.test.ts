import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { ChartSurface } from "./chart-surface.ts";
import type {
  ChartSurfaceOptions,
  SurfaceSize,
} from "./chart-surface.ts";
import { PointerAdapter } from "./pointer.ts";

type Listener = (event: Event) => void;

class FakeEventTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
  ): void {
    if (listener === null) {
      return;
    }

    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set<Listener>();
      this.listeners.set(type, set);
    }
    set.add(this.normalize(listener));
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
  ): void {
    if (listener === null) {
      return;
    }

    const set = this.listeners.get(type);
    if (set === undefined) {
      return;
    }
    set.delete(this.normalize(listener));
    if (set.size === 0) {
      this.listeners.delete(type);
    }
  }

  dispatch(type: string, event: unknown): void {
    const set = this.listeners.get(type);
    if (set === undefined) {
      return;
    }
    for (const listener of [...set]) {
      listener(event as Event);
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  clearListeners(): void {
    this.listeners.clear();
  }

  private normalize(listener: EventListenerOrEventListenerObject): Listener {
    return typeof listener === "function"
      ? (listener as Listener)
      : (event: Event) => listener.handleEvent(event);
  }
}

class FakeElement extends FakeEventTarget {
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  readonly pointerCaptures = new Set<number>();
  className = "";
  clientWidth = 0;
  clientHeight = 0;
  parentNode: FakeElement | null = null;

  appendChild<T extends FakeElement>(child: T): T {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild<T extends FakeElement>(child: T): T {
    const index = this.children.indexOf(child);
    if (index >= 0) {
      this.children.splice(index, 1);
    }
    child.parentNode = null;
    return child;
  }

  setAttribute(_name: string, _value: string): void {
    // No-op for the lifecycle harness.
  }

  getBoundingClientRect(): DOMRect {
    return {
      left: 0,
      top: 0,
      width: this.clientWidth,
      height: this.clientHeight,
      right: this.clientWidth,
      bottom: this.clientHeight,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
  }

  setPointerCapture(pointerId: number): void {
    this.pointerCaptures.add(pointerId);
  }

  hasPointerCapture(pointerId: number): boolean {
    return this.pointerCaptures.has(pointerId);
  }

  releasePointerCapture(pointerId: number): void {
    this.pointerCaptures.delete(pointerId);
  }
}

class FakeCanvasContext {
  imageSmoothingEnabled = false;
  readonly transforms: number[][] = [];
  readonly clearCalls: { width: number; height: number }[] = [];

  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ): void {
    this.transforms.push([a, b, c, d, e, f]);
  }

  clearRect(_x: number, _y: number, width: number, height: number): void {
    this.clearCalls.push({ width, height });
  }
}

class FakeCanvas extends FakeElement {
  width = 0;
  height = 0;
  readonly context = new FakeCanvasContext();

  getContext(type: string): FakeCanvasContext | null {
    return type === "2d" ? this.context : null;
  }
}

class FakeDocument {
  createElement(tag: string): HTMLElement {
    return (tag === "canvas"
      ? new FakeCanvas()
      : new FakeElement()) as unknown as HTMLElement;
  }
}

class FakeResizeObserver {
  static readonly instances: FakeResizeObserver[] = [];

  readonly callback: ResizeObserverCallback;
  readonly observed: FakeElement[] = [];
  disconnected = false;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target as unknown as FakeElement);
  }

  unobserve(_target: Element): void {
    // No-op for the lifecycle harness.
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.length = 0;
  }

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }

  static reset(): void {
    FakeResizeObserver.instances.length = 0;
  }
}

class FakeMediaQueryList extends FakeEventTarget {
  matches = false;
  readonly media: string;

  constructor(media: string) {
    super();
    this.media = media;
  }

  trigger(matches: boolean): void {
    this.matches = matches;
    this.dispatch("change", { matches } as MediaQueryListEvent);
  }
}

class FakeWindow extends FakeEventTarget {
  devicePixelRatio = 1;
  readonly mediaQueries: FakeMediaQueryList[] = [];

  matchMedia(query: string): MediaQueryList {
    const queryList = new FakeMediaQueryList(query);
    this.mediaQueries.push(queryList);
    return queryList as unknown as MediaQueryList;
  }
}

const fakeWindow = new FakeWindow();
const fakeDocument = new FakeDocument();

let nextFrameId = 1;
const pendingFrames = new Map<number, FrameRequestCallback>();

function requestFrame(callback: FrameRequestCallback): number {
  const id = nextFrameId;
  nextFrameId += 1;
  pendingFrames.set(id, callback);
  return id;
}

function cancelFrame(id: number): void {
  pendingFrames.delete(id);
}

function flushFrames(): void {
  const callbacks = [...pendingFrames.values()];
  pendingFrames.clear();
  for (const callback of callbacks) {
    callback(0);
  }
}

function installDom(): void {
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  globalRecord["window"] = fakeWindow;
  globalRecord["document"] = fakeDocument;
  globalRecord["HTMLElement"] = FakeElement;
  globalRecord["ResizeObserver"] = FakeResizeObserver;
  globalRecord["requestAnimationFrame"] = requestFrame;
  globalRecord["cancelAnimationFrame"] = cancelFrame;
}

function uninstallDom(): void {
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  delete globalRecord["window"];
  delete globalRecord["document"];
  delete globalRecord["HTMLElement"];
  delete globalRecord["ResizeObserver"];
  delete globalRecord["requestAnimationFrame"];
  delete globalRecord["cancelAnimationFrame"];
}

function createContainer(width: number, height: number): FakeElement {
  const container = new FakeElement();
  container.clientWidth = width;
  container.clientHeight = height;
  return container;
}

function surfaceFor(
  container: FakeElement,
  options: ChartSurfaceOptions = {},
): ChartSurface {
  return new ChartSurface(container as unknown as HTMLElement, options);
}

function mainCanvas(surface: ChartSurface): FakeCanvas {
  return surface.layers.main as unknown as FakeCanvas;
}

function overlayCanvas(surface: ChartSurface): FakeCanvas {
  return surface.layers.overlay as unknown as FakeCanvas;
}

interface PointerInit {
  readonly pointerId: number;
  readonly isPrimary?: boolean;
  readonly clientX?: number;
  readonly clientY?: number;
}

function pointerEvent(type: string, init: PointerInit): PointerEvent {
  return {
    type,
    isPrimary: init.isPrimary ?? true,
    pointerId: init.pointerId,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
  } as unknown as PointerEvent;
}

before(() => {
  installDom();
});

beforeEach(() => {
  fakeWindow.clearListeners();
  fakeWindow.mediaQueries.length = 0;
  fakeWindow.devicePixelRatio = 1;
  FakeResizeObserver.reset();
  pendingFrames.clear();
  nextFrameId = 1;
});

after(() => {
  uninstallDom();
});

test("resize updates backing stores and reports the new logical size", () => {
  const sizes: SurfaceSize[] = [];
  const container = createContainer(800, 400);
  const surface = surfaceFor(container, {
    onResize: (size: SurfaceSize) => {
      sizes.push(size);
    },
  });

  assert.equal(surface.size.width, 800);
  assert.equal(surface.size.height, 400);
  assert.equal(surface.size.pixelRatio, 1);
  assert.equal(mainCanvas(surface).width, 800);
  assert.equal(mainCanvas(surface).height, 400);
  assert.equal(overlayCanvas(surface).width, 800);
  assert.deepEqual(mainCanvas(surface).context.transforms.at(-1), [
    1, 0, 0, 1, 0, 0,
  ]);
  assert.equal(sizes.length, 1);

  container.clientWidth = 1000;
  container.clientHeight = 500;
  const observer = FakeResizeObserver.instances.at(-1);
  assert.ok(observer);
  observer.trigger();

  assert.equal(surface.size.width, 1000);
  assert.equal(surface.size.height, 500);
  assert.equal(mainCanvas(surface).width, 1000);
  assert.equal(mainCanvas(surface).height, 500);
  assert.equal(sizes.length, 2);

  surface.destroy();
});

test("device pixel ratio changes are applied and watched via matchMedia", () => {
  const container = createContainer(300, 200);
  const surface = surfaceFor(container);

  assert.equal(fakeWindow.mediaQueries.length, 1);
  assert.equal(fakeWindow.mediaQueries[0]?.media, "(resolution: 1dppx)");

  fakeWindow.devicePixelRatio = 2;
  fakeWindow.mediaQueries[0]?.trigger(false);

  assert.equal(surface.size.pixelRatio, 2);
  assert.equal(mainCanvas(surface).width, 600);
  assert.equal(mainCanvas(surface).height, 400);
  assert.deepEqual(mainCanvas(surface).context.transforms.at(-1), [
    2, 0, 0, 2, 0, 0,
  ]);
  assert.equal(fakeWindow.mediaQueries[0]?.listenerCount("change"), 0);
  assert.equal(fakeWindow.mediaQueries.length, 2);
  assert.equal(fakeWindow.mediaQueries[1]?.media, "(resolution: 2dppx)");

  surface.destroy();
});

test("an explicit pixel ratio is not replaced by display scaling changes", () => {
  const container = createContainer(300, 200);
  const surface = surfaceFor(container, { pixelRatio: 3 });

  assert.equal(surface.size.pixelRatio, 3);
  assert.equal(fakeWindow.mediaQueries.length, 0);

  fakeWindow.devicePixelRatio = 2;
  surface.resize();

  assert.equal(surface.size.pixelRatio, 3);
  assert.equal(mainCanvas(surface).width, 900);

  surface.destroy();
});

test("multiple surfaces remain independent and destroy only their own resources", () => {
  const containerA = createContainer(400, 300);
  const containerB = createContainer(200, 100);
  const surfaceA = surfaceFor(containerA);
  const surfaceB = surfaceFor(containerB);

  assert.equal(containerA.children.length, 1);
  assert.equal(containerB.children.length, 1);
  assert.notEqual(surfaceA.layers.root, surfaceB.layers.root);
  assert.equal(surfaceA.size.width, 400);
  assert.equal(surfaceB.size.width, 200);

  containerA.clientWidth = 500;
  FakeResizeObserver.instances[0]?.trigger();

  assert.equal(surfaceA.size.width, 500);
  assert.equal(surfaceB.size.width, 200);

  surfaceA.destroy();

  assert.equal(containerA.children.length, 0);
  assert.equal(containerB.children.length, 1);
  assert.equal(FakeResizeObserver.instances[0]?.disconnected, true);
  assert.equal(FakeResizeObserver.instances[1]?.disconnected, false);

  containerB.clientWidth = 250;
  FakeResizeObserver.instances[1]?.trigger();
  assert.equal(surfaceB.size.width, 250);

  surfaceB.destroy();
});

test("destroy cancels frames, disconnects observers, removes listeners and is idempotent", () => {
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  delete globalRecord["ResizeObserver"];

  try {
    const container = createContainer(300, 200);
    const surface = surfaceFor(container);

    assert.equal(fakeWindow.listenerCount("resize"), 1);
    assert.equal(fakeWindow.mediaQueries[0]?.listenerCount("change"), 1);

    surface.scheduleDraw("main", () => {});
    surface.scheduleDraw("overlay", () => {});
    assert.equal(pendingFrames.size, 2);

    surface.destroy();

    assert.equal(pendingFrames.size, 0);
    assert.equal(fakeWindow.listenerCount("resize"), 0);
    assert.equal(fakeWindow.mediaQueries[0]?.listenerCount("change"), 0);
    assert.equal(container.children.length, 0);

    surface.destroy();
    surface.resize();
    surface.scheduleDraw("main", () => {});

    assert.equal(pendingFrames.size, 0);
  } finally {
    globalRecord["ResizeObserver"] = FakeResizeObserver;
  }
});

test("scheduled draws are coalesced per layer and run on the next frame", () => {
  const container = createContainer(100, 100);
  const surface = surfaceFor(container);

  let mainDraws = 0;
  let overlayDraws = 0;

  surface.scheduleDraw("main", () => {
    mainDraws += 1;
  });
  surface.scheduleDraw("main", () => {
    mainDraws += 10;
  });
  surface.scheduleDraw("overlay", () => {
    overlayDraws += 1;
  });

  assert.equal(pendingFrames.size, 2);
  flushFrames();
  assert.equal(mainDraws, 10);
  assert.equal(overlayDraws, 1);

  surface.scheduleDraw("main", () => {
    mainDraws += 1;
  });
  assert.equal(pendingFrames.size, 1);
  flushFrames();
  assert.equal(mainDraws, 11);

  surface.destroy();
});

test("pointer adapter cleans up listeners and pointer capture", () => {
  const element = new FakeElement();
  let down = 0;
  let move = 0;
  let up = 0;
  let cancel = 0;
  let leave = 0;

  const adapter = new PointerAdapter(element as unknown as HTMLElement, {
    onDown: () => {
      down += 1;
    },
    onMove: () => {
      move += 1;
    },
    onUp: () => {
      up += 1;
    },
    onCancel: () => {
      cancel += 1;
    },
    onLeave: () => {
      leave += 1;
    },
  });

  assert.equal(element.listenerCount("pointerdown"), 1);
  assert.equal(element.listenerCount("lostpointercapture"), 1);

  element.dispatch(
    "pointerdown",
    pointerEvent("pointerdown", { pointerId: 7, clientX: 10, clientY: 20 }),
  );
  assert.equal(down, 1);
  assert.equal(element.hasPointerCapture(7), true);

  element.dispatch(
    "pointermove",
    pointerEvent("pointermove", { pointerId: 7, clientX: 12, clientY: 22 }),
  );
  assert.equal(move, 1);

  // Leaving while captured must not hide the interaction mid-drag.
  element.dispatch("pointerleave", pointerEvent("pointerleave", { pointerId: 7 }));
  assert.equal(leave, 0);

  element.dispatch(
    "lostpointercapture",
    pointerEvent("lostpointercapture", { pointerId: 7 }),
  );
  assert.equal(cancel, 1);

  element.dispatch("pointerleave", pointerEvent("pointerleave", { pointerId: 7 }));
  assert.equal(leave, 1);

  element.dispatch(
    "pointerdown",
    pointerEvent("pointerdown", { pointerId: 8, clientX: 1, clientY: 2 }),
  );
  element.dispatch(
    "pointerup",
    pointerEvent("pointerup", { pointerId: 8, clientX: 1, clientY: 2 }),
  );
  assert.equal(up, 1);
  assert.equal(element.hasPointerCapture(8), false);

  element.dispatch(
    "pointerdown",
    pointerEvent("pointerdown", { pointerId: 9, clientX: 3, clientY: 4 }),
  );
  assert.equal(element.hasPointerCapture(9), true);

  adapter.destroy();

  assert.equal(element.listenerCount("pointerdown"), 0);
  assert.equal(element.listenerCount("pointermove"), 0);
  assert.equal(element.listenerCount("pointerup"), 0);
  assert.equal(element.listenerCount("pointercancel"), 0);
  assert.equal(element.listenerCount("pointerleave"), 0);
  assert.equal(element.listenerCount("lostpointercapture"), 0);
  assert.equal(element.hasPointerCapture(9), false);

  element.dispatch(
    "pointerdown",
    pointerEvent("pointerdown", { pointerId: 10, clientX: 5, clientY: 6 }),
  );
  assert.equal(down, 3);
});
