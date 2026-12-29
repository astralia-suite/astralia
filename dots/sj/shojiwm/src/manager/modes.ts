import {
  read,
  type WaylandWindow,
  type WindowFullscreenRequestEvent,
  type WindowMaximizeRequestEvent,
  type WindowMinimizeRequestEvent,
} from "shoji_wm";
import {
  tween,
  stopTween,
  WINDOW_MANAGEMENT_ANIMATION_DURATION,
  WINDOW_MANAGEMENT_EASING,
  animMinimize,
} from "../lib/animation";
import {
  markDirty,
  WINDOW_STATE_RECT,
  WINDOW_STATE_RESTORE_RECT,
  WINDOW_STATE_MINIMIZED,
  WINDOW_STATE_MINIMIZE_VISUAL_IDLE,
  WINDOW_STATE_MONOCLE,
  WINDOW_STATE_FULLSCREEN,
  WINDOW_STATE_FULLSCREEN_RESTORE_RECT,
} from "../lib/window-state";
import { monocleRectFor, fullscreenRectFor } from "./rects";
import type { Registry } from "./registry";
import type { Snap } from "./snap";

// Monocle, fullscreen and minimize.
export class Modes {
  private readonly registry: Registry;
  private readonly snap: Snap;

  public constructor(registry: Registry, snap: Snap) {
    this.registry = registry;
    this.snap = snap;
  }

  public onMaximize(event: WindowMaximizeRequestEvent) {
    // Monocle only enters via Super+F (toggleMonocle calls
    // window.maximize(), source "api"). Every other source — client CSD
    // buttons, xwayland _NET_WM_STATE_MAXIMIZED, clients replaying their
    // own "was maximized" state on launch (Zen/Firefox does this) — is
    // ignored, so nothing but the keybind can put a window into monocle.
    if (event.maximized && event.source !== "api") {
      return;
    }

    const workspace = this.registry.owner(event.window);

    const window = event.window;
    window.state[WINDOW_STATE_MINIMIZED].set(false);
    this.snap.clearSnap(window);

    if (workspace && !workspace.isFloating(window)) {
      if (!event.maximized) {
        window.state[WINDOW_STATE_RESTORE_RECT].set(null);
        window.state[WINDOW_STATE_MONOCLE].set(false);
        workspace.layout();
        this.registry.raiseFloats(workspace);
        return;
      }

      window.state[WINDOW_STATE_RESTORE_RECT].set(null);
      window.state[WINDOW_STATE_MONOCLE].set(true);
      workspace.panTo(window);
      workspace.layout();
      this.registry.raiseFloats(workspace);
      window.focus();
      return;
    }

    if (!event.maximized) {
      const restoreRect = window.state[WINDOW_STATE_RESTORE_RECT]();
      if (restoreRect) {
        workspace?.saveFloat(window, restoreRect);
        tween(
          window,
          WINDOW_STATE_RECT,
          restoreRect,
          WINDOW_MANAGEMENT_EASING,
          WINDOW_MANAGEMENT_ANIMATION_DURATION,
        );
      }
      window.state[WINDOW_STATE_RESTORE_RECT].set(null);
      window.state[WINDOW_STATE_MONOCLE].set(false);
      return;
    }

    if (!window.state[WINDOW_STATE_MONOCLE]()) {
      const currentRect = window.state[WINDOW_STATE_RECT]();
      const currentWidth = read(currentRect.width);
      const currentHeight = read(currentRect.height);
      if (currentWidth > 1 && currentHeight > 1) {
        window.state[WINDOW_STATE_RESTORE_RECT].set(currentRect);
      }
    }
    const monocleRect = monocleRectFor(window, this.registry.currentMonitor);
    workspace?.saveFloat(window, monocleRect);
    tween(
      window,
      WINDOW_STATE_RECT,
      monocleRect,
      WINDOW_MANAGEMENT_EASING,
      WINDOW_MANAGEMENT_ANIMATION_DURATION,
    );
    window.state[WINDOW_STATE_MONOCLE].set(true);
    this.registry.raiseFloats(workspace);
  }

  public onMinimize(event: WindowMinimizeRequestEvent) {
    const wasMinimized = event.window.state[WINDOW_STATE_MINIMIZED]();
    const workspace = this.registry.owner(event.window);
    if (wasMinimized !== event.minimized) {
      stopTween(event.window, WINDOW_STATE_RECT);
      if (!event.minimized) {
        event.window.state[WINDOW_STATE_MINIMIZE_VISUAL_IDLE].set(false);
      }
      event.window.state[WINDOW_STATE_MINIMIZED].set(event.minimized);
      if (event.minimized) {
        event.window.state[WINDOW_STATE_MINIMIZE_VISUAL_IDLE].set(true);
      }
      markDirty(event.window);
      animMinimize(event.window, event.minimized);
    }
    if (workspace) {
      if (!event.minimized && !workspace.isFloating(event.window)) {
        workspace.select(event.window);
      } else {
        workspace.layout();
      }
      this.registry.raiseFloats(workspace);
    }
  }

  public onFullscreen(event: WindowFullscreenRequestEvent) {
    const window = event.window;
    const workspace = this.registry.owner(window);
    window.state[WINDOW_STATE_MINIMIZED].set(false);
    this.snap.clearSnap(window);

    if (!event.fullscreen) {
      const restoreRect = window.state[WINDOW_STATE_FULLSCREEN_RESTORE_RECT]();
      window.state[WINDOW_STATE_FULLSCREEN].set(false);
      window.state[WINDOW_STATE_FULLSCREEN_RESTORE_RECT].set(null);
      if (workspace && !workspace.isFloating(window)) {
        workspace.layout();
        this.registry.raiseFloats(workspace);
        return;
      }
      if (restoreRect) {
        workspace?.saveFloat(window, restoreRect);
        tween(
          window,
          WINDOW_STATE_RECT,
          restoreRect,
          WINDOW_MANAGEMENT_EASING,
          WINDOW_MANAGEMENT_ANIMATION_DURATION,
        );
      }
      this.registry.raiseFloats(workspace);
      return;
    }

    if (!window.state[WINDOW_STATE_FULLSCREEN]()) {
      const currentRect = window.state[WINDOW_STATE_RECT]();
      const currentWidth = read(currentRect.width);
      const currentHeight = read(currentRect.height);
      if (currentWidth > 1 && currentHeight > 1) {
        window.state[WINDOW_STATE_FULLSCREEN_RESTORE_RECT].set(currentRect);
      }
    }
    const fullscreenRect = fullscreenRectFor(
      window,
      this.registry.currentMonitor,
      event.outputName,
    );
    window.state[WINDOW_STATE_FULLSCREEN].set(true);
    workspace?.select(window);
    workspace?.saveFloat(window, fullscreenRect);
    tween(
      window,
      WINDOW_STATE_RECT,
      fullscreenRect,
      WINDOW_MANAGEMENT_EASING,
      WINDOW_MANAGEMENT_ANIMATION_DURATION,
    );
    this.registry.raiseFloats(workspace);
    window.focus();
  }

  public toggleMonocle() {
    for (const workspace of this.registry.workspaces.values()) {
      const focused = workspace.focused();
      if (!focused || !read(focused.isResizable)) {
        continue;
      }

      if (focused.state[WINDOW_STATE_MONOCLE]()) {
        focused.unmaximize();
      } else {
        focused.maximize();
      }
      return;
    }
  }

  public toggleFullscreen() {
    for (const workspace of this.registry.workspaces.values()) {
      const focused = workspace.focused();
      if (!focused) {
        continue;
      }

      if (focused.state[WINDOW_STATE_FULLSCREEN]()) {
        focused.unfullscreen();
      } else {
        focused.fullscreen();
      }
      return;
    }
  }

  public exitMonocle(window: WaylandWindow): boolean {
    if (!window.state[WINDOW_STATE_MONOCLE]()) {
      return false;
    }

    window.state[WINDOW_STATE_MONOCLE].set(false);
    window.state[WINDOW_STATE_RESTORE_RECT].set(null);
    this.snap.clearSnap(window);
    window.unmaximize();
    return true;
  }
}
