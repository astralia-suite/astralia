import {
  COMPOSITOR,
  read,
  markManagedWindowDirty,
  type WaylandWindow,
} from "shoji_wm";
import type { ManagedWindowRect } from "shoji_wm/types";
import { TILE_GAP, type ColumnAlign } from "../config/constants";
import {
  copyRect,
  sameRect,
  tween,
  stopTween,
  WINDOW_MANAGEMENT_EASING,
  TILE_ANIMATION_DURATION,
  resetSlide,
} from "../lib/animation";
import { debug } from "../lib/debug";
import { clamp, centerX } from "../lib/geometry";
import {
  MANAGED_WINDOW_ONLY_ANIMATION,
  withoutSSD,
  WINDOW_STATE_RECT,
  WINDOW_STATE_RESTORE_RECT,
  WINDOW_STATE_MINIMIZED,
  WINDOW_STATE_MINIMIZE_VISUAL_IDLE,
  WINDOW_STATE_MONOCLE,
  WINDOW_STATE_FULLSCREEN,
  WINDOW_STATE_WORKSPACE_VISIBLE,
  WINDOW_STATE_WORKSPACE_OFFSET_Y,
  WINDOW_STATE_WORKSPACE_OPACITY,
  WINDOW_STATE_TILE_DRAGGING,
  WINDOW_STATE_FLOATING_RECT,
  WINDOW_STATE_SNAP_ZONE,
  WINDOW_STATE_SNAP_MONITOR,
} from "../lib/window-state";
import { areRelated } from "./dialogs";
import { isFloating, centered, toContent, toScreen } from "./floating";
import { Scroll } from "./scroll";
import type { SavedWorkspace, SavedWindow } from "./snapshot";
import { Tiling } from "./tiling";
import { Visibility } from "./visibility";

export interface LayoutOptions {
  suppressSSDRebuild?: boolean;
  animate?: boolean;
  preserveMissingActive?: boolean;
  cancelRectAnimations?: boolean;
  // Snaps this window straight to its slot instead of growing into it, so
  // animOpen's swipe+fade is the only visible open transition.
  newWindowId?: string;
}

// One workspace: which windows are on it, their order, selection and layout.
export class Workspace {
  public readonly index: number;
  public readonly monitor: string;
  private readonly windows: WaylandWindow[] = [];
  private readonly naturalRootRect: (
    window: WaylandWindow,
  ) => ManagedWindowRect;
  private readonly activeWorkspaceIndex: (monitor: string) => number;
  private readonly restoredWindowStateById = new Map<string, SavedWindow>();
  private readonly tiling: Tiling;
  private readonly scroll: Scroll;
  private readonly visibility: Visibility;
  private selectedId: string | null = null;
  private draggingWindowId: string | null = null;
  // Captured during layout so the bar can preview where it will land.
  private lastDraggingSlotRect: ManagedWindowRect | null = null;
  private lastAppliedTileViewportRect: ManagedWindowRect | null = null;

  public constructor(
    index: number,
    monitor: string,
    naturalRootRect: (window: WaylandWindow) => ManagedWindowRect,
    monocleRootRect: (window: WaylandWindow) => ManagedWindowRect,
    activeWorkspaceIndex: (monitor: string) => number,
    defaultMaxColumns: (monitor: string) => number,
  ) {
    this.index = index;
    this.monitor = monitor;
    this.naturalRootRect = naturalRootRect;
    this.activeWorkspaceIndex = activeWorkspaceIndex;
    this.tiling = new Tiling(
      monitor,
      naturalRootRect,
      monocleRootRect,
      defaultMaxColumns,
    );
    this.scroll = new Scroll(
      monitor,
      this.tiling,
      () => this.tiles(),
      (options) => this.layout(options),
    );
    this.visibility = new Visibility(monitor, this.windows);
  }

  // ==========
  // MEMBERSHIP
  // ==========
  public add(window: WaylandWindow): boolean {
    if (this.windows.map((window) => window.id).includes(window.id)) {
      debug("ws.add.skip", {
        monitor: this.monitor,
        index: this.index,
        windowId: window.id,
        windowIds: this.windows.map((window) => window.id),
      });
      return false;
    }
    this.windows.push(window);
    const restored = this.restoredWindowStateById.get(window.id);
    const isTileableInCurrentMode = !isFloating(window);
    if (!restored && isTileableInCurrentMode) {
      this.selectedId = window.id;
    }
    if (restored) {
      window.cancelAnimation();
      debug("ws.add.restored", {
        monitor: this.monitor,
        index: this.index,
        windowId: window.id,
        selectedId: this.selectedId,
        restoredWindowIds: Array.from(this.restoredWindowStateById.keys()),
        windowIds: this.windows.map((window) => window.id),
      });
      this.restoredWindowStateById.delete(window.id);
      window.state[WINDOW_STATE_FLOATING_RECT].set(
        restored.floatingRect ?? null,
      );
      window.state[WINDOW_STATE_RESTORE_RECT].set(restored.restoreRect ?? null);
      window.state[WINDOW_STATE_SNAP_ZONE].set(restored.snapZone ?? null);
      window.state[WINDOW_STATE_SNAP_MONITOR].set(restored.snapMonitor ?? null);
      window.state[WINDOW_STATE_MINIMIZED].set(restored.minimized);
      window.state[WINDOW_STATE_MINIMIZE_VISUAL_IDLE].set(restored.minimized);
    }
    const visible = this.isShown();
    window.state[WINDOW_STATE_WORKSPACE_VISIBLE].set(visible);
    window.state[WINDOW_STATE_WORKSPACE_OFFSET_Y].set(0);
    window.state[WINDOW_STATE_WORKSPACE_OPACITY].set(visible ? 1 : 0);
    this.visibility.syncFlags(window);

    if (!COMPOSITOR.output.list.includes(this.monitor)) {
      return restored !== undefined;
    }

    if (!isFloating(window)) {
      const initialRect = centered(
        window,
        this.monitor,
        this.naturalRootRect(window),
      );
      window.state[WINDOW_STATE_FLOATING_RECT].set(
        restored?.floatingRect ?? initialRect,
      );
      this.scroll.reveal(window);
      this.layout({
        suppressSSDRebuild: false,
        animate: restored === undefined,
        preserveMissingActive: restored !== undefined,
        newWindowId: restored === undefined ? window.id : undefined,
      });
    } else {
      const initialRect = centered(
        window,
        this.monitor,
        this.naturalRootRect(window),
      );
      const contentRect =
        restored?.floatingRect ?? toContent(initialRect, this.scroll.offset);
      window.state[WINDOW_STATE_FLOATING_RECT].set(contentRect);
      window.state[WINDOW_STATE_RECT].set(
        toScreen(contentRect, this.scroll.offset),
      );
    }
    debug("ws.add", {
      monitor: this.monitor,
      index: this.index,
      windowId: window.id,
      restored: restored !== undefined,
      floating: isFloating(window),
      selectedId: this.selectedId,
      windowIds: this.windows.map((window) => window.id),
      rect: window.state[WINDOW_STATE_RECT](),
      floatingRect: window.state[WINDOW_STATE_FLOATING_RECT](),
    });
    return restored !== undefined;
  }

  public remove(window: WaylandWindow): WaylandWindow | null | undefined {
    const index = this.windows.findIndex((current) => current.id === window.id);
    if (index >= 0) {
      this.windows.splice(index, 1);
      if (this.draggingWindowId === window.id) {
        this.draggingWindowId = null;
        window.state[WINDOW_STATE_TILE_DRAGGING].set(false);
      }
      let nextFocus: WaylandWindow | null = null;
      if (this.selectedId === window.id) {
        nextFocus =
          this.tiles()[Math.min(index, this.tiles().length - 1)] ?? null;
        this.selectedId = nextFocus?.id ?? null;
      }
      return nextFocus;
    }
    return undefined;
  }

  public removeDragged(window: WaylandWindow) {
    const index = this.windows.findIndex((current) => current.id === window.id);
    if (index < 0) {
      return;
    }
    this.windows.splice(index, 1);
    this.draggingWindowId = null;
  }

  public removeFloating(window: WaylandWindow) {
    const index = this.windows.findIndex((current) => current.id === window.id);
    if (index < 0) {
      return;
    }
    this.windows.splice(index, 1);
    if (this.selectedId === window.id) {
      this.selectedId = this.selected(this.tiles())?.id ?? null;
    }
  }

  public has(window: WaylandWindow): boolean {
    return this.windows.some((current) => current.id === window.id);
  }

  public count(): number {
    return this.windows.length;
  }

  // Returns a copy — safe to mutate without affecting workspace state.
  public list(): WaylandWindow[] {
    return this.windows.slice();
  }

  public find(windowId: string): WaylandWindow | undefined {
    return this.windows.find((window) => window.id === windowId);
  }

  public isSelected(windowId: string): boolean {
    return this.selectedId === windowId;
  }

  public take(
    window: WaylandWindow,
  ): { window: WaylandWindow; snapshot: SavedWindow } | null {
    if (!this.has(window)) {
      return null;
    }

    const snapshot = this.saveWindow(window);
    // Monocle is a momentary, explicit toggle (config.md) — it must not
    // survive a move to another workspace, and isn't part of the snapshot.
    window.state[WINDOW_STATE_MONOCLE].set(false);
    this.remove(window);
    return { window, snapshot };
  }

  public all(): readonly WaylandWindow[] {
    return this.windows;
  }

  public receive(window: WaylandWindow, snapshot: SavedWindow): boolean {
    this.restoredWindowStateById.set(window.id, snapshot);
    return this.add(window);
  }

  public isRestoring(windowId: string): boolean {
    return this.restoredWindowStateById.has(windowId);
  }

  // =====
  // FOCUS
  // =====
  public select(window: WaylandWindow) {
    if (isFloating(window)) {
      return;
    }
    if (this.selectedId === window.id) {
      return;
    }
    this.selectedId = window.id;
    this.scroll.reveal(window);
    this.layout();
  }

  // Unlike reveal, force-centers even if already visible ("go to").
  public panTo(window: WaylandWindow) {
    if (isFloating(window)) {
      return;
    }
    this.selectedId = window.id;
    this.scroll.reveal(window, { force: true });
    this.layout();
  }

  public hoverFocus(window: WaylandWindow): WaylandWindow | undefined {
    if (!this.has(window) || window.state[WINDOW_STATE_MINIMIZED]()) {
      return undefined;
    }

    const focused = this.focused();
    if (focused && focused.id !== window.id && areRelated(focused, window)) {
      return undefined;
    }

    if (read(window.isFocused)) {
      return undefined;
    }

    if (!isFloating(window)) {
      const previousActiveWindowId = this.selectedId;
      this.selectedId = window.id;
      if (previousActiveWindowId !== window.id) {
        this.layoutFast();
      }
    }
    window.focus();
    return window;
  }

  /** Whether there was a further tile to focus. */
  public focusStep(direction: -1 | 1): boolean {
    const tileable = this.tiles();
    if (tileable.length === 0) {
      return false;
    }
    const activeIndex = tileable.findIndex(
      (window) => window.id === this.selectedId,
    );
    const fallbackIndex = this.nearestTile(tileable, direction);
    const currentIndex =
      activeIndex >= 0
        ? activeIndex
        : (fallbackIndex ?? (direction < 0 ? tileable.length : -1));
    const nextIndex = clamp(currentIndex + direction, 0, tileable.length - 1);
    if (nextIndex === activeIndex && read(tileable[nextIndex].isFocused)) {
      return false;
    }
    this.selectedId = tileable[nextIndex].id;
    this.scroll.reveal(tileable[nextIndex]);
    this.layout();
    this.focusSelected();
    return true;
  }

  private nearestTile(
    tileable: WaylandWindow[],
    direction: -1 | 1,
  ): number | undefined {
    const focused = this.focused();
    if (!focused || !isFloating(focused)) {
      return undefined;
    }

    const focusedCenter = centerX(focused.state[WINDOW_STATE_RECT]());
    const candidates = tileable
      .map((window, index) => ({
        index,
        center: centerX(window.state[WINDOW_STATE_RECT]()),
      }))
      .filter(({ center }) =>
        direction < 0 ? center < focusedCenter : center > focusedCenter,
      );
    if (candidates.length === 0) {
      return undefined;
    }

    candidates.sort((a, b) =>
      direction < 0 ? b.center - a.center : a.center - b.center,
    );
    return candidates[0].index - direction;
  }

  /** Whether there was a selected window to focus. */
  public focusSelected(): boolean {
    const active = this.windows.find((window) => window.id === this.selectedId);
    active?.focus();
    return active !== undefined;
  }

  public focused(): WaylandWindow | undefined {
    return this.windows.find((window) => read(window.isFocused));
  }

  private selected(windows = this.windows): WaylandWindow | undefined {
    return windows.find((window) => window.id === this.selectedId);
  }

  // ===============
  // LAYOUT & TILING
  // ===============
  // Shifts a window one slot left/right in the tile order. false if it's
  // floating, not on this workspace, or already at that edge — the same
  // "did it actually move" signal Hyprland's adaptive_move checks manually
  // via before/after position, used by WindowManager.moveWindow
  // to decide whether to fall back to a cross-monitor move.
  public shift(window: WaylandWindow, direction: -1 | 1): boolean {
    if (isFloating(window)) {
      return false;
    }

    const tileable = this.tiles();
    const currentIndex = tileable.findIndex((w) => w.id === window.id);
    if (currentIndex < 0) {
      return false;
    }

    const nextIndex = currentIndex + direction;
    if (nextIndex < 0 || nextIndex >= tileable.length) {
      return false;
    }

    this.scroll.stopFling();
    this.selectedId = window.id;
    this.moveTo(window, nextIndex);
    this.scroll.reveal(window);
    this.layout();
    window.focus();
    return true;
  }

  public relayout() {
    if (!COMPOSITOR.output.list.includes(this.monitor)) {
      return;
    }

    const nextViewportRect = this.tiling.viewport();
    if (
      this.lastAppliedTileViewportRect &&
      sameRect(this.lastAppliedTileViewportRect, nextViewportRect)
    ) {
      return;
    }
    this.layout({
      suppressSSDRebuild: false,
      animate: false,
      preserveMissingActive: true,
    });
  }

  public layout(options: LayoutOptions = {}) {
    const tileable = this.tiles();
    const animate = options.animate ?? true;
    const suppressSSDRebuild = options.suppressSSDRebuild ?? true;
    const animationOptions =
      animate && suppressSSDRebuild ? MANAGED_WINDOW_ONLY_ANIMATION : undefined;

    if (tileable.length === 0) {
      this.selectedId = null;
      debug("ws.layout.empty", {
        monitor: this.monitor,
        index: this.index,
        animate,
        suppressSSDRebuild,
        floatingWindowIds: this.floats().map((window) => window.id),
      });
      this.layoutFloats(animationOptions, animate);
      return;
    }

    if (
      !this.selectedId ||
      !tileable.some((window) => window.id === this.selectedId)
    ) {
      if (!options.preserveMissingActive) {
        this.selectedId = tileable.at(-1)?.id ?? null;
      }
    }

    this.scroll.clampScroll(tileable.length);

    const viewportRect = this.tiling.viewport();
    this.lastAppliedTileViewportRect = copyRect(viewportRect);
    const tileHeight = read(viewportRect.height);
    const viewportWidth = read(viewportRect.width);
    const contentWidth = this.tiling.rowWidth(tileable, viewportRect);
    const alignShift = this.tiling.alignShift(viewportWidth, contentWidth);
    let nextX = read(viewportRect.x) - this.scroll.offset + alignShift;
    const appliedRects: Record<string, ManagedWindowRect> = {};
    this.lastDraggingSlotRect = null;

    tileable.forEach((window, index) => {
      const tileWidth = this.tiling.colWidth(
        window,
        viewportRect,
        tileable.length,
      );
      const rect = window.state[WINDOW_STATE_FULLSCREEN]()
        ? this.tiling.outputRect(window)
        : window.state[WINDOW_STATE_MONOCLE]()
          ? this.tiling.monocleAt(window, nextX)
          : {
              x: nextX,
              y: read(viewportRect.y),
              width: tileWidth,
              height: tileHeight,
            };
      appliedRects[window.id] = rect;
      if (window.id === this.draggingWindowId) {
        this.lastDraggingSlotRect = rect;
      }
      if (window.id !== this.draggingWindowId) {
        if (animate && window.id !== options.newWindowId) {
          tween(
            window,
            WINDOW_STATE_RECT,
            rect,
            WINDOW_MANAGEMENT_EASING,
            TILE_ANIMATION_DURATION,
            animationOptions,
          );
        } else {
          if (options.cancelRectAnimations !== false) {
            stopTween(window, WINDOW_STATE_RECT);
          }
          window.state[WINDOW_STATE_RECT].set(rect);
        }
      }
      nextX += tileWidth + (index === tileable.length - 1 ? 0 : TILE_GAP);
    });

    debug("ws.layout", {
      monitor: this.monitor,
      index: this.index,
      animate,
      suppressSSDRebuild,
      selectedId: this.selectedId,
      scrollOffset: this.scroll.offset,
      tileableWindowIds: tileable.map((window) => window.id),
      floatingWindowIds: this.floats().map((window) => window.id),
      appliedRects,
    });
    this.layoutFloats(animationOptions, animate);
  }

  private layoutFast(): void {
    const tileable = this.tiles();
    if (tileable.length === 0) {
      return;
    }

    withoutSSD(
      () => {
        this.layout({
          animate: false,
          preserveMissingActive: true,
          cancelRectAnimations: false,
        });
      },
      { strict: true },
    );
    for (const window of tileable) {
      markManagedWindowDirty(window.id);
    }
  }

  public isFloating(window: WaylandWindow): boolean {
    return isFloating(window);
  }

  private tiles(): WaylandWindow[] {
    return this.windows.filter(
      (window) =>
        !isFloating(window) && !window.state[WINDOW_STATE_MINIMIZED](),
    );
  }

  private dropIndex(window: WaylandWindow, pointerX: number): number {
    const tileable = this.tiles().filter((current) => current.id !== window.id);
    const viewportRect = this.tiling.viewport();
    const contentX = pointerX - read(viewportRect.x) + this.scroll.offset;
    let left = 0;

    for (let index = 0; index < tileable.length; index++) {
      const width = this.tiling.colWidth(
        tileable[index],
        viewportRect,
        tileable.length,
      );
      if (contentX < left + width / 2) {
        return index;
      }
      left += width + TILE_GAP;
    }

    return tileable.length;
  }

  private moveTo(window: WaylandWindow, tileIndex: number) {
    const currentIndex = this.windows.findIndex(
      (current) => current.id === window.id,
    );
    if (currentIndex < 0) {
      return;
    }

    this.windows.splice(currentIndex, 1);
    const tileableWithoutWindow = this.tiles();
    const beforeWindow = tileableWithoutWindow[tileIndex];

    if (beforeWindow) {
      const insertIndex = this.windows.findIndex(
        (current) => current.id === beforeWindow.id,
      );
      this.windows.splice(Math.max(0, insertIndex), 0, window);
      return;
    }

    let lastTileableIndex = -1;
    for (let index = 0; index < this.windows.length; index++) {
      if (!isFloating(this.windows[index])) {
        lastTileableIndex = index;
      }
    }
    this.windows.splice(lastTileableIndex + 1, 0, window);
  }

  public bumpColumns(delta: number): number {
    const columns = this.tiling.bump(delta);
    this.layout();
    return columns;
  }

  public toggleStrict(): boolean {
    const strict = this.tiling.toggleStrict();
    this.layout();
    return strict;
  }

  public align(align: ColumnAlign): void {
    this.tiling.align(align);
    this.layout();
  }

  public reset(): void {
    this.tiling.reset();
    for (const window of this.windows) {
      window.state[WINDOW_STATE_MONOCLE].set(false);
    }
    this.layout();
  }

  // ========
  // FLOATING
  // ========
  public adoptFloating(window: WaylandWindow, rect: ManagedWindowRect) {
    if (!this.has(window)) {
      this.windows.push(window);
    }
    const visible = this.isShown();
    this.selectedId = window.id;
    this.visibility.syncFlags(window);
    resetSlide(window, visible);
    window.state[WINDOW_STATE_FLOATING_RECT].set(
      toContent(rect, this.scroll.offset),
    );
    stopTween(window, WINDOW_STATE_RECT);
    window.state[WINDOW_STATE_RECT].set(rect);
  }

  public saveFloat(window: WaylandWindow, viewportRect: ManagedWindowRect) {
    if (!isFloating(window)) {
      return;
    }
    window.state[WINDOW_STATE_FLOATING_RECT].set(
      toContent(viewportRect, this.scroll.offset),
    );
  }

  public floats(): WaylandWindow[] {
    return this.windows.filter(
      (window) => isFloating(window) && !window.state[WINDOW_STATE_MINIMIZED](),
    );
  }

  private layoutFloats(
    animationOptions: LayoutOptions | undefined,
    animate = true,
  ) {
    for (const window of this.floats()) {
      // Same degenerate-rect risk as setTiled(false) — skip monocle windows.
      if (window.state[WINDOW_STATE_MONOCLE]()) {
        continue;
      }
      const contentRect =
        window.state[WINDOW_STATE_FLOATING_RECT]() ??
        toContent(
          centered(window, this.monitor, this.naturalRootRect(window)),
          this.scroll.offset,
        );
      window.state[WINDOW_STATE_FLOATING_RECT].set(contentRect);
      const rect = toScreen(contentRect, this.scroll.offset);
      if (animate) {
        tween(
          window,
          WINDOW_STATE_RECT,
          rect,
          WINDOW_MANAGEMENT_EASING,
          TILE_ANIMATION_DURATION,
          animationOptions,
        );
      } else {
        stopTween(window, WINDOW_STATE_RECT);
        window.state[WINDOW_STATE_RECT].set(rect);
      }
      debug("ws.layoutFloats", {
        monitor: this.monitor,
        index: this.index,
        animate,
        windowId: window.id,
        rect,
        contentRect,
      });
    }
  }

  // =========
  // TILE DRAG
  // =========
  public dropRect(): ManagedWindowRect | null {
    return this.draggingWindowId ? this.lastDraggingSlotRect : null;
  }

  public dragStart(window: WaylandWindow, rect: ManagedWindowRect) {
    if (isFloating(window)) {
      return;
    }
    this.selectedId = window.id;
    this.draggingWindowId = window.id;
    const wasMonocle = window.state[WINDOW_STATE_MONOCLE]();
    window.state[WINDOW_STATE_MONOCLE].set(false);
    window.state[WINDOW_STATE_RESTORE_RECT].set(null);
    if (wasMonocle) {
      window.unmaximize();
    }
    window.state[WINDOW_STATE_TILE_DRAGGING].set(true);
    this.visibility.syncFlags(window);
    window.state[WINDOW_STATE_WORKSPACE_VISIBLE].set(true);
    window.state[WINDOW_STATE_WORKSPACE_OFFSET_Y].set(0);
    window.state[WINDOW_STATE_WORKSPACE_OPACITY].set(1);
    stopTween(window, WINDOW_STATE_RECT);
    window.state[WINDOW_STATE_RECT].set(rect);
    this.layout();
  }

  public adoptDrag(window: WaylandWindow, rect: ManagedWindowRect) {
    if (!this.has(window)) {
      this.windows.push(window);
    }
    const visible = this.isShown();
    this.selectedId = window.id;
    this.draggingWindowId = window.id;
    window.state[WINDOW_STATE_TILE_DRAGGING].set(true);
    this.visibility.syncFlags(window);
    window.state[WINDOW_STATE_WORKSPACE_VISIBLE].set(true);
    window.state[WINDOW_STATE_WORKSPACE_OFFSET_Y].set(0);
    window.state[WINDOW_STATE_WORKSPACE_OPACITY].set(visible ? 1 : 0);
    stopTween(window, WINDOW_STATE_RECT);
    window.state[WINDOW_STATE_RECT].set(rect);
  }

  public dragMove(
    window: WaylandWindow,
    rect: ManagedWindowRect,
    pointerX: number,
  ) {
    if (this.draggingWindowId !== window.id) {
      this.dragStart(window, rect);
    }
    this.selectedId = window.id;
    this.moveTo(window, this.dropIndex(window, pointerX));
    stopTween(window, WINDOW_STATE_RECT);
    window.state[WINDOW_STATE_RECT].set(rect);
    this.scroll.reveal(window);
    this.layout();
  }

  public dragEnd(window: WaylandWindow, cancelled: boolean) {
    if (this.draggingWindowId !== window.id) {
      return;
    }
    this.draggingWindowId = null;
    window.state[WINDOW_STATE_TILE_DRAGGING].set(false);
    this.visibility.syncFlags(window);
    window.state[WINDOW_STATE_WORKSPACE_OFFSET_Y].set(0);
    window.state[WINDOW_STATE_WORKSPACE_OPACITY].set(this.isShown() ? 1 : 0);
    if (!cancelled) {
      this.selectedId = window.id;
      this.scroll.reveal(window);
    }
    this.layout();
    if (!cancelled && this.isShown()) {
      window.focus();
    }
  }

  // ===================
  // SCROLL & VISIBILITY
  // ===================
  public scrollBy(
    deltaX: number,
    options?: {
      stopKinetic?: boolean;
      suppressSSDRebuild?: boolean;
      cancelRectAnimations?: boolean;
    },
  ): boolean {
    return this.scroll.scrollBy(deltaX, options);
  }

  public fling(initialVelocityX: number, onFrame?: () => void): void {
    this.scroll.fling(initialVelocityX, onFrame);
  }

  public stopFling(): void {
    this.scroll.stopFling();
  }

  public isShown(): boolean {
    return this.activeWorkspaceIndex(this.monitor) === this.index;
  }

  public setShown(visible: boolean) {
    this.visibility.setShown(visible);
  }

  public pose(offsetY: number, opacity: number) {
    this.visibility.pose(offsetY, opacity);
  }

  public swipePose(offsetY: number, opacity: number) {
    this.visibility.swipePose(offsetY, opacity);
  }

  public slide(options: {
    fromOffsetY: number;
    toOffsetY: number;
    fromOpacity: number;
    toOpacity: number;
    visibleAfter: boolean;
  }) {
    this.visibility.slide(options);
  }

  // ===========
  // PERSISTENCE
  // ===========
  public save(): SavedWorkspace {
    return {
      monitor: this.monitor,
      index: this.index,
      selectedId: this.selectedId,
      scrollOffset: this.scroll.offset,
      windows: this.windows.map((window) => this.saveWindow(window)),
    };
  }

  public load(snapshot: SavedWorkspace) {
    this.selectedId = snapshot.selectedId;
    this.scroll.offset = snapshot.scrollOffset;
    this.restoredWindowStateById.clear();
    for (const window of snapshot.windows) {
      this.restoredWindowStateById.set(window.id, window);
    }
    debug("ws.load", {
      monitor: this.monitor,
      index: this.index,
      selectedId: this.selectedId,
      scrollOffset: this.scroll.offset,
      restoredWindowIds: Array.from(this.restoredWindowStateById.keys()),
    });
  }

  private saveWindow(window: WaylandWindow): SavedWindow {
    return {
      id: window.id,
      floatingRect: window.state[WINDOW_STATE_FLOATING_RECT](),
      restoreRect: window.state[WINDOW_STATE_RESTORE_RECT](),
      snapZone: window.state[WINDOW_STATE_SNAP_ZONE](),
      snapMonitor: window.state[WINDOW_STATE_SNAP_MONITOR](),
      minimized: window.state[WINDOW_STATE_MINIMIZED](),
    };
  }
}
