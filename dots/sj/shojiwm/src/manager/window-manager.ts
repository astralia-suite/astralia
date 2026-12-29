import {
  dropWindowState,
  type GestureSwipeEvent,
  type OutputChangeEvent,
  type PointerMoveEvent,
  type ReadonlySignal,
  type WaylandWindow,
  type WindowActivateRequestEvent,
  type WindowFullscreenRequestEvent,
  type WindowMaximizeRequestEvent,
  type WindowMinimizeRequestEvent,
  type WindowMoveEvent,
  type WindowResizeEvent,
} from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import type { ColumnAlign } from "../config/constants";
import {
  OPEN_CLOSE_ANIMATION_DURATION,
  animOpen,
  animClose,
} from "../lib/animation";
import { debug } from "../lib/debug";
import { WINDOW_STATE_RECT, WINDOW_STATE_URGENT } from "../lib/window-state";
import type { Workspace } from "../workspace/workspace";
import { Commands } from "./commands";
import { Drag } from "./drag";
import { Focus } from "./focus";
import { Gestures, type WorkspaceGestureSpeedConfig } from "./gestures";
import { Modes } from "./modes";
import { Navigation, type WorkspaceChangeBroadcaster } from "./navigation";
import { Registry, type SavedWm } from "./registry";
import { Resize } from "./resize";
import { Snap, type SnapPreviewBroadcaster } from "./snap";
import { Transfer } from "./transfer";
import { buildView, type WorkspacesView } from "./view";

// The window manager's public API. Window and output lifecycle live here; the
// rest is forwarded to the part that owns it.
export class WindowManager {
  private readonly registry: Registry;
  private readonly navigation: Navigation;
  private readonly snap: Snap;
  private readonly modes: Modes;
  private readonly commands: Commands;
  private readonly focus: Focus;
  private readonly resize: Resize;
  private readonly drag: Drag;
  private readonly gestures: Gestures;
  private readonly transfer: Transfer;

  public constructor(
    naturalRootRect: (rect: WaylandWindow) => ManagedWindowRect,
    columnsByMonitor: Record<string, number> = {},
    excludedMonitors: readonly string[] = [],
  ) {
    this.registry = new Registry(naturalRootRect, columnsByMonitor);
    this.navigation = new Navigation(this.registry, () =>
      this.gestures.cancel(),
    );
    this.snap = new Snap(this.registry);
    this.modes = new Modes(this.registry, this.snap);
    this.commands = new Commands(this.registry);
    this.focus = new Focus(this.registry, this.navigation, this.modes);
    this.resize = new Resize(this.registry, this.modes);
    this.drag = new Drag(this.registry, this.navigation, this.snap, this.modes);
    this.gestures = new Gestures(this.registry, this.navigation, this.focus);
    this.transfer = new Transfer(
      this.registry,
      this.navigation,
      excludedMonitors,
    );
  }

  // =========
  // LIFECYCLE
  // =========
  public onOpen(window: WaylandWindow) {
    window.focus();
    this.registry.windowStack.add(window);

    window.setCloseAnimationDuration(OPEN_CLOSE_ANIMATION_DURATION);
    console.info(
      `window-lifecycle open windowId=${window.id} appId=${window.appId()} title=${window.title.peek()}`,
    );
  }

  public onFirstCommit(window: WaylandWindow) {
    if (!this.registry.windowStack.has(window)) {
      this.registry.windowStack.add(window, { at: "back" });
    }
    window.setCloseAnimationDuration(OPEN_CLOSE_ANIMATION_DURATION);

    let restoredExistingWindow = false;
    const workspace =
      this.registry.restoringOwner(window) ?? this.registry.current();
    const willTile = workspace ? !workspace.isFloating(window) : false;
    if (workspace) {
      restoredExistingWindow = workspace.add(window);
      if (!restoredExistingWindow && willTile) {
        this.focus.markOpening(window);
      }
      this.registry.raiseFloats(workspace);
      this.registry.syncShown();
    } else {
      window.state[WINDOW_STATE_RECT].set(
        this.registry.naturalRootRect(window),
      );
    }

    if (!restoredExistingWindow) {
      animOpen(window);
    }
    debug("wm.firstCommit", {
      windowId: window.id,
      title: window.title.peek(),
      workspace: workspace
        ? { monitor: workspace.monitor, index: workspace.index }
        : null,
      restoredExistingWindow,
      scheduledOpenAnimation: !restoredExistingWindow,
    });
  }

  public onStartClose(window: WaylandWindow) {
    animClose(window);

    for (const workspace of this.registry.workspaces.values()) {
      const nextFocus = workspace.remove(window);
      if (nextFocus !== undefined) {
        workspace.layout();
        nextFocus?.focus();
        break;
      }
    }
    this.registry.syncShown();
  }

  public onClose(window: WaylandWindow) {
    console.info(
      `window-lifecycle close windowId=${window.id} appId=${window.appId()} title=${window.title.peek()}`,
    );
    this.registry.windowStack.remove(window);
    for (const workspace of this.registry.workspaces.values()) {
      if (workspace.remove(window) !== undefined) {
        workspace.layout();
      }
    }
    this.registry.syncShown();
    // Without this, a window reusing a freed id inherits stale state.
    dropWindowState(window.id);
  }

  public onFocus(window: WaylandWindow, focused: boolean) {
    if (focused) {
      window.state[WINDOW_STATE_URGENT].set(false);
      this.registry.windowStack.raise(window);
      const workspace = this.registry.owner(window);
      if (this.focus.isSettling(window, workspace)) {
        this.registry.raiseFloats(workspace);
        return;
      }
      if (workspace?.isShown()) {
        workspace.select(window);
        this.registry.raiseFloats(workspace);
      }
    }
  }

  public onOutputChange(event: OutputChangeEvent) {
    const liveMonitors = new Set(
      event.outputs
        .filter((output) => output.enabled)
        .map((output) => output.name),
    );
    if (liveMonitors.size === 0) {
      return;
    }

    const fallbackMonitor =
      (this.registry.currentMonitor &&
      liveMonitors.has(this.registry.currentMonitor)
        ? this.registry.currentMonitor
        : undefined) ?? Array.from(liveMonitors)[0];
    if (!fallbackMonitor) {
      return;
    }

    // Workspace slots persist forever, keyed by connector name (Hyprland-style
    // persistent workspaces) — never deleted on disconnect, so a returning
    // monitor just picks its 10 slots back up untouched. Only the windows on
    // them need to move somewhere usable while the monitor is offline.
    const orphanedWorkspaces = Array.from(
      this.registry.workspaces.values(),
    ).filter(
      (workspace) =>
        !liveMonitors.has(workspace.monitor) && workspace.count() > 0,
    );
    if (orphanedWorkspaces.length > 0) {
      const fallbackWorkspace = this.registry.shownOn(fallbackMonitor)!;
      for (const workspace of orphanedWorkspaces) {
        for (const window of workspace.all().slice()) {
          const taken = workspace.take(window);
          if (taken) {
            fallbackWorkspace.receive(window, taken.snapshot);
          }
        }
      }
      this.registry.raiseFloats(fallbackWorkspace);
      fallbackWorkspace.layout({
        suppressSSDRebuild: false,
        animate: false,
        preserveMissingActive: true,
      });
    }

    if (!liveMonitors.has(this.registry.currentMonitor)) {
      this.registry.currentMonitor = fallbackMonitor;
    }
    this.registry.ensureAll();
    this.relayout();
    this.registry.syncShown();
  }

  public relayout() {
    this.registry.ensureAll();
    // Would clobber an in-flight drag (flashes monocle on layer-surface mount).
    if (this.drag.grabbing) {
      return;
    }
    for (const workspace of this.registry.workspaces.values()) {
      workspace.relayout();
    }
    this.registry.syncShown();
  }

  // ==================
  // POINTER & GESTURES
  // ==================
  public onResize(event: WindowResizeEvent) {
    this.resize.onResize(event);
  }

  public onMove(event: WindowMoveEvent) {
    this.drag.onMove(event);
  }

  public onPointerMove(event: PointerMoveEvent) {
    this.focus.onPointerMove(event);
  }

  public onSwipe(event: GestureSwipeEvent) {
    this.gestures.onSwipe(event);
  }

  public setSwipeSpeed(config: WorkspaceGestureSpeedConfig): void {
    this.gestures.setSwipeSpeed(config);
  }

  // ============
  // WINDOW MODES
  // ============
  // Ignored mid-drag, so a grab is never interrupted.
  public onMaximize(event: WindowMaximizeRequestEvent) {
    if (this.drag.grabbing) {
      return;
    }
    this.modes.onMaximize(event);
  }

  public onFullscreen(event: WindowFullscreenRequestEvent) {
    if (this.drag.grabbing) {
      return;
    }
    this.modes.onFullscreen(event);
  }

  public onMinimize(event: WindowMinimizeRequestEvent) {
    this.modes.onMinimize(event);
  }

  public toggleMonocle() {
    this.modes.toggleMonocle();
  }

  public toggleFullscreen() {
    this.modes.toggleFullscreen();
  }

  // ==================
  // FOCUS & NAVIGATION
  // ==================
  public onActivate(event: WindowActivateRequestEvent) {
    this.focus.onActivate(event);
  }

  public goTo(windowId: string): boolean {
    return this.focus.goTo(windowId);
  }

  public focusWindow(direction: "up" | "down" | "left" | "right") {
    this.focus.focusWindow(direction);
  }

  public focusMonitor(direction: "up" | "down" | "left" | "right"): boolean {
    return this.navigation.focusMonitor(direction);
  }

  public stampFocus(windowId: string) {
    this.focus.stampFocus(windowId);
  }

  public switchBy(direction: -1 | 1) {
    this.navigation.switchBy(direction);
  }

  public switchTo(
    monitor: string,
    targetIndex: number,
    options?: { focusActiveAfter?: boolean },
  ) {
    this.navigation.switchTo(monitor, targetIndex, options);
  }

  public current(): Workspace | undefined {
    return this.registry.current();
  }

  public monitor(): string {
    return this.registry.monitor();
  }

  // ==============
  // MOVING WINDOWS
  // ==============
  public moveWindow(
    direction: "up" | "down" | "left" | "right",
    windowId?: string,
  ): boolean {
    return this.transfer.moveWindow(direction, windowId);
  }

  public sendFocused(
    monitor: string,
    targetIndex: number,
    options?: { follow?: boolean },
  ) {
    this.transfer.sendFocused(monitor, targetIndex, options);
  }

  public send(
    windowId: string,
    monitor: string,
    targetIndex: number,
    options?: { follow?: boolean },
  ): boolean {
    return this.transfer.send(windowId, monitor, targetIndex, options);
  }

  public sendMany(
    windowIds: string[],
    monitor: string,
    targetIndex: number,
  ): { moved: string[]; missing: string[] } {
    return this.transfer.sendMany(windowIds, monitor, targetIndex);
  }

  public swapWindows(idA: string, idB: string): boolean {
    return this.transfer.swapWindows(idA, idB);
  }

  public swapWorkspace(monitor: string, targetIndex: number) {
    this.transfer.swapWorkspace(monitor, targetIndex);
  }

  public mergeInto(monitor: string, targetIndex: number) {
    this.transfer.mergeInto(monitor, targetIndex);
  }

  // ========
  // COMMANDS
  // ========
  public bumpColumns(delta: number): { index: number; columns: number } | null {
    return this.commands.bumpColumns(delta);
  }

  public toggleStrict(): { index: number; strict: boolean } | null {
    return this.commands.toggleStrict();
  }

  public align(align: ColumnAlign): { index: number } | null {
    return this.commands.align(align);
  }

  public resetLayout(): { index: number } | null {
    return this.commands.resetLayout();
  }

  public toggleFloat() {
    this.commands.toggleFloat();
  }

  public closeFocused() {
    this.commands.closeFocused();
  }

  public closeAll() {
    this.commands.closeAll();
  }

  public close(windowId: string): boolean {
    return this.commands.close(windowId);
  }

  public clear(monitor?: string, workspaceId?: number, scope?: "all"): void {
    this.commands.clear(monitor, workspaceId, scope);
  }

  // ==================
  // STATE & BROADCASTS
  // ==================
  public find(windowId: string): WaylandWindow | undefined {
    return this.registry.find(windowId);
  }

  public view(): WorkspacesView {
    return buildView(this.registry, this.focus.lastFocusedAt);
  }

  public zIndex(window: WaylandWindow): ReadonlySignal<number> {
    return this.registry.windowStack.zIndex(window);
  }

  public onSnapPreview(broadcaster: SnapPreviewBroadcaster | null) {
    this.snap.onSnapPreview(broadcaster);
  }

  public onWorkspaceChange(broadcaster: WorkspaceChangeBroadcaster | null) {
    this.navigation.onWorkspaceChange(broadcaster);
  }

  public save(): SavedWm {
    return this.registry.save();
  }

  public load(snapshot: SavedWm) {
    this.registry.load(snapshot);
  }
}
