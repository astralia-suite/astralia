import type { ManagedWindowRect } from "shoji_wm/types";
import type { SnapZone } from "../lib/geometry";

export interface SavedWorkspace {
  monitor: string;
  index: number;
  selectedId: string | null;
  scrollOffset: number;
  windows: SavedWindow[];
}

export interface SavedWindow {
  id: string;
  floatingRect?: ManagedWindowRect | null;
  restoreRect?: ManagedWindowRect | null;
  snapZone?: SnapZone | null;
  snapMonitor?: string | null;
  minimized: boolean;
}
