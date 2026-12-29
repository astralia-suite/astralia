import {
  COMPOSITOR,
  read,
  type WaylandWindow,
  type WindowMoveEvent,
} from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import {
  TILE_DRAG_WORKSPACE_EDGE_PX,
  TILE_DRAG_WORKSPACE_SWITCH_INTERVAL_MS,
  WINDOW_BORDER_PX,
  TITLEBAR_HEIGHT,
} from "../config/constants";
import {
  tween,
  stopTween,
  MONOCLE_EXIT_GRAB_ANIMATION_DURATION,
  WINDOW_MANAGEMENT_EASING,
} from "../lib/animation";
import {
  WINDOW_STATE_RECT,
  WINDOW_STATE_RESTORE_RECT,
  WINDOW_STATE_MONOCLE,
  WINDOW_STATE_TILE_DRAGGING,
} from "../lib/window-state";
import type { Workspace } from "../workspace/workspace";
import type { Modes } from "./modes";
import type { Navigation } from "./navigation";
import { usableRect } from "./rects";
import type { Registry } from "./registry";
import type { Snap } from "./snap";

interface WorkspaceDrag {
  window: WaylandWindow;
  workspace: Workspace;
  lastWorkspaceSwitchAt: number;
}

// Moves windows with the pointer, tiled or floating.
export class Drag {
  private readonly registry: Registry;
  private readonly navigation: Navigation;
  private readonly snap: Snap;
  private readonly modes: Modes;
  private isGrabbing = false;
  private tileDrag: WorkspaceDrag | null = null;
  private floatingDrag: WorkspaceDrag | null = null;
  private monocleMoveDrag: {
    windowId: string;
    width: number;
    height: number;
  } | null = null;

  public constructor(
    registry: Registry,
    navigation: Navigation,
    snap: Snap,
    modes: Modes,
  ) {
    this.registry = registry;
    this.navigation = navigation;
    this.snap = snap;
    this.modes = modes;
  }

  public get grabbing(): boolean {
    return this.isGrabbing;
  }

  public onMove(event: WindowMoveEvent) {
    const workspace = this.registry.owner(event.window);
    if (workspace && !workspace.isFloating(event.window)) {
      this.dragTile(event, workspace);
      this.registry.raiseFloats(workspace);
      return;
    }

    if (workspace) {
      this.dragFloat(event, workspace);
      return;
    }

    const window = event.window;
    if (event.phase === "start" && window.state[WINDOW_STATE_MONOCLE]()) {
      const restoreRect =
        window.state[WINDOW_STATE_RESTORE_RECT]() ?? event.currentRect;
      this.monocleMoveDrag = {
        windowId: window.id,
        width: read(restoreRect.width),
        height: read(restoreRect.height),
      };
      this.modes.exitMonocle(window);
    }
    if (event.phase === "start") {
      this.isGrabbing = true;
      this.snap.clearSnap(window);
    }

    const monocleMoveDrag =
      this.monocleMoveDrag?.windowId === window.id
        ? this.monocleMoveDrag
        : null;
    if (monocleMoveDrag) {
      const nextRect = this.grabRect(
        event,
        monocleMoveDrag.width,
        monocleMoveDrag.height,
      );
      if (event.phase === "start") {
        tween(
          window,
          WINDOW_STATE_RECT,
          nextRect,
          WINDOW_MANAGEMENT_EASING,
          MONOCLE_EXIT_GRAB_ANIMATION_DURATION,
        );
      } else {
        stopTween(window, WINDOW_STATE_RECT);
        window.state[WINDOW_STATE_RECT].set(nextRect);
      }
      if (event.phase === "end") {
        this.isGrabbing = false;
        this.monocleMoveDrag = null;
        this.snap.snapDrop(event, workspace);
      } else if (event.phase === "cancel") {
        this.isGrabbing = false;
        this.monocleMoveDrag = null;
        this.snap.snapDrop(event, workspace);
      } else {
        this.snap.snapMove(event);
      }
      return;
    }

    if (event.phase === "end" || event.phase === "cancel") {
      this.isGrabbing = false;
      const snapped = this.snap.snapDrop(event, workspace);
      if (!snapped) {
        stopTween(window, WINDOW_STATE_RECT);
        window.state[WINDOW_STATE_RECT].set(event.currentRect);
      }
      this.registry.raiseFloats(workspace);
      return;
    }

    this.snap.snapMove(event);
    stopTween(window, WINDOW_STATE_RECT);
    window.state[WINDOW_STATE_RECT].set(event.currentRect);
    this.registry.raiseFloats(workspace);
  }

  private dragFloat(event: WindowMoveEvent, workspace: Workspace) {
    const window = event.window;
    if (
      event.phase === "start" ||
      !this.floatingDrag ||
      this.floatingDrag.window.id !== window.id
    ) {
      this.isGrabbing = true;
      this.floatingDrag = {
        window,
        workspace,
        lastWorkspaceSwitchAt: event.timestamp,
      };
      if (window.state[WINDOW_STATE_MONOCLE]()) {
        const restoreRect =
          window.state[WINDOW_STATE_RESTORE_RECT]() ?? event.currentRect;
        this.monocleMoveDrag = {
          windowId: window.id,
          width: read(restoreRect.width),
          height: read(restoreRect.height),
        };
        this.modes.exitMonocle(window);
      }
      this.snap.clearSnap(window);
    }

    const drag = this.floatingDrag;
    if (!drag) {
      return;
    }

    const monocleMoveDrag =
      this.monocleMoveDrag?.windowId === window.id
        ? this.monocleMoveDrag
        : null;
    const nextRect: ManagedWindowRect = monocleMoveDrag
      ? this.grabRect(event, monocleMoveDrag.width, monocleMoveDrag.height)
      : event.currentRect;

    if (monocleMoveDrag && event.phase === "start") {
      tween(
        window,
        WINDOW_STATE_RECT,
        nextRect,
        WINDOW_MANAGEMENT_EASING,
        MONOCLE_EXIT_GRAB_ANIMATION_DURATION,
      );
    } else {
      stopTween(window, WINDOW_STATE_RECT);
      window.state[WINDOW_STATE_RECT].set(nextRect);
    }

    if (event.phase !== "cancel") {
      const targetWorkspace = this.dragTarget(event, drag);
      if (targetWorkspace !== drag.workspace) {
        drag.workspace.removeFloating(window);
        drag.workspace.layout();
        if (!targetWorkspace.isFloating(window)) {
          this.snap.hidePreview();
          targetWorkspace.adoptDrag(window, nextRect);
          drag.workspace = targetWorkspace;
          this.floatingDrag = null;
          this.tileDrag = {
            window,
            workspace: targetWorkspace,
            lastWorkspaceSwitchAt: event.timestamp,
          };
          this.registry.syncShown();
          targetWorkspace.dragMove(window, nextRect, event.currentPointer.x);
          this.snap.preview(
            targetWorkspace.monitor,
            targetWorkspace.dropRect(),
            "tiling",
          );
          this.registry.raiseFloats(targetWorkspace);
          if (event.phase === "end") {
            targetWorkspace.dragEnd(window, false);
            this.tileDrag = null;
            this.monocleMoveDrag = null;
            this.isGrabbing = false;
          }
          window.focus();
          return;
        }
        targetWorkspace.adoptFloating(window, nextRect);
        drag.workspace = targetWorkspace;
        this.registry.syncShown();
        window.focus();
      } else {
        targetWorkspace.saveFloat(window, nextRect);
      }

      this.registry.raiseFloats(targetWorkspace);
      this.snap.snapMove(event);
    }

    if (event.phase === "end" || event.phase === "cancel") {
      const snapped = this.snap.snapDrop(event, drag.workspace);
      if (!snapped) {
        stopTween(window, WINDOW_STATE_RECT);
        window.state[WINDOW_STATE_RECT].set(nextRect);
        drag.workspace.saveFloat(window, nextRect);
      }
      this.registry.raiseFloats(drag.workspace);
      this.floatingDrag = null;
      if (monocleMoveDrag) {
        this.monocleMoveDrag = null;
      }
      this.isGrabbing = false;
    }
  }

  private dragTile(event: WindowMoveEvent, workspace: Workspace) {
    const window = event.window;
    if (
      event.phase === "start" ||
      !this.tileDrag ||
      this.tileDrag.window.id !== window.id
    ) {
      this.isGrabbing = true;
      workspace.dragStart(window, event.currentRect);
      this.tileDrag = {
        window,
        workspace,
        lastWorkspaceSwitchAt: event.timestamp,
      };
    }

    const drag = this.tileDrag;
    if (!drag) {
      return;
    }

    if (event.phase === "end" || event.phase === "cancel") {
      this.snap.preview(drag.workspace.monitor, null, "tiling");
      drag.workspace.dragEnd(window, event.phase === "cancel");
      this.tileDrag = null;
      this.isGrabbing = false;
      return;
    }

    let targetWorkspace = this.dragTarget(event, drag);
    if (targetWorkspace !== drag.workspace) {
      this.snap.preview(drag.workspace.monitor, null, "tiling");
      drag.workspace.removeDragged(window);
      drag.workspace.layout();
      if (targetWorkspace.isFloating(window)) {
        window.state[WINDOW_STATE_TILE_DRAGGING].set(false);
        targetWorkspace.adoptFloating(window, event.currentRect);
        this.tileDrag = null;
        this.floatingDrag = {
          window,
          workspace: targetWorkspace,
          lastWorkspaceSwitchAt: event.timestamp,
        };
        this.registry.syncShown();
        this.registry.raiseFloats(targetWorkspace);
        this.snap.snapMove(event);
        return;
      }
      targetWorkspace.adoptDrag(window, event.currentRect);
      drag.workspace = targetWorkspace;
      this.registry.syncShown();
    }

    targetWorkspace.dragMove(window, event.currentRect, event.currentPointer.x);
    this.snap.preview(
      targetWorkspace.monitor,
      targetWorkspace.dropRect(),
      "tiling",
    );
  }

  // Shared by tile and floating drags: Shift + top/bottom edge switches workspace.
  private dragTarget(event: WindowMoveEvent, drag: WorkspaceDrag): Workspace {
    const monitor =
      event.outputName && COMPOSITOR.output.list.includes(event.outputName)
        ? event.outputName
        : drag.workspace.monitor;
    let index = this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
    const edgeDirection = this.edgeDir(monitor, event.currentPointer.y);

    if (
      event.modifiers.shift &&
      edgeDirection !== 0 &&
      event.timestamp - drag.lastWorkspaceSwitchAt >=
        TILE_DRAG_WORKSPACE_SWITCH_INTERVAL_MS
    ) {
      const nextIndex = Math.max(1, index + edgeDirection);
      if (nextIndex !== index) {
        this.registry.currentMonitor = monitor;
        this.navigation.switchBy(edgeDirection);
        drag.lastWorkspaceSwitchAt = event.timestamp;
        index =
          this.registry.activeWorkspaceByMonitor.get(monitor) ?? nextIndex;
      }
    }

    return this.registry.workspace(monitor, index);
  }

  private edgeDir(monitor: string, y: number): -1 | 0 | 1 {
    const rect = usableRect(monitor);
    const top = read(rect.y);
    const height = read(rect.height);
    if (y < top + TILE_DRAG_WORKSPACE_EDGE_PX) {
      return -1;
    }
    if (y > top + height - TILE_DRAG_WORKSPACE_EDGE_PX) {
      return 1;
    }
    return 0;
  }

  private grabRect(
    event: WindowMoveEvent,
    width: number,
    height: number,
  ): ManagedWindowRect {
    const pointer = event.currentPointer;
    const titlebarCenterY = WINDOW_BORDER_PX + TITLEBAR_HEIGHT / 2;
    const pointerOffsetY =
      event.source === "modifier"
        ? height / 2
        : Math.min(height / 2, titlebarCenterY);

    return {
      x: pointer.x - width / 2,
      y: pointer.y - pointerOffsetY,
      width,
      height,
    };
  }
}
