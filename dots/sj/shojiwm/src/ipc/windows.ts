import { WINDOW_MANAGER } from "../session/wm";
import { WORKSPACE_IPC, queueBroadcast } from "./server";

WORKSPACE_IPC.handle("windows.closeCurrent", () => {
  WINDOW_MANAGER.clear();
});
WORKSPACE_IPC.handle("windows.closeAll", () => {
  WINDOW_MANAGER.closeAll();
});
WORKSPACE_IPC.handle("windows.close", (params) => {
  const windowId = (params as { windowId?: string } | undefined)?.windowId;
  if (typeof windowId === "string") {
    WINDOW_MANAGER.close(windowId);
  } else {
    WINDOW_MANAGER.closeFocused();
  }
  queueBroadcast();
});
WORKSPACE_IPC.handle("windows.focusDirection", (params) => {
  const direction = (params as { direction?: string } | undefined)?.direction;
  if (
    direction === "up" ||
    direction === "down" ||
    direction === "left" ||
    direction === "right"
  ) {
    WINDOW_MANAGER.focusMonitor(direction);
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("windows.moveDirection", (params) => {
  const request = params as
    | { windowId?: string; direction?: string }
    | undefined;
  if (
    request?.direction === "up" ||
    request?.direction === "down" ||
    request?.direction === "left" ||
    request?.direction === "right"
  ) {
    WINDOW_MANAGER.moveWindow(request.direction, request.windowId);
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("windows.activate", (params) => {
  const windowId = (params as { windowId?: string } | undefined)?.windowId;
  if (typeof windowId === "string") {
    WINDOW_MANAGER.goTo(windowId);
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("windows.moveTo", (params) => {
  const request = params as
    | { windowId?: string; monitor?: string; index?: number; follow?: boolean }
    | undefined;
  if (
    typeof request?.windowId === "string" &&
    request.monitor &&
    typeof request.index === "number"
  ) {
    WINDOW_MANAGER.send(
      request.windowId,
      request.monitor,
      request.index,
      { follow: request.follow },
    );
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("windows.moveManyTo", (params) => {
  const request = params as
    | { windowIds?: string[]; monitor?: string; index?: number }
    | undefined;
  if (
    Array.isArray(request?.windowIds) &&
    request.monitor &&
    typeof request.index === "number"
  ) {
    WINDOW_MANAGER.sendMany(
      request.windowIds,
      request.monitor,
      request.index,
    );
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("windows.swap", (params) => {
  const request = params as
    | { windowIdA?: string; windowIdB?: string }
    | undefined;
  if (
    typeof request?.windowIdA === "string" &&
    typeof request?.windowIdB === "string"
  ) {
    WINDOW_MANAGER.swapWindows(
      request.windowIdA,
      request.windowIdB,
    );
    queueBroadcast();
  }
});
