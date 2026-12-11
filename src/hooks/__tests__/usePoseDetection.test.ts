// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePoseDetection } from "@/hooks/usePoseDetection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockForVisionTasks,
  mockCreateFromOptions,
  mockDetectForVideo,
  mockSetOptions,
  mockClose,
  mockTfReady,
  mockTfSetBackend,
  mockTfGetBackend,
  mockEstimatePoses,
  mockDispose,
  mockCreateDetector,
} = vi.hoisted(() => ({
  mockForVisionTasks: vi.fn(),
  mockCreateFromOptions: vi.fn(),
  mockDetectForVideo: vi.fn(),
  mockSetOptions: vi.fn(async () => undefined),
  mockClose: vi.fn(),
  mockTfReady: vi.fn(async () => undefined),
  mockTfSetBackend: vi.fn(async () => undefined),
  mockTfGetBackend: vi.fn(() => "webgl"),
  mockEstimatePoses: vi.fn(),
  mockDispose: vi.fn(),
  mockCreateDetector: vi.fn(),
}));

vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: {
    forVisionTasks: mockForVisionTasks,
  },
  PoseLandmarker: {
    createFromOptions: mockCreateFromOptions,
  },
}));

vi.mock("@tensorflow/tfjs-backend-webgl", () => ({}));
vi.mock("@tensorflow/tfjs-backend-cpu", () => ({}));

vi.mock("@tensorflow/tfjs", () => ({
  setBackend: mockTfSetBackend,
  ready: mockTfReady,
  getBackend: mockTfGetBackend,
}));

vi.mock("@tensorflow-models/pose-detection", () => ({
  SupportedModels: { MoveNet: "MoveNet" },
  movenet: { modelType: { SINGLEPOSE_THUNDER: "SINGLEPOSE_THUNDER" } },
  createDetector: mockCreateDetector,
}));

type HookSnapshot = ReturnType<typeof usePoseDetection>;

function makeMediaPipeLandmarks() {
  return Array.from({ length: 33 }, (_, i) => ({
    x: Number(((i + 1) * 0.02).toFixed(3)),
    y: Number(((i + 1) * 0.015).toFixed(3)),
    visibility: 0.9,
  }));
}

function makeMockVideo(readyState = 4, videoWidth = 640, videoHeight = 480): HTMLVideoElement {
  const video = document.createElement("video");
  Object.defineProperties(video, {
    readyState: { value: readyState, configurable: true },
    videoWidth: { value: videoWidth, configurable: true },
    videoHeight: { value: videoHeight, configurable: true },
  });
  return video;
}

describe("usePoseDetection", () => {
  let container: HTMLDivElement;
  let root: Root;
  let latest: HookSnapshot | null = null;

  function Harness() {
    latest = usePoseDetection();
    return createElement("div");
  }

  async function mountHook() {
    await act(async () => {
      root.render(createElement(Harness));
      await Promise.resolve();
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    latest = null;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    mockForVisionTasks.mockResolvedValue({ wasmLoaderPath: "/wasm" });
    mockCreateFromOptions.mockResolvedValue({
      setOptions: mockSetOptions,
      detectForVideo: mockDetectForVideo,
      detect: vi.fn(),
      close: mockClose,
    });
    mockCreateDetector.mockResolvedValue({
      estimatePoses: mockEstimatePoses,
      dispose: mockDispose,
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("retries CPU delegate when GPU delegate fails and closes landmarker on unmount", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockCreateFromOptions
      .mockRejectedValueOnce(new Error("GPU unavailable"))
      .mockResolvedValueOnce({
        setOptions: mockSetOptions,
        detectForVideo: mockDetectForVideo,
        detect: vi.fn(),
        close: mockClose,
      });

    await mountHook();

    expect(warnSpy).toHaveBeenCalled();
    expect(mockCreateFromOptions).toHaveBeenCalledTimes(2);
    expect(latest?.isLoading).toBe(false);
    expect(latest?.isReady).toBe(true);
    expect(latest?.error).toBeNull();

    await act(async () => {
      root.unmount();
    });
    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it("maps 33 MediaPipe landmarks to 17 keypoints and guards unready video / monotonic timestamps", async () => {
    const perfSpy = vi.spyOn(performance, "now").mockReturnValue(100);
    mockDetectForVideo.mockReturnValue({
      landmarks: [makeMediaPipeLandmarks()],
    });

    await mountHook();
    expect(latest?.isReady).toBe(true);

    const unreadyVideo = makeMockVideo(1, 0, 0);
    const skipped = await latest!.detectPose(unreadyVideo, { forceDetection: true });
    expect(skipped).toBeNull();
    expect(mockDetectForVideo).not.toHaveBeenCalled();

    const readyVideo = makeMockVideo(4, 640, 480);
    const firstPose = await latest!.detectPose(readyVideo, { forceDetection: true });
    expect(firstPose?.keypoints).toHaveLength(17);
    expect(firstPose?.keypoints[0].name).toBe("nose");
    expect(firstPose?.keypoints[5].name).toBe("leftShoulder");
    expect(mockDetectForVideo).toHaveBeenNthCalledWith(1, readyVideo, 100);

    // Same performance.now() timestamp must still advance monotonically (+1ms)
    perfSpy.mockReturnValue(100);
    await latest!.detectPose(readyVideo, { forceDetection: true });
    expect(mockDetectForVideo).toHaveBeenNthCalledWith(2, readyVideo, 101);
  });

  it("falls back to MoveNet, normalizes pixel coordinates, and disposes detector on unmount", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockForVisionTasks.mockRejectedValue(new Error("WASM load error"));
    mockEstimatePoses.mockResolvedValue([
      {
        keypoints: [
          { x: 320, y: 120, score: 0.9, name: "nose" },
          { x: 160, y: 240, score: 0.85, name: "leftShoulder" },
        ],
        score: 0.88,
      },
    ]);

    await mountHook();
    expect(errSpy).toHaveBeenCalled();
    expect(latest?.isReady).toBe(true);

    const video = makeMockVideo(4, 640, 480);
    const pose = await latest!.detectPose(video, { forceDetection: true });
    expect(pose?.keypoints[0].x).toBeCloseTo(0.5, 4);
    expect(pose?.keypoints[0].y).toBeCloseTo(0.25, 4);
    expect(pose?.keypoints[1].x).toBeCloseTo(0.25, 4);
    expect(pose?.keypoints[1].y).toBeCloseTo(0.5, 4);

    await act(async () => {
      root.unmount();
    });
    expect(mockDispose).toHaveBeenCalledTimes(1);
  });
});
