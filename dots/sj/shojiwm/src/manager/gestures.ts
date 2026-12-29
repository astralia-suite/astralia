import { COMPOSITOR, type GestureSwipeEvent } from "shoji_wm";
import {
  WORKSPACE_GESTURE_FINGERS,
  WORKSPACE_GESTURE_AXIS_LOCK_PX,
  WORKSPACE_GESTURE_THRESHOLD_RATIO,
  WORKSPACE_GESTURE_VELOCITY_THRESHOLD,
  DEFAULT_WORKSPACE_GESTURE_SPEED,
} from "../config/constants";
import { clamp } from "../lib/geometry";
import type { Workspace } from "../workspace/workspace";
import type { Focus } from "./focus";
import type { Navigation } from "./navigation";
import { slideDistance } from "./rects";
import type { Registry } from "./registry";

interface WorkspaceGestureState {
  monitor: string;
  currentIndex: number;
  direction: -1 | 1;
  distance: number;
  fromWorkspace: Workspace;
  toWorkspace: Workspace | null;
  fromOffsetY: number;
  toOffsetY: number;
  fromOpacity: number;
  toOpacity: number;
}

type WorkspaceGestureMode = "workspace-switch" | "workspace-scroll";

export interface WorkspaceGestureSpeedConfig {
  workspaceScrollFactor?: number;
  // Defaults to workspaceScrollFactor when omitted.
  workspaceScrollKineticFactor?: number;
  workspaceSwitchFactor?: number;
  // Defaults to workspaceSwitchFactor when omitted.
  workspaceSwitchVelocityFactor?: number;
}

function validFactor(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return value;
}

// Three-finger swipes: scroll the tile row, or switch workspace.
export class Gestures {
  private readonly registry: Registry;
  private readonly navigation: Navigation;
  private readonly focus: Focus;
  private workspaceGesture: WorkspaceGestureState | null = null;
  private workspaceGestureMode: WorkspaceGestureMode | null = null;
  private workspaceScrollGestureRectAnimationsCancelled = false;
  private workspaceGestureSpeed = { ...DEFAULT_WORKSPACE_GESTURE_SPEED };

  public constructor(registry: Registry, navigation: Navigation, focus: Focus) {
    this.registry = registry;
    this.navigation = navigation;
    this.focus = focus;
  }

  public setSwipeSpeed(config: WorkspaceGestureSpeedConfig): void {
    const workspaceScrollFactor = validFactor(
      config.workspaceScrollFactor,
      DEFAULT_WORKSPACE_GESTURE_SPEED.workspaceScrollFactor,
    );
    const workspaceSwitchFactor = validFactor(
      config.workspaceSwitchFactor,
      DEFAULT_WORKSPACE_GESTURE_SPEED.workspaceSwitchFactor,
    );
    this.workspaceGestureSpeed = {
      workspaceScrollFactor,
      workspaceScrollKineticFactor: validFactor(
        config.workspaceScrollKineticFactor,
        workspaceScrollFactor,
      ),
      workspaceSwitchFactor,
      workspaceSwitchVelocityFactor: validFactor(
        config.workspaceSwitchVelocityFactor,
        workspaceSwitchFactor,
      ),
    };
  }

  public cancel() {
    this.workspaceGesture = null;
  }

  public onSwipe(event: GestureSwipeEvent) {
    if (event.fingers !== WORKSPACE_GESTURE_FINGERS) {
      return;
    }

    this.registry.ensureAll();
    if (event.position) {
      this.focus.lastPointerPosition = event.position;
    }

    if (event.phase === "begin") {
      this.workspaceGesture = null;
      this.workspaceGestureMode = null;
      this.workspaceScrollGestureRectAnimationsCancelled = false;
      this.registry.currentMonitor = this.swipeMonitor(event);
      return;
    }

    if (event.phase === "update") {
      const mode = this.swipeMode(event);
      if (mode === "workspace-scroll") {
        this.workspaceGesture = null;
        this.swipeScroll(event);
        return;
      }
      if (mode === "workspace-switch") {
        this.swipeSwitch(event);
      }
      return;
    }

    if (this.workspaceGestureMode === "workspace-scroll") {
      this.workspaceGestureMode = null;
      this.workspaceGesture = null;
      this.swipeScrollEnd(event);
      this.workspaceScrollGestureRectAnimationsCancelled = false;
      this.focus.hoverFocusAt(
        event.position ?? this.focus.lastPointerPosition,
        event.outputName,
      );
      return;
    }

    this.workspaceGestureMode = null;
    this.workspaceScrollGestureRectAnimationsCancelled = false;
    this.swipeSwitchEnd(event);
  }

  private swipeMonitor(event: GestureSwipeEvent): string {
    const outputName = event.outputName;
    if (outputName && COMPOSITOR.output.list.includes(outputName)) {
      return outputName;
    }
    return this.registry.currentMonitor || COMPOSITOR.output.list.at(0) || "";
  }

  private swipeMode(event: GestureSwipeEvent): WorkspaceGestureMode | null {
    if (this.workspaceGestureMode) {
      return this.workspaceGestureMode;
    }

    const absX = Math.abs(event.totalX);
    const absY = Math.abs(
      event.totalY * this.workspaceGestureSpeed.workspaceSwitchFactor,
    );
    const scaledAbsX = absX * this.workspaceGestureSpeed.workspaceScrollFactor;
    if (Math.max(scaledAbsX, absY) < WORKSPACE_GESTURE_AXIS_LOCK_PX) {
      return null;
    }

    this.workspaceGestureMode =
      scaledAbsX > absY ? "workspace-scroll" : "workspace-switch";
    if (this.workspaceGestureMode === "workspace-scroll") {
      this.workspaceScrollGestureRectAnimationsCancelled = false;
    }
    return this.workspaceGestureMode;
  }

  private swipeScroll(event: GestureSwipeEvent) {
    const monitor = this.swipeMonitor(event);
    const workspace = this.registry.shownOn(monitor);
    if (!workspace) {
      return;
    }

    this.registry.currentMonitor = monitor;
    workspace.stopFling();
    const deltaX =
      -event.deltaX * this.workspaceGestureSpeed.workspaceScrollFactor;
    const shouldCancelRectAnimations =
      !this.workspaceScrollGestureRectAnimationsCancelled;
    const scrolled = workspace.scrollBy(deltaX, {
      stopKinetic: false,
      cancelRectAnimations: shouldCancelRectAnimations,
    });
    if (scrolled && shouldCancelRectAnimations) {
      this.workspaceScrollGestureRectAnimationsCancelled = true;
    }
    this.focus.hoverFocusAt(
      event.position ?? this.focus.lastPointerPosition,
      monitor,
    );
    this.registry.raiseFloats(workspace);
  }

  private swipeScrollEnd(event: GestureSwipeEvent) {
    if (event.phase !== "end") {
      return;
    }

    const monitor = this.swipeMonitor(event);
    const workspace = this.registry.shownOn(monitor);
    if (!workspace) {
      return;
    }

    workspace.fling(
      -event.velocityX *
        this.workspaceGestureSpeed.workspaceScrollKineticFactor,
      () => {
        this.focus.hoverFocusAt(
          event.position ?? this.focus.lastPointerPosition,
          monitor,
        );
        this.registry.raiseFloats(workspace);
      },
    );
  }

  private swipeSwitch(event: GestureSwipeEvent) {
    const monitor = this.swipeMonitor(event);
    if (!monitor) {
      return;
    }

    const distance = Math.max(1, slideDistance(monitor));
    const scaledTotalY =
      event.totalY * this.workspaceGestureSpeed.workspaceSwitchFactor;
    const rawOffsetY = clamp(scaledTotalY, -distance, distance);
    if (Math.abs(rawOffsetY) < 1) {
      return;
    }

    const direction: -1 | 1 = rawOffsetY < 0 ? 1 : -1;
    const currentIndex =
      this.registry.activeWorkspaceByMonitor.get(monitor) ?? 1;
    const nextIndex = currentIndex + direction;
    const fromWorkspace = this.registry.workspace(monitor, currentIndex);
    const toWorkspace =
      nextIndex >= 1 ? this.registry.workspace(monitor, nextIndex) : null;
    const targetChanged =
      this.workspaceGesture?.monitor !== monitor ||
      this.workspaceGesture.currentIndex !== currentIndex ||
      this.workspaceGesture.toWorkspace !== toWorkspace;

    this.registry.currentMonitor = monitor;

    if (!toWorkspace) {
      if (targetChanged) {
        for (const workspace of this.registry.workspaces.values()) {
          if (workspace === fromWorkspace) {
            continue;
          }
          workspace.setShown(workspace.isShown());
        }
      }
      const resistanceOffsetY = rawOffsetY * 0.25;
      fromWorkspace.swipePose(resistanceOffsetY, 1);
      this.workspaceGesture = {
        monitor,
        currentIndex,
        direction,
        distance,
        fromWorkspace,
        toWorkspace: null,
        fromOffsetY: resistanceOffsetY,
        toOffsetY: direction * distance,
        fromOpacity: 1,
        toOpacity: 0,
      };
      return;
    }

    const progress = clamp(Math.abs(rawOffsetY) / distance, 0, 1);
    const toOffsetY = direction * distance + rawOffsetY;
    const fromOpacity = 1 - progress;
    const toOpacity = progress;

    if (targetChanged) {
      for (const workspace of this.registry.workspaces.values()) {
        if (workspace === fromWorkspace || workspace === toWorkspace) {
          continue;
        }
        workspace.setShown(workspace.isShown());
      }
      toWorkspace.layout();
    }

    fromWorkspace.swipePose(rawOffsetY, fromOpacity);
    toWorkspace.swipePose(toOffsetY, toOpacity);
    this.registry.raiseFloats(fromWorkspace);
    this.registry.raiseFloats(toWorkspace);

    this.workspaceGesture = {
      monitor,
      currentIndex,
      direction,
      distance,
      fromWorkspace,
      toWorkspace,
      fromOffsetY: rawOffsetY,
      toOffsetY,
      fromOpacity,
      toOpacity,
    };
  }

  private swipeSwitchEnd(event: GestureSwipeEvent) {
    const gesture = this.workspaceGesture;
    this.workspaceGesture = null;
    if (!gesture) {
      return;
    }

    const shouldCommit =
      event.phase === "end" &&
      gesture.toWorkspace !== null &&
      (Math.abs(
        event.totalY * this.workspaceGestureSpeed.workspaceSwitchFactor,
      ) >=
        gesture.distance * WORKSPACE_GESTURE_THRESHOLD_RATIO ||
        Math.abs(
          event.velocityY *
            this.workspaceGestureSpeed.workspaceSwitchVelocityFactor,
        ) >= WORKSPACE_GESTURE_VELOCITY_THRESHOLD);

    if (shouldCommit && gesture.toWorkspace) {
      this.registry.activeWorkspaceByMonitor.set(
        gesture.monitor,
        gesture.currentIndex + gesture.direction,
      );
      this.registry.currentMonitor = gesture.monitor;
      gesture.fromWorkspace.slide({
        fromOffsetY: gesture.fromOffsetY,
        toOffsetY: -gesture.direction * gesture.distance,
        fromOpacity: gesture.fromOpacity,
        toOpacity: 0,
        visibleAfter: false,
      });
      gesture.toWorkspace.slide({
        fromOffsetY: gesture.toOffsetY,
        toOffsetY: 0,
        fromOpacity: gesture.toOpacity,
        toOpacity: 1,
        visibleAfter: true,
      });
      this.navigation.focusAfterSwitch(
        gesture.fromWorkspace,
        gesture.toWorkspace,
      );
      this.registry.raiseFloats(gesture.fromWorkspace);
      this.registry.raiseFloats(gesture.toWorkspace);
      return;
    }

    gesture.fromWorkspace.slide({
      fromOffsetY: gesture.fromOffsetY,
      toOffsetY: 0,
      fromOpacity: gesture.fromOpacity,
      toOpacity: 1,
      visibleAfter: true,
    });
    if (gesture.toWorkspace) {
      gesture.toWorkspace.slide({
        fromOffsetY: gesture.toOffsetY,
        toOffsetY: gesture.direction * gesture.distance,
        fromOpacity: gesture.toOpacity,
        toOpacity: 0,
        visibleAfter: false,
      });
    }
    this.registry.raiseFloats(gesture.fromWorkspace);
  }
}
