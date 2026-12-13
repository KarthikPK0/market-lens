import type { PixelPoint } from "@market-lens/shared";

export interface PointerAdapterHandlers {
  readonly onDown?: (point: PixelPoint, event: PointerEvent) => void;
  readonly onMove?: (point: PixelPoint, event: PointerEvent) => void;
  readonly onUp?: (point: PixelPoint, event: PointerEvent) => void;
  readonly onCancel?: (event: PointerEvent) => void;
  readonly onLeave?: (event: PointerEvent) => void;
}

/** Converts client coordinates into logical CSS pixels inside an element. */
export function clientToLogicalPoint(
  clientX: number,
  clientY: number,
  element: HTMLElement,
): PixelPoint {
  const rect = element.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top,
  };
}

/**
 * Browser-only pointer adapter. It normalizes input and owns its listeners;
 * gesture interpretation remains in chart-core.
 */
export class PointerAdapter {
  private readonly element: HTMLElement;
  private readonly handlers: PointerAdapterHandlers;
  private activePointerId: number | null = null;
  private destroyed = false;

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.destroyed || !event.isPrimary) {
      return;
    }

    this.activePointerId = event.pointerId;
    try {
      this.element.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can fail for synthetic or already-released pointers.
    }
    this.handlers.onDown?.(this.pointFrom(event), event);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.destroyed) {
      return;
    }

    if (
      this.activePointerId !== null &&
      event.pointerId !== this.activePointerId
    ) {
      return;
    }

    this.handlers.onMove?.(this.pointFrom(event), event);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (this.destroyed || event.pointerId !== this.activePointerId) {
      return;
    }

    this.releasePointer(event.pointerId);
    this.handlers.onUp?.(this.pointFrom(event), event);
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    if (this.destroyed) {
      return;
    }

    this.releasePointer(event.pointerId);
    this.handlers.onCancel?.(event);
  };

  private readonly handlePointerLeave = (event: PointerEvent): void => {
    if (this.destroyed || this.activePointerId !== null) {
      return;
    }
    this.handlers.onLeave?.(event);
  };

  private readonly handleLostPointerCapture = (event: PointerEvent): void => {
    if (this.destroyed || event.pointerId !== this.activePointerId) {
      return;
    }

    this.activePointerId = null;
    this.handlers.onCancel?.(event);
  };

  constructor(element: HTMLElement, handlers: PointerAdapterHandlers = {}) {
    this.element = element;
    this.handlers = handlers;

    element.addEventListener("pointerdown", this.handlePointerDown);
    element.addEventListener("pointermove", this.handlePointerMove);
    element.addEventListener("pointerup", this.handlePointerUp);
    element.addEventListener("pointercancel", this.handlePointerCancel);
    element.addEventListener("pointerleave", this.handlePointerLeave);
    element.addEventListener("lostpointercapture", this.handleLostPointerCapture);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.element.removeEventListener("pointerdown", this.handlePointerDown);
    this.element.removeEventListener("pointermove", this.handlePointerMove);
    this.element.removeEventListener("pointerup", this.handlePointerUp);
    this.element.removeEventListener("pointercancel", this.handlePointerCancel);
    this.element.removeEventListener("pointerleave", this.handlePointerLeave);
    this.element.removeEventListener(
      "lostpointercapture",
      this.handleLostPointerCapture,
    );

    if (this.activePointerId !== null) {
      this.releasePointer(this.activePointerId);
    }
  }

  private pointFrom(event: PointerEvent): PixelPoint {
    return clientToLogicalPoint(event.clientX, event.clientY, this.element);
  }

  private releasePointer(pointerId: number): void {
    if (this.activePointerId !== pointerId) {
      return;
    }
    this.activePointerId = null;

    try {
      if (this.element.hasPointerCapture(pointerId)) {
        this.element.releasePointerCapture(pointerId);
      }
    } catch {
      // The pointer may already be released by the browser.
    }
  }
}
