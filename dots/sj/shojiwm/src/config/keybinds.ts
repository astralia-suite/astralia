import { COMPOSITOR } from "shoji_wm";
import { WINDOW_MANAGER } from "../session/wm";
import { queueBroadcast } from "../ipc/server";
import { toggleAnimations } from "../lib/animation";
import { codeOpaque } from "./theme";
import { notify } from "../lib/utils";

// Ported from Hyprland's utils/keybinds.lua. Shell calls go through `astralia
// <cmd>`, apps through `astralia-open <kind>`.
const ASTRALIA_ROOT = `${process.env.HOME}/astralia-suite/astralia`;

function bindShell(id: string, shortcut: string, command: string) {
  COMPOSITOR.key.bind(id, shortcut, () => {
    COMPOSITOR.process.spawn({ command: `astralia ${command}` });
  });
}

function bindOpen(id: string, shortcut: string, command: string) {
  COMPOSITOR.key.bind(id, shortcut, () => {
    COMPOSITOR.process.spawn({ command: `astralia-open ${command}` });
  });
}

// Shell
COMPOSITOR.key.bind("animations-toggle", "Super+A", () => {
  toggleAnimations();
});
bindShell("shell-settings", "Super+I", "settings");
bindShell("shell-lock", "Super+L", "lock");
bindShell("shell-logout", "Super+Q", "logout");
bindShell("shell-overview", "Super+Tab", "overview");
bindShell("shell-launcher", "Shift+Space", "launcher");
bindShell("shell-wallpaper", "Alt+W", "wallpaper");

// Apps
bindOpen("browser", "Super+B", "browser");
bindOpen("editor", "Super+C", "editor");
bindOpen("file-manager", "Super+E", "file-manager");
bindOpen("editor-root", "Super+Shift+K", `editor ${ASTRALIA_ROOT}`);
bindOpen("terminal", "Super+T", "terminal");

COMPOSITOR.key.bind("screenshot-region-freeze", "Super+Shift+S", () => {
  COMPOSITOR.process.spawn({
    command: "screenshot",
  });
});

// Vietnamese typing
COMPOSITOR.key.bind(
  "vtype-toggle",
  "Ctrl+Shift_L",
  () => {
    COMPOSITOR.process.spawn({ command: "vtype toggle" });
  },
  // The client saw the press, so it must see the release too.
  { on: "release", nonConsuming: true },
);

for (const [key, direction] of [
  ["Left", "left"],
  ["Right", "right"],
  ["Up", "up"],
  ["Down", "down"],
] as const) {
  COMPOSITOR.key.bind(
    `window-focus-${direction}`,
    `Super+${key}`,
    () => {
      WINDOW_MANAGER.focusWindow(direction);
      queueBroadcast();
    },
    { repeat: true },
  );
  COMPOSITOR.key.bind(
    `window-move-${direction}`,
    `Super+Shift+${key}`,
    () => {
      WINDOW_MANAGER.moveWindow(direction);
      queueBroadcast();
    },
    { repeat: true },
  );
}

COMPOSITOR.key.bind("window-monocle-toggle", "Super+F", () => {
  WINDOW_MANAGER.toggleMonocle();
});

COMPOSITOR.key.bind("code-opacity-toggle", "Super+O", () => {
  codeOpaque.value = !codeOpaque.peek();
});

COMPOSITOR.key.bind("window-close", "Super+W", () => {
  WINDOW_MANAGER.closeFocused();
}, { repeat: true });

COMPOSITOR.key.bind("window-fullscreen-toggle", "Super+Shift+F", () => {
  WINDOW_MANAGER.toggleFullscreen();
});

COMPOSITOR.key.bind("window-float-toggle", "Super+V", () => {
  WINDOW_MANAGER.toggleFloat();
});

COMPOSITOR.key.bind("tile-columns-increase", "Super+equal", () => {
  const result = WINDOW_MANAGER.bumpColumns(1);
  if (result) {
    notify(`Workspace: ${result.index}\nColumns: ${result.columns}`);
  }
  queueBroadcast();
}, { repeat: true });

COMPOSITOR.key.bind("tile-columns-decrease", "Super+minus", () => {
  const result = WINDOW_MANAGER.bumpColumns(-1);
  if (result) {
    notify(`Workspace: ${result.index}\nColumns: ${result.columns}`);
  }
  queueBroadcast();
}, { repeat: true });

COMPOSITOR.key.bind("tile-columns-strict-toggle", "Super+Shift+equal", () => {
  const result = WINDOW_MANAGER.toggleStrict();
  if (result) {
    notify(
      `Workspace: ${result.index}\nStrict Columns: ${result.strict ? "On" : "Off"}`,
    );
  }
  queueBroadcast();
}, { repeat: true });

COMPOSITOR.key.bind("tile-columns-reset", "Super+Shift+minus", () => {
  const result = WINDOW_MANAGER.resetLayout();
  if (result) {
    notify(`Workspace: ${result.index}\nReset to defaults`);
  }
  queueBroadcast();
}, { repeat: true });

for (const [key, align, label] of [
  ["L", "left", "Left"],
  ["R", "right", "Right"],
  ["E", "center", "Center"],
] as const) {
  COMPOSITOR.key.bind(`tile-align-${align}`, `Super+Shift+${key}`, () => {
    const result = WINDOW_MANAGER.align(align);
    if (result) {
      notify(`Workspace: ${result.index}\nAlign: ${label}`);
    }
    queueBroadcast();
  }, { repeat: true });
}

for (let i = 1; i <= 5; i++) {
  const key = i;
  COMPOSITOR.key.bind(`workspace-activate-${key}`, `Super+${key}`, () => {
    WINDOW_MANAGER.switchTo(
      WINDOW_MANAGER.monitor(),
      i,
    );
    queueBroadcast();
  });
  COMPOSITOR.key.bind(`workspace-swap-${key}`, `Super+Ctrl+${key}`, () => {
    WINDOW_MANAGER.swapWorkspace(
      WINDOW_MANAGER.monitor(),
      i,
    );
    queueBroadcast();
  });
  COMPOSITOR.key.bind(`workspace-move-window-${key}`, `Super+Shift+${key}`, () => {
    WINDOW_MANAGER.sendFocused(
      WINDOW_MANAGER.monitor(),
      i,
    );
    queueBroadcast();
  });
}

// Media
for (const [id, key, command] of [
  ["volume-lower", "XF86AudioLowerVolume", "wpctl set-volume @DEFAULT_AUDIO_SINK@ 1%-"],
  ["volume-raise", "XF86AudioRaiseVolume", "wpctl set-volume -l 1 @DEFAULT_AUDIO_SINK@ 1%+"],
  ["volume-mute", "XF86AudioMute", "wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle"],
  ["mic-mute", "XF86AudioMicMute", "wpctl set-mute @DEFAULT_AUDIO_SOURCE@ toggle"],
  ["brightness-down", "XF86MonBrightnessDown", "brightnessctl -e4 -n2 set 1%-"],
  ["brightness-up", "XF86MonBrightnessUp", "brightnessctl -e4 -n2 set 1%+"],
] as const) {
  COMPOSITOR.key.bind(
    id,
    key,
    () => {
      COMPOSITOR.process.spawn({ command });
    },
    { locked: true, repeat: true },
  );
}
