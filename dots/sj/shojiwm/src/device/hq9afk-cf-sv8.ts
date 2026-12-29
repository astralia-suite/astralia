import {
  COMPOSITOR,
  type DisplayConfigDraft,
  type InputConfigDraft,
  type OutputConfigureContext,
} from "shoji_wm";
import { autoStart, findMonitor, notify, type Device } from "../lib/utils";

const columns: Record<string, number> = { "eDP-1": 2 };

const excluded: string[] = [];

let mirrored = true;

function outputs(
  display: DisplayConfigDraft,
  context: OutputConfigureContext,
) {
  display["eDP-1"] = {
    resolution: "best",
    position: { x: 0, y: 0 },
    scale: 1,
  };

  const external = findMonitor(context.connected, "DP-2");
  if (!external) {
    return;
  }
  if (mirrored) {
    display["DP-2"] = { mode: "mirror", source: "eDP-1" };
    return;
  }
  // Centered above the laptop panel.
  const panel = findMonitor(context.connected, "eDP-1")?.resolution;
  const size = external.resolution;
  display["DP-2"] = {
    resolution: "best",
    position:
      panel && size
        ? { x: Math.round((panel.width - size.width) / 2), y: -size.height }
        : "auto",
    scale: 1,
  };
}

function input(draft: InputConfigDraft) {
  draft.global = {
    ...draft.global,
    touchpad: { ...draft.global?.touchpad, scrollMethod: "none" },
  };
}

// Switch the external display between mirrored and extended.
COMPOSITOR.key.bind("display-mode-toggle", "Super+P", () => {
  mirrored = !mirrored;
  COMPOSITOR.output.reconfigure();
  notify(`Display: ${mirrored ? "Mirrored" : "Extended"}`);
});

autoStart(["astralia", "fcitx5", "mate"]);

export default { columns, excluded, outputs, input } satisfies Device;
