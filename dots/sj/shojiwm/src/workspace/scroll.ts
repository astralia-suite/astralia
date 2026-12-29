import {
  COMPOSITOR,
  read,
  createPoll,
  markManagedWindowDirty,
  type WaylandWindow,
  type PollHandle,
} from "shoji_wm";
import {
  WORKSPACE_KINETIC_SCROLL_MIN_VELOCITY,
  WORKSPACE_KINETIC_SCROLL_MAX_VELOCITY,
  WORKSPACE_KINETIC_SCROLL_STOP_VELOCITY,
  WORKSPACE_KINETIC_SCROLL_TIME_CONSTANT_MS,
  WORKSPACE_KINETIC_SCROLL_FALLBACK_REFRESH_RATE,
} from "../config/constants";
import { clamp } from "../lib/geometry";
import { withoutSSD, WINDOW_STATE_MONOCLE } from "../lib/window-state";
import type { Tiling } from "./tiling";
import type { LayoutOptions } from "./workspace";

// Horizontal scroll position of the tile row, including kinetic flings.
export class Scroll {
  public offset = 0;
  private readonly monitor: string;
  private readonly tiling: Tiling;
  private readonly tiles: () => WaylandWindow[];
  private readonly layout: (options: LayoutOptions) => void;
  private kineticScrollPoll: PollHandle | null = null;
  private kineticScrollToken = 0;

  public constructor(
    monitor: string,
    tiling: Tiling,
    tiles: () => WaylandWindow[],
    layout: (options: LayoutOptions) => void,
  ) {
    this.monitor = monitor;
    this.tiling = tiling;
    this.tiles = tiles;
    this.layout = layout;
  }

  public scrollBy(
    deltaX: number,
    options: {
      stopKinetic?: boolean;
      suppressSSDRebuild?: boolean;
      cancelRectAnimations?: boolean;
    } = {},
  ): boolean {
    if (deltaX === 0) {
      return false;
    }
    if (options.stopKinetic !== false) {
      this.stopFling();
    }

    const before = this.offset;
    this.offset += deltaX;
    const tileable = this.tiles();
    this.clampScroll(tileable.length);
    if (this.offset === before) {
      return false;
    }

    const cancelRectAnimations = options.cancelRectAnimations ?? true;
    const apply = () =>
      this.layout({
        animate: false,
        preserveMissingActive: true,
        cancelRectAnimations,
      });
    if (options.suppressSSDRebuild === false) {
      apply();
    } else {
      withoutSSD(apply, { strict: true });
    }
    for (const window of tileable) {
      markManagedWindowDirty(window.id);
    }
    return true;
  }

  public fling(initialVelocityX: number, onFrame?: () => void): void {
    this.stopFling();
    if (Math.abs(initialVelocityX) < WORKSPACE_KINETIC_SCROLL_MIN_VELOCITY) {
      return;
    }

    let velocityX = clamp(
      initialVelocityX,
      -WORKSPACE_KINETIC_SCROLL_MAX_VELOCITY,
      WORKSPACE_KINETIC_SCROLL_MAX_VELOCITY,
    );
    let lastTime: number | null = null;
    const token = this.kineticScrollToken + 1;
    this.kineticScrollToken = token;
    const intervalMs = this.frameMs();
    let firstStep = true;

    const step = (dtMs: number): boolean => {
      const deltaX = (velocityX * dtMs) / 1000;
      const scrolled = this.scrollBy(deltaX, {
        stopKinetic: false,
        cancelRectAnimations: firstStep,
      });
      firstStep = false;
      if (!scrolled) {
        this.stopFling();
        return false;
      }

      onFrame?.();

      velocityX *= Math.exp(-dtMs / WORKSPACE_KINETIC_SCROLL_TIME_CONSTANT_MS);
      if (Math.abs(velocityX) < WORKSPACE_KINETIC_SCROLL_STOP_VELOCITY) {
        this.stopFling();
        return false;
      }

      return true;
    };

    if (!step(intervalMs)) {
      return;
    }

    this.kineticScrollPoll = createPoll(
      intervalMs,
      (handle) => {
        if (this.kineticScrollToken !== token) {
          handle.cancel();
          if (this.kineticScrollPoll === handle) {
            this.kineticScrollPoll = null;
          }
          return;
        }

        const now = handle.nowMs;
        const dtMs = Math.max(
          1,
          lastTime === null ? intervalMs : now - lastTime,
        );
        lastTime = now;
        step(dtMs);
      },
      { output: this.monitor, dirty: "none" },
    );
  }

  public stopFling(): void {
    this.kineticScrollToken += 1;
    if (this.kineticScrollPoll) {
      this.kineticScrollPoll.cancel();
      this.kineticScrollPoll = null;
    }
  }

  private frameMs(): number {
    const refreshRate =
      COMPOSITOR.output.current[this.monitor]?.resolution?.refreshRate ??
      WORKSPACE_KINETIC_SCROLL_FALLBACK_REFRESH_RATE;
    return 1000 / Math.max(1, refreshRate);
  }

  public reveal(window: WaylandWindow, options: { force?: boolean } = {}) {
    this.stopFling();

    const tileable = this.tiles();
    const index = tileable.findIndex((current) => current.id === window.id);
    if (index < 0) {
      return;
    }

    const viewportRect = this.tiling.viewport();
    const viewportWidth = read(viewportRect.width);
    const windowLeft = this.tiling.colLeft(tileable, index, viewportRect);
    const windowRight =
      windowLeft + this.tiling.colWidth(window, viewportRect, tileable.length);

    if (window.state[WINDOW_STATE_MONOCLE]() || options.force) {
      // `force` (dock "go to") always pans, even if already on-screen.
      this.offset =
        windowLeft + (windowRight - windowLeft) / 2 - viewportWidth / 2;
    } else if (windowLeft < this.offset) {
      this.offset = windowLeft;
    } else if (windowRight > this.offset + viewportWidth) {
      this.offset = windowRight - viewportWidth;
    }

    this.clampScroll(tileable.length);
  }

  public clampScroll(tileCount: number) {
    const tileable = this.tiles();
    const viewportRect = this.tiling.viewport();
    const viewportWidth = read(viewportRect.width);
    const contentWidth = this.tiling.rowWidth(
      tileable.slice(0, tileCount),
      viewportRect,
    );
    const maxScrollOffset = Math.max(0, contentWidth - viewportWidth);
    this.offset = clamp(this.offset, 0, maxScrollOffset);
  }
}
