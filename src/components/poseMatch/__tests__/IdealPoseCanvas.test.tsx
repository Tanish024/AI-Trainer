// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IdealPoseCanvas,
  type IdealExerciseType,
} from "@/components/poseMatch/IdealPoseCanvas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createMock2DContext() {
  const gradient = { addColorStop: vi.fn() };
  return {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn(() => ({ width: 50 })),
    fillText: vi.fn(),
    quadraticCurveTo: vi.fn(),
  };
}

describe("IdealPoseCanvas", () => {
  let rafCallbacks: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;
  let cancelRafSpy: ReturnType<typeof vi.fn<(id: number) => void>>;
  let getContextSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    rafCallbacks = [];
    nextRafId = 1;

    globalThis.ResizeObserver = class MockResizeObserver {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    } as unknown as typeof ResizeObserver;

    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafCallbacks.push({ id, cb });
      return id;
    });

    cancelRafSpy = vi.fn<(id: number) => void>((id: number) => {
      rafCallbacks = rafCallbacks.filter((entry) => entry.id !== id);
    });
    window.cancelAnimationFrame = cancelRafSpy;
    globalThis.cancelAnimationFrame = cancelRafSpy;
    globalThis.requestAnimationFrame = window.requestAnimationFrame;

    getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(((contextId: string) =>
        contextId === "2d" ? createMock2DContext() : null) as unknown as typeof HTMLCanvasElement.prototype.getContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const exercises: IdealExerciseType[] = [
    "plank",
    "squat",
    "pushup",
    "lunge",
    "jumping-jack",
  ];

  it.each(exercises)("renders and animates %s without crashing", (exercise) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root: Root | null = null;

    act(() => {
      root = createRoot(container);
      root.render(
        createElement(IdealPoseCanvas, {
          exercise,
          userPhase: "bottom",
          isPlaying: true,
          showTargetAngles: true,
        })
      );
    });

    const canvas = container.querySelector("canvas");
    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute("aria-label")).toBe(
      `Ideal form animation for ${exercise}`
    );
    expect(rafCallbacks.length).toBeGreaterThan(0);

    // Run one scheduled animation frame to verify full drawing pipeline
    const firstFrame = rafCallbacks.shift();
    expect(firstFrame).toBeDefined();
    act(() => {
      firstFrame?.cb(1000);
    });
    expect(getContextSpy).toHaveBeenCalledWith("2d");

    act(() => {
      root?.unmount();
    });
    container.remove();
  });

  it("cancels scheduled requestAnimationFrame on unmount", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    let root: Root | null = null;

    act(() => {
      root = createRoot(container);
      root.render(createElement(IdealPoseCanvas, { exercise: "squat" }));
    });

    expect(rafCallbacks).toHaveLength(1);
    const scheduledId = rafCallbacks[0].id;

    act(() => {
      root?.unmount();
    });
    expect(cancelRafSpy).toHaveBeenCalledWith(scheduledId);
    container.remove();
  });
});
