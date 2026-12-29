import { COMPOSITOR } from "shoji_wm";
import type { Workspace } from "../workspace/workspace";
import { slideDistance } from "./rects";
import type { Registry } from "./registry";

export type WorkspaceChangeBroadcaster = () => void;

// Switches the shown workspace and moves focus between monitors.
export class Navigation {
  private readonly registry: Registry;
  private readonly cancelGesture: () => void;
  private workspaceChangeBroadcaster: WorkspaceChangeBroadcaster | null = null;

  public constructor(registry: Registry, cancelGesture: () => void) {
    this.registry = registry;
    this.cancelGesture = cancelGesture;
  }

  public switchBy(direction: -1 | 1) {
    const monitor =
      this.registry.currentMonitor || COMPOSITOR.output.list.at(0);
    if (!monitor) {
      return;
    }
    const currentIndex =
      this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
    this.switchTo(monitor, Math.max(1, currentIndex + direction));
  }

  // Direction inferred from current index so the usual slide/fade plays.
  public switchTo(
    monitor: string,
    targetIndex: number,
    options: { focusActiveAfter?: boolean } = {},
  ) {
    this.cancelGesture();
    this.registry.ensureAll();
    if (!monitor || targetIndex < 1) {
      return;
    }

    const currentIndex =
      this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
    if (targetIndex === currentIndex) {
      return;
    }
    const direction: -1 | 1 = targetIndex > currentIndex ? 1 : -1;

    const fromWorkspace = this.registry.workspace(monitor, currentIndex);
    const toWorkspace = this.registry.workspace(monitor, targetIndex);
    const distance = slideDistance(monitor);

    this.registry.activeWorkspaceByMonitor.set(monitor, targetIndex);
    this.registry.currentMonitor = monitor;

    for (const workspace of this.registry.workspaces.values()) {
      if (workspace === fromWorkspace || workspace === toWorkspace) {
        continue;
      }
      workspace.setShown(workspace.isShown());
    }

    fromWorkspace.slide({
      fromOffsetY: 0,
      toOffsetY: -direction * distance,
      fromOpacity: 1,
      toOpacity: 0,
      visibleAfter: false,
    });
    toWorkspace.pose(direction * distance, 0);
    toWorkspace.layout();
    toWorkspace.slide({
      fromOffsetY: direction * distance,
      toOffsetY: 0,
      fromOpacity: 0,
      toOpacity: 1,
      visibleAfter: true,
    });
    // Lets dock activation focus its own target without stomping the pan.
    if (options.focusActiveAfter !== false) {
      this.focusAfterSwitch(fromWorkspace, toWorkspace);
    }
    this.registry.raiseFloats(fromWorkspace);
    this.registry.raiseFloats(toWorkspace);
    this.workspaceChangeBroadcaster?.();
  }

  // The keyboard follows a switch: the target's selected window takes it, or,
  // on an empty workspace, the window left behind gives it up, as on Hyprland.
  // A hidden window keeping it would also keep its pointer lock (Moonlight).
  public focusAfterSwitch(from: Workspace, to: Workspace) {
    if (to.focusSelected()) {
      return;
    }
    from.focused()?.unfocus();
  }

  public monitorToward(
    monitor: string,
    direction: "up" | "down" | "left" | "right",
    skip: readonly string[] = [],
  ): string | null {
    const from = COMPOSITOR.output.get(monitor);
    if (!from?.resolution) {
      return null;
    }
    const fromCx = from.position.x + from.resolution.width / 2;
    const fromCy = from.position.y + from.resolution.height / 2;

    let best: string | null = null;
    let bestDist = Infinity;
    for (const name of COMPOSITOR.output.list) {
      if (name === monitor) {
        continue;
      }
      const info = COMPOSITOR.output.get(name);
      if (
        !info?.resolution ||
        skip.includes(name) ||
        skip.includes(info.model ?? "")
      ) {
        continue;
      }
      const cx = info.position.x + info.resolution.width / 2;
      const cy = info.position.y + info.resolution.height / 2;
      const dx = cx - fromCx;
      const dy = cy - fromCy;
      const axis = direction === "up" || direction === "down" ? dy : dx;
      const wantsPositive = direction === "down" || direction === "right";
      if (wantsPositive ? axis <= 0 : axis >= 0) {
        continue;
      }
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        best = name;
        bestDist = dist;
      }
    }
    return best;
  }

  // Shifts focus to the nearest monitor in a direction, without moving any window.
  public focusMonitor(direction: "up" | "down" | "left" | "right"): boolean {
    this.registry.ensureAll();
    const targetMonitor = this.monitorToward(
      this.registry.currentMonitor,
      direction,
    );
    if (!targetMonitor) {
      return false;
    }
    // Not switchTo: it ignores a workspace that is already shown.
    const from = this.registry.shownOn(this.registry.currentMonitor);
    const to = this.registry.shownOn(targetMonitor);
    this.registry.currentMonitor = targetMonitor;
    if (from && to) {
      this.focusAfterSwitch(from, to);
      this.registry.raiseFloats(to);
    }
    return true;
  }

  public onWorkspaceChange(broadcaster: WorkspaceChangeBroadcaster | null) {
    this.workspaceChangeBroadcaster = broadcaster;
  }
}
