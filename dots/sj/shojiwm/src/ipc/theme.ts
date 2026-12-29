import { borderColors } from "../config/theme";
import { WORKSPACE_IPC } from "./server";

// Shell pushes wallpaper-palette border colors, as #RRGGBB or #RRGGBBAA.
const BORDER_COLOR = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
WORKSPACE_IPC.handle("theme.borders", (params) => {
  const request = params as { active?: string; inactive?: string } | undefined;
  if (
    typeof request?.active === "string" &&
    typeof request?.inactive === "string" &&
    BORDER_COLOR.test(request.active) &&
    BORDER_COLOR.test(request.inactive)
  ) {
    borderColors.value = { active: request.active, inactive: request.inactive };
  }
});
