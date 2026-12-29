import { COMPOSITOR } from "shoji_wm";
import { createIpcServer } from "shoji_wm/ipc";
import { WINDOW_MANAGER } from "../session/wm";

// Full message table: local/shojiwm/config.md.
export const WORKSPACE_IPC = createIpcServer();
let lastWorkspacesJson = "";
let workspaceBroadcastQueued = false;

function broadcast() {
  const view = WINDOW_MANAGER.view();
  const json = JSON.stringify(view);
  if (json === lastWorkspacesJson) {
    return;
  }
  lastWorkspacesJson = json;
  WORKSPACE_IPC.broadcast("workspaces.changed", view);
}

function syncProtocol() {
  COMPOSITOR.workspace.reconfigure();
}

export function queueBroadcast() {
  // Must stage before this response is written, or bar updates lag a tick.
  syncProtocol();
  if (workspaceBroadcastQueued) {
    return;
  }
  workspaceBroadcastQueued = true;
  void Promise.resolve().then(() => {
    workspaceBroadcastQueued = false;
    broadcast();
  });
}

COMPOSITOR.workspace.configure(() => {
  const view = WINDOW_MANAGER.view();
  return {
    groups: view.monitors.map((monitor) => ({
      id: monitor.name,
      outputs: [monitor.name],
      workspaces: monitor.workspaces.map((workspace) => ({
        id: `${monitor.name}:${workspace.index}`,
        name: String(workspace.index),
        coordinates: [Math.max(0, workspace.index - 1)],
        active: workspace.active,
        hidden: !workspace.active && workspace.windowCount === 0,
      })),
    })),
  };
});

COMPOSITOR.workspace.event.onActivate((event) => {
  const [monitor, rawIndex] = event.workspaceId.split(":");
  const index = Number(rawIndex);
  if (!monitor || !Number.isInteger(index) || index < 1) {
    return;
  }
  WINDOW_MANAGER.switchTo(monitor, index);
  queueBroadcast();
});

// Bar renders the rounded snap-preview overlay from this broadcast.
let lastSnapJson = "";
WINDOW_MANAGER.onSnapPreview((preview) => {
  const json = JSON.stringify(preview);
  if (json === lastSnapJson) {
    return;
  }
  lastSnapJson = json;
  WORKSPACE_IPC.broadcast("snap.preview", preview);
});

WINDOW_MANAGER.onWorkspaceChange(() => {
  queueBroadcast();
});

COMPOSITOR.onDisable(() => {
  WORKSPACE_IPC.close();
});
