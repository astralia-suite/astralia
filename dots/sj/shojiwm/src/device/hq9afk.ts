import {
  COMPOSITOR,
  type DisplayConfigDraft,
  type InputConfigDraft,
  type OutputConfigureContext,
} from "shoji_wm";
import type { OutputExtendConfigEntry } from "shoji_wm/types";
import { autoStart, findMonitor, notify, type Device } from "../lib/utils";

// Monitors matched by EDID model, so each keeps its setup on any port.
const MONITORS: Record<string, OutputExtendConfigEntry> = {
  EPM16F60P: {
    resolution: { width: 1920, height: 1080, refreshRate: 60 },
    position: { x: 0, y: 0 },
  },
  "Odyssey G91F": {
    resolution: { width: 5120, height: 1440, refreshRate: 120 },
    position: { x: -1600, y: -1440 },
  },
  LC34G55T: {
    resolution: { width: 3440, height: 1440, refreshRate: 100 },
    position: { x: -760, y: -2880 },
  },
  "HYTE Y70ti": {
    resolution: { width: 2560, height: 682, refreshRate: 60 },
    position: { x: 1920, y: 0 },
    transform: "rotate-270",
  },
};

const columns: Record<string, number> = {
  "Odyssey G91F": 4,
  LC34G55T: 3,
  EPM16F60P: 2,
};

const excluded: string[] = ["HYTE Y70ti"];

function outputs(
  display: DisplayConfigDraft,
  context: OutputConfigureContext,
) {
  for (const [model, entry] of Object.entries(MONITORS)) {
    const output = findMonitor(context.connected, model);
    if (output) {
      display[output.name] = { scale: 1, ...entry };
    }
  }
}

let leftHanded = false;

function input(draft: InputConfigDraft) {
  draft.global = {
    ...draft.global,
    pointer: { ...draft.global?.pointer, leftHanded },
  };
}

// Flip mouse buttons between right- and left-handed.
COMPOSITOR.key.bind("mouse-hand-toggle", "Super+M", () => {
  leftHanded = !leftHanded;
  COMPOSITOR.input.reconfigure();
  notify(`Mouse: ${leftHanded ? "Left" : "Right"}-handed`);
});

autoStart(["astralia", "mate", "sunshine"]);

export default { columns, excluded, outputs, input } satisfies Device;
