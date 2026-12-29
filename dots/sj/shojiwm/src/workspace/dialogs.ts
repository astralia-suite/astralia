import type { WaylandWindow } from "shoji_wm";
import { isFloating } from "./floating";

// Whether one window is a dialog of the other, or both belong to one app.
export function areRelated(a: WaylandWindow, b: WaylandWindow): boolean {
  return isDialogOf(a, b) || isDialogOf(b, a) || sameAppDialog(a, b);
}

function isDialogOf(child: WaylandWindow, parent: WaylandWindow): boolean {
  return child.isTransient() && child.parentId() === parent.id;
}

function sameAppDialog(a: WaylandWindow, b: WaylandWindow): boolean {
  const transient = isFloating(a) && a.isTransient() ? a : null;
  const other =
    transient === a ? b : isFloating(b) && b.isTransient() ? b : null;
  if (!transient || !other || transient.parentId()) {
    return false;
  }

  const transientAppId = transient.appId();
  return transientAppId !== undefined && transientAppId === other.appId();
}
