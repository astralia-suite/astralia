import { COMPOSITOR, read, type WaylandWindow } from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import {
  TILE_GAP,
  TILE_COLUMNS_MIN,
  TILE_COLUMNS_MAX,
  TILE_MIN_WIDTH,
  type ColumnAlign,
} from "../config/constants";
import { clamp, inset } from "../lib/geometry";
import { WINDOW_STATE_RECT, WINDOW_STATE_MONOCLE } from "../lib/window-state";

// Column maths for one workspace: how many columns, how wide, and where.
export class Tiling {
  private readonly monitor: string;
  private readonly naturalRootRect: (
    window: WaylandWindow,
  ) => ManagedWindowRect;
  private readonly monocleRootRect: (
    window: WaylandWindow,
  ) => ManagedWindowRect;
  private readonly defaultMaxColumns: (monitor: string) => number;
  private columnOverride: number | null = null;
  private strictColumns = false;
  private columnAlign: ColumnAlign = "center";

  public constructor(
    monitor: string,
    naturalRootRect: (window: WaylandWindow) => ManagedWindowRect,
    monocleRootRect: (window: WaylandWindow) => ManagedWindowRect,
    defaultMaxColumns: (monitor: string) => number,
  ) {
    this.monitor = monitor;
    this.naturalRootRect = naturalRootRect;
    this.monocleRootRect = monocleRootRect;
    this.defaultMaxColumns = defaultMaxColumns;
  }

  // Ports Hyprland's scrollumns layout.lua M.bump/toggle_strict/reset —
  // per-workspace column count + strict-padding override, same [1,6] clamp.
  // Effective column count: the override, or the per-monitor default.
  public count(): number {
    return this.columnOverride ?? this.defaultMaxColumns(this.monitor);
  }

  // Bumps the override by `delta`.
  public bump(delta: number): number {
    this.columnOverride = clamp(
      this.count() + delta,
      TILE_COLUMNS_MIN,
      TILE_COLUMNS_MAX,
    );
    return this.columnOverride;
  }

  public toggleStrict(): boolean {
    this.strictColumns = !this.strictColumns;
    return this.strictColumns;
  }

  public align(align: ColumnAlign): void {
    this.columnAlign = align;
  }

  public reset(): void {
    this.columnOverride = null;
    this.strictColumns = false;
    this.columnAlign = "center";
  }

  // Ports Hyprland's scrollumns layout.lua `align_shift` — when the row is
  // narrower than the viewport (strict mode, or fewer windows than columns),
  // place it left, right or centered.
  public alignShift(viewportWidth: number, contentWidth: number): number {
    const slack = Math.max(0, viewportWidth - contentWidth);
    return this.columnAlign === "left"
      ? 0
      : this.columnAlign === "right"
        ? slack
        : slack / 2;
  }

  public monocleAt(window: WaylandWindow, x: number): ManagedWindowRect {
    const monocleRect = this.monocleRootRect(window);
    return {
      x,
      y: read(monocleRect.y),
      width: read(monocleRect.width),
      height: read(monocleRect.height),
    };
  }

  public colWidth(
    window: WaylandWindow,
    viewportRect: ManagedWindowRect,
    tileCount: number,
  ): number {
    if (window.state[WINDOW_STATE_MONOCLE]()) {
      return read(this.monocleRootRect(window).width);
    }

    const maxColumns = this.count();
    const visibleCols = this.strictColumns
      ? maxColumns
      : Math.max(1, Math.min(tileCount, maxColumns));
    const colWidth =
      (read(viewportRect.width) - (visibleCols - 1) * TILE_GAP) / visibleCols;
    const minWidth = this.minWidth(window, viewportRect);
    return clamp(colWidth, minWidth, Math.max(minWidth, this.maxWidth(window)));
  }

  private minWidth(
    window: WaylandWindow,
    viewportRect: ManagedWindowRect,
  ): number {
    const constraints = window.sizeConstraints();
    const extra = this.chromeWidth(window);
    return Math.max(
      TILE_MIN_WIDTH,
      (constraints.min?.width ?? 1) + extra,
      read(viewportRect.width) * 0.2,
    );
  }

  private maxWidth(window: WaylandWindow): number {
    const constraints = window.sizeConstraints();
    const extra = this.chromeWidth(window);
    const max = constraints.max?.width;
    return max && max > 0 ? max + extra : Number.POSITIVE_INFINITY;
  }

  private chromeWidth(window: WaylandWindow): number {
    const natural = this.naturalRootRect(window);
    return Math.max(0, read(natural.width) - window.position.width);
  }

  public colLeft(
    tileable: WaylandWindow[],
    index: number,
    viewportRect: ManagedWindowRect,
  ): number {
    let left = 0;
    for (let i = 0; i < index; i++) {
      left +=
        this.colWidth(tileable[i], viewportRect, tileable.length) + TILE_GAP;
    }
    return left;
  }

  public rowWidth(
    tileable: WaylandWindow[],
    viewportRect: ManagedWindowRect,
  ): number {
    if (tileable.length === 0) {
      return 0;
    }
    return (
      tileable.reduce(
        (sum, window) =>
          sum + this.colWidth(window, viewportRect, tileable.length),
        0,
      ) +
      (tileable.length - 1) * TILE_GAP
    );
  }

  public viewport(): ManagedWindowRect {
    const monitor = COMPOSITOR.output.current[this.monitor];
    const usableRect = COMPOSITOR.layer.usableArea(this.monitor);
    const base =
      usableRect ??
      (monitor?.resolution
        ? {
            x: monitor.position.x,
            y: monitor.position.y,
            width: monitor.resolution.width / monitor.scale,
            height: monitor.resolution.height / monitor.scale,
          }
        : {
            x: 0,
            y: 0,
            width: 1280,
            height: 720,
          });

    return inset(base, {
      top: TILE_GAP,
      right: TILE_GAP,
      bottom: TILE_GAP,
      left: TILE_GAP,
    });
  }

  public outputRect(window: WaylandWindow): ManagedWindowRect {
    const monitor = COMPOSITOR.output.current[this.monitor];
    if (monitor?.resolution) {
      return {
        x: monitor.position.x,
        y: monitor.position.y,
        width: monitor.resolution.width / monitor.scale,
        height: monitor.resolution.height / monitor.scale,
      };
    }
    return window.state[WINDOW_STATE_RECT]();
  }
}
