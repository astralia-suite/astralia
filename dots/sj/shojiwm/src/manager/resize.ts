import { read, type WaylandWindow, type WindowResizeEvent } from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import { stopTween } from "../lib/animation";
import { clamp, maxSize, resizeOrigin } from "../lib/geometry";
import { WINDOW_STATE_RECT } from "../lib/window-state";
import type { Modes } from "./modes";
import type { Registry } from "./registry";

// Resizes floating windows within their size limits.
export class Resize {
  private readonly registry: Registry;
  private readonly modes: Modes;

  public constructor(registry: Registry, modes: Modes) {
    this.registry = registry;
    this.modes = modes;
  }

  public onResize(event: WindowResizeEvent) {
    if (!read(event.window.isResizable)) {
      return;
    }

    const workspace = this.registry.owner(event.window);
    if (event.phase === "start" || event.phase === "update") {
      this.modes.exitMonocle(event.window);
    }

    if (workspace && !workspace.isFloating(event.window)) {
      // Tiled windows have fixed column widths — resize requests are a no-op.
      return;
    }

    const nextRect = this.constrainResize(event);
    stopTween(event.window, WINDOW_STATE_RECT);
    event.window.state[WINDOW_STATE_RECT].set(nextRect);
    workspace?.saveFloat(event.window, nextRect);
    this.registry.raiseFloats(workspace);
  }

  private constrainResize(event: WindowResizeEvent): ManagedWindowRect {
    const constraints = event.window.sizeConstraints();
    const extra = this.chromeSize(event.window);
    const minWidth = Math.max(1, constraints.min?.width ?? 1) + extra.width;
    const minHeight = Math.max(1, constraints.min?.height ?? 1) + extra.height;
    const maxWidth = maxSize(constraints, "width", extra.width);
    const maxHeight = maxSize(constraints, "height", extra.height);

    const width = clamp(
      event.currentRect.width,
      minWidth,
      Math.max(minWidth, maxWidth),
    );
    const height = clamp(
      event.currentRect.height,
      minHeight,
      Math.max(minHeight, maxHeight),
    );

    return {
      x: resizeOrigin(
        event.startRect,
        event.currentRect,
        width,
        event.edges.left,
        "x",
      ),
      y: resizeOrigin(
        event.startRect,
        event.currentRect,
        height,
        event.edges.top,
        "y",
      ),
      width,
      height,
    };
  }

  private chromeSize(window: WaylandWindow): {
    width: number;
    height: number;
  } {
    const natural = this.registry.naturalRootRect(window);
    return {
      width: Math.max(0, read(natural.width) - window.position.width),
      height: Math.max(0, read(natural.height) - window.position.height),
    };
  }
}
