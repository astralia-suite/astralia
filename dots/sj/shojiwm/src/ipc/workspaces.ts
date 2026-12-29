import { WINDOW_MANAGER } from "../session/wm";
import { WORKSPACE_IPC, queueBroadcast } from "./server";

WORKSPACE_IPC.handle("workspaces.get", () =>
  WINDOW_MANAGER.view(),
);
WORKSPACE_IPC.handle("workspaces.switch", (params) => {
  const direction = (params as { direction?: number } | undefined)?.direction;
  WINDOW_MANAGER.switchBy(direction === -1 ? -1 : 1);
  queueBroadcast();
});
WORKSPACE_IPC.handle("workspaces.activate", (params) => {
  const request = params as { monitor?: string; index?: number } | undefined;
  if (request?.monitor && typeof request.index === "number") {
    WINDOW_MANAGER.switchTo(request.monitor, request.index);
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("workspaces.moveWindow", (params) => {
  const request = params as
    | { monitor?: string; index?: number; follow?: boolean }
    | undefined;
  if (request?.monitor && typeof request.index === "number") {
    WINDOW_MANAGER.sendFocused(
      request.monitor,
      request.index,
      { follow: request.follow },
    );
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("workspaces.swap", (params) => {
  const request = params as { monitor?: string; index?: number } | undefined;
  if (request?.monitor && typeof request.index === "number") {
    WINDOW_MANAGER.swapWorkspace(request.monitor, request.index);
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("workspaces.moveInto", (params) => {
  const request = params as { monitor?: string; index?: number } | undefined;
  if (request?.monitor && typeof request.index === "number") {
    WINDOW_MANAGER.mergeInto(request.monitor, request.index);
    queueBroadcast();
  }
});
WORKSPACE_IPC.handle("workspaces.clear", (params) => {
  const request = params as
    | { monitor?: string; index?: number; scope?: string }
    | undefined;
  WINDOW_MANAGER.clear(
    request?.monitor,
    request?.index,
    request?.scope === "all" ? "all" : undefined,
  );
  queueBroadcast();
});
