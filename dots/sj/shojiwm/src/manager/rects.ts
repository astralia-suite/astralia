import { COMPOSITOR, read, type WaylandWindow } from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import { MONOCLE_WINDOW_PADDING } from "../config/constants";
import { inset } from "../lib/geometry";
import { WINDOW_STATE_RECT } from "../lib/window-state";

export function outputAt(x: number, y: number): string | undefined {
  for (const name of COMPOSITOR.output.list) {
    const output = COMPOSITOR.output.current[name];
    if (!output?.resolution) {
      continue;
    }
    const width = output.resolution.width / output.scale;
    const height = output.resolution.height / output.scale;
    if (
      x >= output.position.x &&
      y >= output.position.y &&
      x < output.position.x + width &&
      y < output.position.y + height
    ) {
      return name;
    }
  }
  return undefined;
}

export function outputRect(monitor: string): ManagedWindowRect | null {
  const output = COMPOSITOR.output.current[monitor];
  if (!output?.resolution) {
    return null;
  }
  return {
    x: output.position.x,
    y: output.position.y,
    width: output.resolution.width / output.scale,
    height: output.resolution.height / output.scale,
  };
}

export function usableRect(monitor: string): ManagedWindowRect {
  const usable = COMPOSITOR.layer.usableArea(monitor);
  if (usable) {
    return usable;
  }

  const output = COMPOSITOR.output.current[monitor];
  if (output?.resolution) {
    return {
      x: output.position.x,
      y: output.position.y,
      width: output.resolution.width / output.scale,
      height: output.resolution.height / output.scale,
    };
  }

  return {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  };
}

export function slideDistance(monitor: string): number {
  return read(usableRect(monitor).height);
}

export function monocleRectFor(
  window: WaylandWindow,
  fallbackOutput: string,
  preferredOutput?: string,
): ManagedWindowRect {
  const rect = window.state[WINDOW_STATE_RECT]();
  const centerX = read(rect.x) + read(rect.width) / 2;
  const centerY = read(rect.y) + read(rect.height) / 2;
  const outputName =
    preferredOutput ?? outputAt(centerX, centerY) ?? fallbackOutput;
  const output = outputName ? COMPOSITOR.output.current[outputName] : undefined;
  const usable = outputName
    ? COMPOSITOR.layer.usableArea(outputName)
    : undefined;

  if (usable) {
    return inset(
      {
        x: usable.x,
        y: usable.y,
        width: usable.width,
        height: usable.height,
      },
      MONOCLE_WINDOW_PADDING,
    );
  }
  if (output?.resolution) {
    return inset(
      {
        x: output.position.x,
        y: output.position.y,
        width: output.resolution.width / output.scale,
        height: output.resolution.height / output.scale,
      },
      MONOCLE_WINDOW_PADDING,
    );
  }
  return rect;
}

// Ignores usable-area insets (unlike maximize) so tty can scanout it.
export function fullscreenRectFor(
  window: WaylandWindow,
  fallbackOutput: string,
  preferredOutput?: string,
): ManagedWindowRect {
  const rect = window.state[WINDOW_STATE_RECT]();
  const centerX = read(rect.x) + read(rect.width) / 2;
  const centerY = read(rect.y) + read(rect.height) / 2;
  const outputName =
    preferredOutput ?? outputAt(centerX, centerY) ?? fallbackOutput;
  const output = outputName ? COMPOSITOR.output.current[outputName] : undefined;
  if (output?.resolution) {
    return {
      x: output.position.x,
      y: output.position.y,
      width: output.resolution.width / output.scale,
      height: output.resolution.height / output.scale,
    };
  }
  return rect;
}
