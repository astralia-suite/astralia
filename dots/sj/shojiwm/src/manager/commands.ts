import { read } from "shoji_wm";
import type { ColumnAlign } from "../config/constants";
import { wsKey } from "../lib/geometry";
import { WINDOW_STATE_MANUAL_FLOAT } from "../lib/window-state";
import type { Registry } from "./registry";

// One-shot actions on the current workspace: columns, floating and closing.
export class Commands {
  private readonly registry: Registry;

  public constructor(registry: Registry) {
    this.registry = registry;
  }

  public bumpColumns(delta: number): { index: number; columns: number } | null {
    const workspace = this.registry.shownOn(this.registry.currentMonitor);
    if (!workspace) {
      return null;
    }
    return { index: workspace.index, columns: workspace.bumpColumns(delta) };
  }

  public toggleStrict(): { index: number; strict: boolean } | null {
    const workspace = this.registry.shownOn(this.registry.currentMonitor);
    if (!workspace) {
      return null;
    }
    return { index: workspace.index, strict: workspace.toggleStrict() };
  }

  public align(align: ColumnAlign): { index: number } | null {
    const workspace = this.registry.shownOn(this.registry.currentMonitor);
    if (!workspace) {
      return null;
    }
    workspace.align(align);
    return { index: workspace.index };
  }

  public resetLayout(): { index: number } | null {
    const workspace = this.registry.shownOn(this.registry.currentMonitor);
    if (!workspace) {
      return null;
    }
    workspace.reset();
    return { index: workspace.index };
  }

  public toggleFloat() {
    for (const workspace of this.registry.workspaces.values()) {
      const focused = workspace.focused();
      if (!focused || !read(focused.isResizable) || focused.isTransient()) {
        continue;
      }

      focused.state[WINDOW_STATE_MANUAL_FLOAT].set(
        !focused.state[WINDOW_STATE_MANUAL_FLOAT](),
      );
      workspace.layout();
      this.registry.raiseFloats(workspace);
      return;
    }
  }

  public closeFocused() {
    for (const workspace of this.registry.workspaces.values()) {
      const focused = workspace.focused();
      if (focused) {
        focused.close();
        return;
      }
    }
  }

  public closeAll() {
    for (const workspace of this.registry.workspaces.values()) {
      for (const window of workspace.list()) {
        window.close();
      }
    }
  }

  public close(windowId: string): boolean {
    const window = this.registry.find(windowId);
    if (!window) {
      return false;
    }
    window.close();
    return true;
  }

  // Backs shojictl `workspace clear`. scope: "all" closes every window on
  // every workspace (closeAll); otherwise closes just the resolved
  // (monitor, workspaceId) workspace, defaulting to the current one.
  public clear(monitor?: string, workspaceId?: number, scope?: "all"): void {
    if (scope === "all") {
      this.closeAll();
      return;
    }
    this.registry.ensureAll();
    const targetMonitor = monitor || this.registry.currentMonitor;
    const targetIndex = workspaceId ?? this.registry.shownIndex(targetMonitor);
    const workspace = this.registry.workspaces.get(
      wsKey(targetMonitor, targetIndex),
    );
    for (const window of workspace?.list() ?? []) {
      window.close();
    }
  }
}
