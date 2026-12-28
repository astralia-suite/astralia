import { COMPOSITOR, type OutputInfo } from "shoji_wm";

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
