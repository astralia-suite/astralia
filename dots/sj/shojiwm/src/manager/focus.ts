import {
  COMPOSITOR,
  type PointerMoveEvent,
  type WaylandWindow,
  type WindowActivateRequestEvent,
} from "shoji_wm";
import { WINDOW_MANAGEMENT_ANIMATION_DURATION } from "../lib/animation";
import { contains } from "../lib/geometry";
import {
  withoutSSD,
  WINDOW_STATE_RECT,
  WINDOW_STATE_MINIMIZED,
  WINDOW_STATE_WORKSPACE_OFFSET_Y,
  WINDOW_STATE_URGENT,
} from "../lib/window-state";
import type { Workspace } from "../workspace/workspace";
import type { Modes } from "./modes";
import type { Navigation } from "./navigation";
import { outputAt } from "./rects";
import type { Registry } from "./registry";

// Decides which window has focus: activation, directions and hover.
export class Focus {
  private readonly registry: Registry;
  private readonly navigation: Navigation;
  private readonly modes: Modes;
  public lastPointerPosition: PointerMoveEvent["position"] | null = null;
  // Lets the dock pick the most-recently-used window of an app.
  public readonly lastFocusedAt = new Map<string, number>();
  private readonly pendingInitialFocusByWindowId = new Map<string, number>();
  private lastPointerTarget: PointerMoveEvent["target"] = { kind: "none" };

  public constructor(registry: Registry, navigation: Navigation, modes: Modes) {
    this.registry = registry;
    this.navigation = navigation;
    this.modes = modes;
  }

  public onActivate(event: WindowActivateRequestEvent) {
    const workspaceForUrgency = this.registry.owner(event.window);
    if (
      event.source === "xdg-activation" &&
      !event.window.isFocused() &&
      !(workspaceForUrgency?.isShown() ?? false)
    ) {
      // A background app asked for attention rather than the user driving
      // this — flag it instead of stealing focus out from under them.
      event.window.state[WINDOW_STATE_URGENT].set(true);
      return;
    }
    const wasMinimized = event.window.state[WINDOW_STATE_MINIMIZED]();
    if (wasMinimized) {
      this.modes.onMinimize({
        window: event.window,
        minimized: false,
        source:
          event.source === "xdg-activation" ||
          event.source === "xwayland" ||
          event.source === "keybind"
            ? event.source
            : "api",
        timestamp: event.timestamp,
      });
    }
    const workspace = this.registry.owner(event.window);
    if (workspace) {
      // Same slide/fade as keyboard/gesture switching; no-op if already active.
      this.navigation.switchTo(workspace.monitor, workspace.index, {
        focusActiveAfter: false,
      });
    }
    // Overrides switchTo's focusSelected with the actual target.
    event.window.focus();
  }

  // Synchronous pan (not onFocus) matches Super+Ctrl+Left/Right's animation.
  public goTo(windowId: string): boolean {
    const window = this.registry.find(windowId);
    if (!window) {
      return false;
    }
    const workspace = this.registry.owner(window);
    if (!workspace) {
      return false;
    }

    if (window.state[WINDOW_STATE_MINIMIZED]()) {
      this.modes.onMinimize({
        window,
        minimized: false,
        source: "api",
        timestamp: Date.now(),
      });
    }

    // Skips implicit focus — its onFocus cycle would override our pan below.
    this.navigation.switchTo(workspace.monitor, workspace.index, {
      focusActiveAfter: false,
    });

    workspace.panTo(window);

    // Focus last so it overrides switchTo's focusSelected().
    window.focus();
    return true;
  }

  // Focus the next tile in a direction, or the adjacent monitor past the last one.
  public focusWindow(direction: "up" | "down" | "left" | "right") {
    withoutSSD(() => {
      const workspace = this.registry.current();
      if (workspace && (direction === "left" || direction === "right")) {
        const moved = workspace.focusStep(direction === "left" ? -1 : 1);
        this.registry.raiseFloats(workspace);
        if (moved) {
          return;
        }
      }
      this.navigation.focusMonitor(direction);
    });
  }

  public stampFocus(windowId: string) {
    this.lastFocusedAt.set(windowId, Date.now());
  }

  public onPointerMove(event: PointerMoveEvent) {
    this.registry.ensureAll();
    this.registry.currentMonitor =
      event.outputName ?? this.registry.currentMonitor;
    this.lastPointerPosition = event.position;
    this.lastPointerTarget = event.target;
    this.hoverFocus(event.target, event.outputName);
  }

  private hoverFocus(target: PointerMoveEvent["target"], monitorHint?: string) {
    if (target.kind !== "window") {
      return;
    }

    const workspace = Array.from(this.registry.workspaces.values()).find(
      (workspace) => workspace.find(target.windowId),
    );
    const window = workspace?.find(target.windowId);
    if (!workspace || !window) {
      return;
    }

    if (!workspace.isShown()) {
      return;
    }

    const focused = workspace.hoverFocus(window);
    if (!focused) {
      return;
    }

    this.registry.currentMonitor =
      monitorHint && COMPOSITOR.output.list.includes(monitorHint)
        ? monitorHint
        : workspace.monitor;
  }

  public hoverFocusAt(
    position: PointerMoveEvent["position"] | null | undefined,
    monitorHint?: string,
  ) {
    if (!position || this.lastPointerTarget.kind === "layer") {
      return;
    }

    const monitor =
      monitorHint && COMPOSITOR.output.list.includes(monitorHint)
        ? monitorHint
        : (outputAt(position.x, position.y) ?? this.registry.currentMonitor);
    const workspace = this.registry.shownOn(monitor);
    if (!workspace?.isShown()) {
      return;
    }

    const window = workspace
      .list()
      .filter(
        (window) =>
          !window.state[WINDOW_STATE_MINIMIZED]() &&
          this.registry.windowStack.has(window) &&
          contains(
            window.state[WINDOW_STATE_RECT](),
            position.x,
            position.y - window.state[WINDOW_STATE_WORKSPACE_OFFSET_Y](),
          ),
      )
      .sort(
        (a, b) =>
          this.registry.windowStack.zIndexValue(b) -
          this.registry.windowStack.zIndexValue(a),
      )[0];
    if (!window || !workspace.hoverFocus(window)) {
      return;
    }
    this.registry.currentMonitor = monitor;
  }

  public markOpening(window: WaylandWindow) {
    const token = Date.now();
    this.pendingInitialFocusByWindowId.set(window.id, token);
    setTimeout(() => {
      if (this.pendingInitialFocusByWindowId.get(window.id) === token) {
        this.pendingInitialFocusByWindowId.delete(window.id);
      }
    }, WINDOW_MANAGEMENT_ANIMATION_DURATION);
  }

  public isSettling(
    window: WaylandWindow,
    workspace: Workspace | undefined,
  ): boolean {
    if (!workspace?.isShown()) {
      return false;
    }
    if (this.pendingInitialFocusByWindowId.delete(window.id)) {
      return false;
    }
    for (const pendingWindowId of this.pendingInitialFocusByWindowId.keys()) {
      if (
        workspace.isSelected(pendingWindowId) &&
        workspace.find(pendingWindowId)
      ) {
        return true;
      }
    }
    return false;
  }
}
