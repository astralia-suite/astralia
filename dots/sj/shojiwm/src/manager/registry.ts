import { COMPOSITOR, createWindowStack, type WaylandWindow } from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import { TILE_MAX_COLUMNS, WORKSPACES_PER_MONITOR } from "../config/constants";
import { debug } from "../lib/debug";
import { wsKey } from "../lib/geometry";
import type { SavedWorkspace } from "../workspace/snapshot";
import { Workspace } from "../workspace/workspace";
import { monocleRectFor } from "./rects";

export interface SavedWm {
  currentMonitor: string;
  activeWorkspaceByMonitor: [string, number][];
  workspaces: SavedWorkspace[];
}

// The shared state of the window manager: every workspace, which one each
// monitor shows, the current monitor and the window stacking order.
export class Registry {
  public readonly workspaces = new Map<string, Workspace>();
  public readonly activeWorkspaceByMonitor = new Map<string, number>();
  public readonly windowStack = createWindowStack();
  public readonly naturalRootRect: (rect: WaylandWindow) => ManagedWindowRect;
  public currentMonitor = "";
  // Per-monitor default column count, ports Hyprland's layout.lua
  // resolve_max_cols (device/*.lua's `L.register({ [name] = cols })`).
  // Keys are port names or EDID models.
  // Falls back to TILE_MAX_COLUMNS for any monitor not listed.
  private readonly columnsByMonitor: Record<string, number>;

  public constructor(
    naturalRootRect: (rect: WaylandWindow) => ManagedWindowRect,
    columnsByMonitor: Record<string, number>,
  ) {
    this.naturalRootRect = naturalRootRect;
    this.columnsByMonitor = columnsByMonitor;
    this.ensureAll();
  }

  public current(): Workspace | undefined {
    this.ensureAll();
    return (
      this.shownOn(this.currentMonitor) ?? this.workspaces.values().next().value
    );
  }

  public monitor(): string {
    this.ensureAll();
    return this.currentMonitor || COMPOSITOR.output.list.at(0) || "";
  }

  public shownOn(monitor: string): Workspace | undefined {
    if (!monitor) {
      return undefined;
    }
    return this.workspace(
      monitor,
      this.activeWorkspaceByMonitor.get(monitor) ?? 1,
    );
  }

  public shownIndex(monitor: string): number {
    return this.activeWorkspaceByMonitor.get(monitor) ?? 1;
  }

  public workspace(monitor: string, index: number): Workspace {
    const key = wsKey(monitor, index);
    let workspace = this.workspaces.get(key);
    if (!workspace) {
      workspace = new Workspace(
        index,
        monitor,
        this.naturalRootRect,
        (window) => monocleRectFor(window, this.currentMonitor, monitor),
        (monitor) => this.shownIndex(monitor),
        (monitor) => this.defaultColumns(monitor),
      );
      this.workspaces.set(key, workspace);
    }
    return workspace;
  }

  public ensureAll() {
    for (const monitor of COMPOSITOR.output.list) {
      if (!this.activeWorkspaceByMonitor.has(monitor)) {
        this.activeWorkspaceByMonitor.set(monitor, 1);
      }
      for (let index = 1; index <= WORKSPACES_PER_MONITOR; index += 1) {
        this.workspace(monitor, index);
      }
    }

    if (
      !this.currentMonitor ||
      !COMPOSITOR.output.list.includes(this.currentMonitor)
    ) {
      this.currentMonitor = COMPOSITOR.output.list.at(0) ?? "";
    }
  }

  public syncShown() {
    for (const workspace of this.workspaces.values()) {
      workspace.setShown(workspace.isShown());
    }
  }

  public owner(window: WaylandWindow): Workspace | undefined {
    for (const workspace of this.workspaces.values()) {
      if (workspace.has(window)) {
        return workspace;
      }
    }
    return undefined;
  }

  public restoringOwner(window: WaylandWindow): Workspace | undefined {
    for (const workspace of this.workspaces.values()) {
      if (workspace.isRestoring(window.id)) {
        return workspace;
      }
    }
    return undefined;
  }

  public find(windowId: string): WaylandWindow | undefined {
    for (const workspace of this.workspaces.values()) {
      const found = workspace.find(windowId);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  public raiseFloats(workspace: Workspace | undefined) {
    if (!workspace) {
      return;
    }

    const floating = workspace
      .floats()
      .filter((window) => this.windowStack.has(window))
      .sort(
        (a, b) =>
          this.windowStack.zIndexValue(a) - this.windowStack.zIndexValue(b),
      );

    for (const window of floating) {
      this.windowStack.raise(window);
    }
  }

  private defaultColumns(monitor: string): number {
    const model = COMPOSITOR.output.get(monitor)?.model ?? "";
    return (
      this.columnsByMonitor[monitor] ??
      this.columnsByMonitor[model] ??
      TILE_MAX_COLUMNS
    );
  }

  public save(): SavedWm {
    const snapshot = {
      currentMonitor: this.currentMonitor,
      activeWorkspaceByMonitor: Array.from(
        this.activeWorkspaceByMonitor.entries(),
      ),
      workspaces: Array.from(this.workspaces.values()).map((workspace) =>
        workspace.save(),
      ),
    };
    debug("wm.save", {
      currentMonitor: snapshot.currentMonitor,
      workspaceCount: snapshot.workspaces.length,
      workspaces: snapshot.workspaces.map((workspace) => ({
        monitor: workspace.monitor,
        index: workspace.index,
        selectedId: workspace.selectedId,
        windowIds: workspace.windows.map((window) => window.id),
      })),
    });
    return snapshot;
  }

  public load(snapshot: SavedWm) {
    debug("wm.load", {
      currentMonitor: snapshot.currentMonitor,
      workspaceCount: snapshot.workspaces.length,
      workspaces: snapshot.workspaces.map((workspace) => ({
        monitor: workspace.monitor,
        index: workspace.index,
        selectedId: workspace.selectedId,
        windowIds: workspace.windows.map((window) => window.id),
      })),
    });
    this.currentMonitor = snapshot.currentMonitor;
    this.activeWorkspaceByMonitor.clear();
    for (const [monitor, index] of snapshot.activeWorkspaceByMonitor) {
      this.activeWorkspaceByMonitor.set(monitor, index);
    }
    this.workspaces.clear();
    for (const workspaceSnapshot of snapshot.workspaces) {
      const workspace = this.workspace(
        workspaceSnapshot.monitor,
        workspaceSnapshot.index,
      );
      workspace.load(workspaceSnapshot);
    }
  }
}
