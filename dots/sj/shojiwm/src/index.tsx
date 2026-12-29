import { COMPOSITOR } from "shoji_wm";
import "./config/setup";
import { WINDOW_MANAGER } from "./session/wm";
import "./composition/window";
import "./ipc/server";
import "./ipc/workspaces";
import "./ipc/windows";
import "./ipc/theme";
import "./config/keybinds";
import "./session/events";

const SAVE_KEY = "wm";

COMPOSITOR.onDisable((event) => {
  if (event.isReloading) {
    const snapshot = WINDOW_MANAGER.save();
    event.persist(SAVE_KEY, snapshot);
  }
});

COMPOSITOR.onEnable((event) => {
  if (event.isReloading) {
    const snapshot = event.restore<
      ReturnType<typeof WINDOW_MANAGER.save>
    >(SAVE_KEY);
    if (snapshot) {
      WINDOW_MANAGER.load(snapshot);
    }
  }
});

export default COMPOSITOR;
