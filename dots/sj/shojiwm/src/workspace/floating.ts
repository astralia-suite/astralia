import { COMPOSITOR, read, type WaylandWindow } from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import { WINDOW_STATE_MANUAL_FLOAT } from "../lib/window-state";

export function isFloating(window: WaylandWindow): boolean {
  return (
    !window.isResizable() ||
    window.isTransient() ||
    window.state[WINDOW_STATE_MANUAL_FLOAT]()
  );
}

export function centered(
  window: WaylandWindow,
  monitorName: string,
  sizeRect: ManagedWindowRect,
): ManagedWindowRect {
  const monitor = COMPOSITOR.output.current[monitorName];
  if (!monitor?.resolution) {
    return sizeRect;
  }

  const usableRect = COMPOSITOR.layer.usableArea(monitorName);
  const logicalWidth =
    usableRect?.width ?? monitor.resolution.width / monitor.scale;
  const logicalHeight =
    usableRect?.height ?? monitor.resolution.height / monitor.scale;
  const logicalX = usableRect?.x ?? monitor.position.x;
  const logicalY = usableRect?.y ?? monitor.position.y;

  let width = read(sizeRect.width);
  let height = read(sizeRect.height);
  // Just-committed clients report ≈0 size — fall back, don't freeze it in.
  const DEGENERATE_SIZE_PX = 50;
  if (width < DEGENERATE_SIZE_PX || height < DEGENERATE_SIZE_PX) {
    width = Math.round(logicalWidth * 0.6);
    height = Math.round(logicalHeight * 0.7);
  }

  return {
    x: logicalX + (logicalWidth - width) / 2,
    y: logicalY + (logicalHeight - height) / 2,
    width,
    height,
  };
}

// Floating rects are stored relative to the scrolled row, not the screen.
export function toContent(
  rect: ManagedWindowRect,
  scrollOffset: number,
): ManagedWindowRect {
  return {
    x: read(rect.x) + scrollOffset,
    y: read(rect.y),
    width: read(rect.width),
    height: read(rect.height),
  };
}

export function toScreen(
  rect: ManagedWindowRect,
  scrollOffset: number,
): ManagedWindowRect {
  return {
    x: read(rect.x) - scrollOffset,
    y: read(rect.y),
    width: read(rect.width),
    height: read(rect.height),
  };
}
