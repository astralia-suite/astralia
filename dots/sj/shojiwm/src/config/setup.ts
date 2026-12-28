import { COMPOSITOR, type DisplayConfigDraft } from "shoji_wm";
import * as device from "./device";

COMPOSITOR.env.apply({
  QT_QPA_PLATFORM: "wayland;xcb",
  QT_QPA_PLATFORMTHEME: "qt6ct",
  GTK_IM_MODULE: "",
  QT_IM_MODULE: "fcitx",
  XMODIFIERS: "@im=fcitx",
  SDL_IM_MODULE: "fcitx",
  GLFW_IM_MODULE: "fcitx",
  ELECTRON_OZONE_PLATFORM_HINT: "wayland",
});
COMPOSITOR.env.publish();

COMPOSITOR.cursor.configure({
  theme: "Keqing",
  size: 24,
});

COMPOSITOR.window.decoration.configure((window, context) => {
  const appId = (window.appId() ?? "").toLowerCase();
  const isFirefox =
    appId === "firefox" ||
    appId.endsWith(".firefox") ||
    appId.includes("firefoxdeveloperedition");

  // Early SSD before appId is known permanently breaks some browsers' chrome.
  if (appId.length === 0) {
    return { mode: context.clientPreference ?? "client" };
  }

  // Firefox renegotiates repeatedly if CSD is rejected — always keep CSD.
  if (isFirefox) {
    return { mode: "client" };
  }

  return { mode: "server" };
});

COMPOSITOR.process.service("cliphist-text", {
  command: ["wl-paste", "--type", "text", "--watch", "cliphist", "store"],
  restart: "on-exit",
});

COMPOSITOR.process.service("cliphist-image", {
  command: ["wl-paste", "--type", "image", "--watch", "cliphist", "store"],
  restart: "on-exit",
});

COMPOSITOR.output.configure((context) => {
  const display: DisplayConfigDraft = {};

  for (const output of context.connected) {
    display[output.name] = {
      mode: "extend",
      resolution: "best",
      position: "auto",
      scale: 1,
    };
  }

  device.outputs(display, context);
  return display;
});

COMPOSITOR.input.configure((input, _context) => {
  input.global = {
    touchpad: {
      tapToClick: true,
      naturalScroll: true,
      scrollMethod: "twoFinger",
      disableWhileTyping: true,
      scrollFactor: 0.3,
    },
    pointer: {
      pointerAccel: 0.0,
      accelProfile: "flat",
    },
    keyboard: {
      layout: "us",
      options: "caps:ctrl_modifier",
      repeatRate: 60,
      repeatDelay: 250,
    },
  };

  device.input(input);
});
