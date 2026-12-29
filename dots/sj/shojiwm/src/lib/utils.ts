import {
  COMPOSITOR,
  type DisplayConfigDraft,
  type InputConfigDraft,
  type OutputConfigureContext,
  type OutputInfo,
} from "shoji_wm";

// What every device/<hostname>.ts must default-export.
export interface Device {
  columns: Record<string, number>;   // Tile columns per monitor, by port name or EDID model.
  excluded: string[];   // Monitors the move keybinds skip.
  outputs(display: DisplayConfigDraft, context: OutputConfigureContext): void;
  input(draft: InputConfigDraft): void;
}

// Show a short desktop notification.
export function notify(text: string) {
  COMPOSITOR.process.spawn({ command: ["notify-send", "-t", "1500", text] });
}

// Run each command once per session.
export function autoStart(commands: string[]) {
  for (const command of commands) {
    COMPOSITOR.process.once(command, {
      command,
      runPolicy: "once-per-session",
    });
  }
}

// Find a connected monitor by port name or EDID model.
export function findMonitor(
  outputs: readonly OutputInfo[],
  monitor: string,
): OutputInfo | undefined {
  return outputs.find(
    (output) => output.name === monitor || output.model === monitor,
  );
}
