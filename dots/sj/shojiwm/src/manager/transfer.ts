import type { WaylandWindow } from "shoji_wm";
import { withoutSSD } from "../lib/window-state";
import type { Workspace } from "../workspace/workspace";
import type { Navigation } from "./navigation";
import type { Registry } from "./registry";

// Moves windows between workspaces and monitors.
export class Transfer {
  private readonly registry: Registry;
  private readonly navigation: Navigation;
  // Monitors (port name or EDID model) that moveWindow skips.
  private readonly excludedMonitors: readonly string[];

  public constructor(
    registry: Registry,
    navigation: Navigation,
    excludedMonitors: readonly string[],
  ) {
    this.registry = registry;
    this.navigation = navigation;
    this.excludedMonitors = excludedMonitors;
  }

  public sendFocused(
    monitor: string,
    targetIndex: number,
    options?: { follow?: boolean },
  ) {
    const follow = options?.follow ?? true;
    withoutSSD(() => {
      this.registry.ensureAll();
      const currentIndex =
        this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
      const fromWorkspace = this.registry.workspace(monitor, currentIndex);
      this.sendFocusedFrom(fromWorkspace, targetIndex, follow);
    });
  }

  private sendFocusedFrom(
    fromWorkspace: Workspace,
    targetIndex: number,
    follow: boolean,
  ) {
    if (targetIndex === fromWorkspace.index) {
      return;
    }

    const window = fromWorkspace.focused();
    if (!window) {
      return;
    }

    const targetWorkspace = this.registry.workspace(
      fromWorkspace.monitor,
      targetIndex,
    );
    const moved = fromWorkspace.take(window);
    if (!moved) {
      return;
    }

    targetWorkspace.receive(window, moved.snapshot);
    fromWorkspace.layout();
    targetWorkspace.layout();
    if (follow) {
      this.navigation.switchTo(fromWorkspace.monitor, targetIndex, {
        focusActiveAfter: false,
      });
    }
    targetWorkspace.panTo(window);
    if (follow) {
      window.focus();
    }
    this.registry.raiseFloats(fromWorkspace);
    this.registry.raiseFloats(targetWorkspace);
    this.registry.syncShown();
  }

  // Mirrors Hyprland's adaptive_move (.config/hypr/utils/tiling.lua): try
  // reordering the window within its workspace's tile order first, only
  // fall back to a cross-monitor move if it was already at that edge (or
  // the direction has no in-workspace meaning, up/down — shoji's tile order
  // is a single axis). Without a window id it moves the focused window.
  public moveWindow(
    direction: "up" | "down" | "left" | "right",
    windowId?: string,
  ): boolean {
    return withoutSSD(() => {
      this.registry.ensureAll();

      let window: WaylandWindow | undefined;
      let fromWorkspace: Workspace | undefined;
      if (windowId !== undefined) {
        window = this.registry.find(windowId);
        fromWorkspace = window ? this.registry.owner(window) : undefined;
      } else {
        const focused = Array.from(this.registry.workspaces.values())
          .map((workspace) => ({
            workspace,
            window: workspace.focused(),
          }))
          .find(({ window }) => window !== undefined);
        window = focused?.window;
        fromWorkspace = focused?.workspace;
      }
      if (!window || !fromWorkspace) {
        return false;
      }

      if (direction === "left" || direction === "right") {
        if (fromWorkspace.shift(window, direction === "left" ? -1 : 1)) {
          return true;
        }
      }

      const targetMonitor = this.navigation.monitorToward(
        fromWorkspace.monitor,
        direction,
        this.excludedMonitors,
      );
      if (!targetMonitor) {
        return false;
      }

      const targetIndex = this.registry.shownIndex(targetMonitor);
      const targetWorkspace = this.registry.workspace(
        targetMonitor,
        targetIndex,
      );

      const moved = fromWorkspace.take(window);
      if (!moved) {
        return false;
      }

      targetWorkspace.receive(window, moved.snapshot);
      fromWorkspace.layout();
      targetWorkspace.layout();
      this.registry.currentMonitor = targetMonitor;
      this.navigation.switchTo(targetMonitor, targetIndex, {
        focusActiveAfter: false,
      });
      targetWorkspace.panTo(window);
      window.focus();
      this.registry.raiseFloats(fromWorkspace);
      this.registry.raiseFloats(targetWorkspace);
      this.registry.syncShown();
      return true;
    });
  }

  public send(
    windowId: string,
    monitor: string,
    targetIndex: number,
    options?: { follow?: boolean },
  ): boolean {
    const follow = options?.follow ?? true;
    return withoutSSD(() => {
      this.registry.ensureAll();

      const window = this.registry.find(windowId);
      if (!window) {
        return false;
      }
      const fromWorkspace = this.registry.owner(window);
      if (!fromWorkspace) {
        return false;
      }
      if (
        fromWorkspace.monitor === monitor &&
        fromWorkspace.index === targetIndex
      ) {
        return false;
      }

      const targetWorkspace = this.registry.workspace(monitor, targetIndex);
      const moved = fromWorkspace.take(window);
      if (!moved) {
        return false;
      }

      targetWorkspace.receive(window, moved.snapshot);
      fromWorkspace.layout();
      targetWorkspace.layout();
      if (follow) {
        this.navigation.switchTo(monitor, targetIndex, {
          focusActiveAfter: false,
        });
      }
      targetWorkspace.panTo(window);
      if (follow) {
        window.focus();
      }
      this.registry.raiseFloats(fromWorkspace);
      this.registry.raiseFloats(targetWorkspace);
      this.registry.syncShown();
      return true;
    });
  }

  public sendMany(
    windowIds: string[],
    monitor: string,
    targetIndex: number,
  ): { moved: string[]; missing: string[] } {
    return withoutSSD(() => {
      this.registry.ensureAll();

      const moved: string[] = [];
      const missing: string[] = [];
      const targetWorkspace = this.registry.workspace(monitor, targetIndex);
      const touchedSourceWorkspaces = new Set<Workspace>();

      for (const windowId of new Set(windowIds)) {
        const window = this.registry.find(windowId);
        const fromWorkspace = window ? this.registry.owner(window) : undefined;
        if (!window || !fromWorkspace || fromWorkspace === targetWorkspace) {
          missing.push(windowId);
          continue;
        }

        const taken = fromWorkspace.take(window);
        if (!taken) {
          missing.push(windowId);
          continue;
        }
        targetWorkspace.receive(window, taken.snapshot);
        touchedSourceWorkspaces.add(fromWorkspace);
        moved.push(windowId);
      }

      for (const workspace of touchedSourceWorkspaces) {
        workspace.layout();
        this.registry.raiseFloats(workspace);
      }
      if (moved.length > 0) {
        targetWorkspace.layout();
        this.registry.raiseFloats(targetWorkspace);
      }
      this.registry.syncShown();
      return { moved, missing };
    });
  }

  public swapWindows(idA: string, idB: string): boolean {
    if (idA === idB) {
      return false;
    }
    return withoutSSD(() => {
      this.registry.ensureAll();

      const windowA = this.registry.find(idA);
      const windowB = this.registry.find(idB);
      if (!windowA || !windowB) {
        return false;
      }
      const workspaceA = this.registry.owner(windowA);
      const workspaceB = this.registry.owner(windowB);
      if (!workspaceA || !workspaceB) {
        return false;
      }

      const takenA = workspaceA.take(windowA);
      const takenB = workspaceB.take(windowB);
      if (!takenA || !takenB) {
        return false;
      }

      workspaceB.receive(windowA, takenA.snapshot);
      workspaceA.receive(windowB, takenB.snapshot);

      workspaceA.layout();
      this.registry.raiseFloats(workspaceA);
      if (workspaceB !== workspaceA) {
        workspaceB.layout();
        this.registry.raiseFloats(workspaceB);
      }
      this.registry.syncShown();
      return true;
    });
  }

  public swapWorkspace(monitor: string, targetIndex: number) {
    withoutSSD(() => {
      this.registry.ensureAll();
      const currentIndex =
        this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
      if (currentIndex === targetIndex) {
        return;
      }

      const fromWorkspace = this.registry.workspace(monitor, currentIndex);
      const toWorkspace = this.registry.workspace(monitor, targetIndex);

      const fromWindows = fromWorkspace.all().map((window) => ({
        window,
        taken: fromWorkspace.take(window)!,
      }));
      const toWindows = toWorkspace.all().map((window) => ({
        window,
        taken: toWorkspace.take(window)!,
      }));

      for (const { window, taken } of fromWindows) {
        toWorkspace.receive(window, taken.snapshot);
      }
      for (const { window, taken } of toWindows) {
        fromWorkspace.receive(window, taken.snapshot);
      }

      fromWorkspace.layout();
      toWorkspace.layout();
      this.navigation.switchTo(monitor, targetIndex);
      this.registry.raiseFloats(fromWorkspace);
      this.registry.raiseFloats(toWorkspace);
      this.registry.syncShown();
    });
  }

  public mergeInto(monitor: string, targetIndex: number) {
    withoutSSD(() => {
      this.registry.ensureAll();
      const currentIndex =
        this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
      if (currentIndex === targetIndex) {
        return;
      }

      const fromWorkspace = this.registry.workspace(monitor, currentIndex);
      const toWorkspace = this.registry.workspace(monitor, targetIndex);

      const moved = fromWorkspace.all().map((window) => ({
        window,
        taken: fromWorkspace.take(window)!,
      }));
      for (const { window, taken } of moved) {
        toWorkspace.receive(window, taken.snapshot);
      }

      fromWorkspace.layout();
      toWorkspace.layout();
      this.navigation.switchTo(monitor, targetIndex);
      this.registry.raiseFloats(fromWorkspace);
      this.registry.raiseFloats(toWorkspace);
      this.registry.syncShown();
    });
  }
}
