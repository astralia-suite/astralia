import {
  COMPOSITOR,
  read,
  type WaylandWindow,
  type WindowMoveEvent,
} from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import {
  SNAP_EDGE_PX,
  SNAP_CORNER_PX,
  SNAP_GAP_PX,
  MONOCLE_WINDOW_PADDING,
} from "../config/constants";
import {
  tween,
  WINDOW_MANAGEMENT_ANIMATION_DURATION,
  WINDOW_MANAGEMENT_EASING,
} from "../lib/animation";
import {
  inset,
  zonesOverlap,
  type SnapZone,
  type LayoutSnapZone,
} from "../lib/geometry";
import {
  WINDOW_STATE_RECT,
  WINDOW_STATE_RESTORE_RECT,
  WINDOW_STATE_MONOCLE,
  WINDOW_STATE_SNAP_ZONE,
  WINDOW_STATE_SNAP_MONITOR,
} from "../lib/window-state";
import type { Workspace } from "../workspace/workspace";
import { outputRect, monocleRectFor } from "./rects";
import type { Registry } from "./registry";

export interface SnapPreviewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SnapPreviewPayload {
  monitor: string;
  rect: SnapPreviewRect | null;
  kind: "floating" | "tiling";
}

export type SnapPreviewBroadcaster = (preview: SnapPreviewPayload) => void;

// Snaps floating windows to screen edges, with a live preview.
export class Snap {
  private readonly registry: Registry;
  private snapPreviewBroadcaster: SnapPreviewBroadcaster | null = null;
  private floatingSnap: {
    windowId: string;
    monitor: string;
    zone: SnapZone;
    rect: ManagedWindowRect;
  } | null = null;

  public constructor(registry: Registry) {
    this.registry = registry;
  }

  public onSnapPreview(broadcaster: SnapPreviewBroadcaster | null) {
    this.snapPreviewBroadcaster = broadcaster;
  }

  public snapMove(event: WindowMoveEvent) {
    if (event.modifiers.shift) {
      this.hidePreview();
      return;
    }
    if (event.phase === "start") {
      this.hidePreview();
      return;
    }
    if (event.phase === "end" || event.phase === "cancel") {
      return;
    }

    const monitor =
      event.outputName && COMPOSITOR.output.list.includes(event.outputName)
        ? event.outputName
        : this.registry.currentMonitor;
    const zone = monitor
      ? this.zoneAt(monitor, event.currentPointer.x, event.currentPointer.y)
      : null;

    if (!monitor || !zone) {
      this.hidePreview();
      return;
    }

    const rect = this.zoneRect(monitor, zone);
    if (!rect) {
      this.hidePreview();
      return;
    }
    if (
      this.floatingSnap &&
      (this.floatingSnap.windowId !== event.window.id ||
        this.floatingSnap.monitor !== monitor)
    ) {
      this.preview(this.floatingSnap.monitor, null, "floating");
    }
    this.floatingSnap = { windowId: event.window.id, monitor, zone, rect };
    this.preview(monitor, rect, "floating");
  }

  // Returns true if snapped, so caller skips its own drop-position handling.
  public snapDrop(
    event: WindowMoveEvent,
    workspace: Workspace | undefined,
  ): boolean {
    if (event.modifiers.shift) {
      this.hidePreview();
      return false;
    }
    const snap = this.floatingSnap;
    this.floatingSnap = null;
    if (!snap || snap.windowId !== event.window.id) {
      if (snap) {
        this.preview(snap.monitor, null, "floating");
      }
      return false;
    }

    this.preview(snap.monitor, null, "floating");
    if (event.phase !== "end") {
      return false;
    }

    const window = event.window;
    const isMonocle = window.state[WINDOW_STATE_MONOCLE]();

    if (snap.zone === "monocle") {
      this.clearSnap(window);
      // Real maximize() keeps the compositor's isMaximized/SSD icon in sync.
      if (!isMonocle) {
        window.maximize();
      } else {
        const rect = monocleRectFor(window, this.registry.currentMonitor);
        tween(
          window,
          WINDOW_STATE_RECT,
          rect,
          WINDOW_MANAGEMENT_EASING,
          WINDOW_MANAGEMENT_ANIMATION_DURATION,
        );
        workspace?.saveFloat(window, rect);
      }
    } else {
      // Clear restore rect first so unmaximize() doesn't fight the snap anim.
      if (isMonocle) {
        window.state[WINDOW_STATE_RESTORE_RECT].set(null);
        window.state[WINDOW_STATE_MONOCLE].set(false);
        window.unmaximize();
      }
      tween(
        window,
        WINDOW_STATE_RECT,
        snap.rect,
        WINDOW_MANAGEMENT_EASING,
        WINDOW_MANAGEMENT_ANIMATION_DURATION,
      );
      this.setSnap(workspace, window, snap.monitor, snap.zone);
      workspace?.saveFloat(window, snap.rect);
    }
    this.registry.raiseFloats(workspace);
    return true;
  }

  public hidePreview() {
    if (!this.floatingSnap) {
      return;
    }
    this.preview(this.floatingSnap.monitor, null, "floating");
    this.floatingSnap = null;
  }

  public preview(
    monitor: string,
    rect: ManagedWindowRect | null,
    kind: "floating" | "tiling",
  ) {
    if (!this.snapPreviewBroadcaster) {
      return;
    }
    if (!rect) {
      this.snapPreviewBroadcaster({ monitor, rect: null, kind });
      return;
    }
    const output = COMPOSITOR.output.current[monitor];
    const ox = output?.position.x ?? 0;
    const oy = output?.position.y ?? 0;
    this.snapPreviewBroadcaster({
      monitor,
      kind,
      rect: {
        x: read(rect.x) - ox,
        y: read(rect.y) - oy,
        width: read(rect.width),
        height: read(rect.height),
      },
    });
  }

  public clearSnap(window: WaylandWindow): void {
    window.state[WINDOW_STATE_SNAP_ZONE].set(null);
    window.state[WINDOW_STATE_SNAP_MONITOR].set(null);
  }

  private setSnap(
    workspace: Workspace | undefined,
    window: WaylandWindow,
    monitor: string,
    zone: LayoutSnapZone,
  ): void {
    if (workspace) {
      for (const other of workspace.list()) {
        if (other.id === window.id) {
          continue;
        }
        if (
          other.state[WINDOW_STATE_SNAP_MONITOR]() === monitor &&
          zonesOverlap(other.state[WINDOW_STATE_SNAP_ZONE](), zone)
        ) {
          this.clearSnap(other);
        }
      }
    }

    window.state[WINDOW_STATE_SNAP_ZONE].set(zone);
    window.state[WINDOW_STATE_SNAP_MONITOR].set(monitor);
  }

  private zoneAt(monitor: string, px: number, py: number): SnapZone | null {
    const full = outputRect(monitor);
    if (!full) {
      return null;
    }
    const left = read(full.x);
    const top = read(full.y);
    const right = left + read(full.width);
    const bottom = top + read(full.height);

    const nearLeft = px <= left + SNAP_EDGE_PX;
    const nearRight = px >= right - SNAP_EDGE_PX;
    const nearTop = py <= top + SNAP_EDGE_PX;

    // Corners win over edges so the quarters stay reachable.
    if (nearLeft && py <= top + SNAP_CORNER_PX) return "top-left";
    if (nearLeft && py >= bottom - SNAP_CORNER_PX) return "bottom-left";
    if (nearRight && py <= top + SNAP_CORNER_PX) return "top-right";
    if (nearRight && py >= bottom - SNAP_CORNER_PX) return "bottom-right";
    if (nearTop) return "monocle";
    if (nearLeft) return "left";
    if (nearRight) return "right";
    return null;
  }

  private zoneRect(monitor: string, zone: SnapZone): ManagedWindowRect | null {
    const base = this.snapArea(monitor);
    if (!base) {
      return null;
    }
    const bx = read(base.x);
    const by = read(base.y);
    const bw = read(base.width);
    const bh = read(base.height);
    const halfW = (bw - SNAP_GAP_PX) / 2;
    const halfH = (bh - SNAP_GAP_PX) / 2;
    const rightX = bx + halfW + SNAP_GAP_PX;
    const bottomY = by + halfH + SNAP_GAP_PX;

    switch (zone) {
      case "monocle":
        return { x: bx, y: by, width: bw, height: bh };
      case "left":
        return { x: bx, y: by, width: halfW, height: bh };
      case "right":
        return { x: rightX, y: by, width: halfW, height: bh };
      case "top-left":
        return { x: bx, y: by, width: halfW, height: halfH };
      case "top-right":
        return { x: rightX, y: by, width: halfW, height: halfH };
      case "bottom-left":
        return { x: bx, y: bottomY, width: halfW, height: halfH };
      case "bottom-right":
        return { x: rightX, y: bottomY, width: halfW, height: halfH };
    }
  }

  // Reuses monocle padding as the snap-rect inset for edge-to-edge consistency.
  private snapArea(monitor: string): ManagedWindowRect | null {
    const usable = COMPOSITOR.layer.usableArea(monitor) ?? outputRect(monitor);
    if (!usable) {
      return null;
    }
    return inset(usable, MONOCLE_WINDOW_PADDING);
  }
}
