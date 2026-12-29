import { COMPOSITOR, read } from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import {
  TILE_GAP,
  WORKSPACES_PER_MONITOR,
  WINDOW_RADIUS,
} from "../config/constants";
import {
  WINDOW_STATE_RECT,
  WINDOW_STATE_MONOCLE,
  WINDOW_STATE_URGENT,
} from "../lib/window-state";
import { outputRect, usableRect } from "./rects";
import type { Registry } from "./registry";

export interface WorkspacesViewWindow {
  id: string;
  appId?: string;
  title: string;
  active: boolean;
  urgent: boolean;
  monocle: boolean;
  lastFocusedAt: number;
  position: { x: number; y: number };
  size: { width: number; height: number };
}

export interface WorkspacesViewWorkspace {
  index: number;
  windowCount: number;
  active: boolean;
  windows: WorkspacesViewWindow[];
}

export interface WorkspacesViewMonitor {
  name: string;
  active: number;
  workspaces: WorkspacesViewWorkspace[];
  rect: ManagedWindowRect | null;
  // Area left after layer-shell exclusive zones (bar, dock); `rect` minus it
  // is what the shell treats as reserved space.
  usable: ManagedWindowRect;
}

export interface WorkspacesView {
  currentMonitor: string;
  monitors: WorkspacesViewMonitor[];
  gapsOut: number;
  rounding: number;
  workspacesPerMonitor: number;
}

// What the shell sees over IPC.
export function buildView(
  registry: Registry,
  lastFocusedAt: ReadonlyMap<string, number>,
): WorkspacesView {
  registry.ensureAll();

  const byMonitor = new Map<string, WorkspacesViewWorkspace[]>();
  for (const workspace of registry.workspaces.values()) {
    const active =
      registry.activeWorkspaceByMonitor.get(workspace.monitor) ===
      workspace.index;
    const list = byMonitor.get(workspace.monitor) ?? [];
    const windows: WorkspacesViewWindow[] = workspace.list().map((window) => {
      const rect = window.state[WINDOW_STATE_RECT]();
      return {
        id: window.id,
        appId: window.appId(),
        title: window.title(),
        active: window.isFocused(),
        urgent: window.state[WINDOW_STATE_URGENT](),
        monocle: window.state[WINDOW_STATE_MONOCLE](),
        lastFocusedAt: lastFocusedAt.get(window.id) ?? 0,
        position: { x: read(rect.x), y: read(rect.y) },
        size: { width: read(rect.width), height: read(rect.height) },
      };
    });
    list.push({
      index: workspace.index,
      windowCount: workspace.count(),
      active,
      windows,
    });
    byMonitor.set(workspace.monitor, list);
  }

  const monitors: WorkspacesViewMonitor[] = COMPOSITOR.output.list.map(
    (name) => {
      const active = registry.activeWorkspaceByMonitor.get(name) ?? 1;
      // Ten persistent workspaces
      const workspaces = (byMonitor.get(name) ?? []).slice();
      workspaces.sort((a, b) => a.index - b.index);
      return {
        name,
        active,
        workspaces,
        rect: outputRect(name),
        usable: usableRect(name),
      };
    },
  );

  return {
    currentMonitor: registry.currentMonitor,
    monitors,
    gapsOut: TILE_GAP,
    rounding: WINDOW_RADIUS,
    workspacesPerMonitor: WORKSPACES_PER_MONITOR,
  };
}
