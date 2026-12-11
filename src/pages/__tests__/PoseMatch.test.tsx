// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PoseMatch from "@/pages/PoseMatch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockToastSuccess,
  mockToastError,
  mockStartConcurrentProcessing,
  mockStopConcurrentProcessing,
  mockResetConcurrentProcessor,
  mockConcurrentState,
  mockEngineOutput,
  mockUpdateEngine,
  mockResetEngine,
  mockDetectPose,
  mockSetTargetFPS,
  mockCaptureTrainerPose,
  mockNavigate,
} = vi.hoisted(() => ({
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
  mockStartConcurrentProcessing: vi.fn(),
  mockStopConcurrentProcessing: vi.fn(),
  mockResetConcurrentProcessor: vi.fn(),
  mockConcurrentState: {
    trainerPose: null,
    userPose: null,
    accuracy: { overall: 0, upperBody: 0, lowerBody: 0, core: 0 },
    isProcessingTrainer: false,
    isProcessingUser: false,
    frameRateTrainer: 0,
    frameRateUser: 0,
    syncStatus: "waiting",
    landmarkComparison: null,
    realTimeFeedback: {
      overallAccuracy: 0,
      poseSimilarityScore: 0,
      jointAccuracies: {},
      feedbackMessages: [],
    },
    error: null,
  },
  mockEngineOutput: {
    repCount: 0,
    isInPosition: false,
    phase: "up",
    holdTimeMs: 0,
    fatigueLevel: 0,
    severity: null,
    suggestions: [],
  },
  mockUpdateEngine: vi.fn(),
  mockResetEngine: vi.fn(),
  mockDetectPose: vi.fn(async () => null),
  mockSetTargetFPS: vi.fn(),
  mockCaptureTrainerPose: vi.fn(async () => null),
  mockNavigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
    info: vi.fn(),
  },
}));

vi.mock("@/hooks/usePoseDetection", () => ({
  usePoseDetection: () => ({
    detectPose: mockDetectPose,
    isLoading: false,
    error: null,
    setTargetFPS: mockSetTargetFPS,
  }),
}));

vi.mock("@/hooks/usePoseEngine", () => ({
  usePoseEngine: () => ({
    output: mockEngineOutput,
    update: mockUpdateEngine,
    reset: mockResetEngine,
  }),
}));

vi.mock("@/hooks/useYouTubePoseTracking", () => ({
  useYouTubePoseTracking: () => ({
    captureTrainerPose: mockCaptureTrainerPose,
    isCapturing: false,
    captureError: null,
  }),
}));

vi.mock("@/hooks/useConcurrentPoseProcessor", () => ({
  useConcurrentPoseProcessor: () => ({
    state: mockConcurrentState,
    startConcurrentProcessing: mockStartConcurrentProcessing,
    stopConcurrentProcessing: mockStopConcurrentProcessing,
    reset: mockResetConcurrentProcessor,
  }),
}));

vi.mock("@/components/poseMatch/YouTubePlayer", () => ({
  YouTubePlayer: () => createElement("div", { "data-testid": "youtube-player" }),
}));

vi.mock("@/components/poseMatch/ConcurrentWebcamFeed", () => ({
  ConcurrentWebcamFeed: () =>
    createElement("div", { "data-testid": "concurrent-webcam-feed" }),
}));

vi.mock("@/components/poseMatch/AccuracyMeter", () => ({
  AccuracyMeter: () => createElement("div", { "data-testid": "accuracy-meter" }),
}));

vi.mock("@/components/poseMatch/MetricsPanel", () => ({
  MetricsPanel: () => createElement("div", { "data-testid": "metrics-panel" }),
}));

vi.mock("@/components/poseMatch/TrainerImageUpload", () => ({
  TrainerImageUpload: () => createElement("div", { "data-testid": "trainer-image-upload" }),
}));

vi.mock("@/components/poseMatch/EnhancedOutputSystem", () => ({
  EnhancedOutputSystem: () =>
    createElement("div", { "data-testid": "enhanced-output-system" }),
}));

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll("button")).find((btn) =>
    btn.textContent?.includes(label)
  );
  if (!match) {
    throw new Error(`Button containing "${label}" not found`);
  }
  return match;
}

describe("PoseMatch trainer capture stream lifecycle", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("stops all captured tracks if vid.play() rejects", { timeout: 15000 }, async () => {
    const trackStopMock = vi.fn();
    const audioStopMock = vi.fn();
    const videoTrack = new EventTarget() as MediaStreamTrack & {
      stop: () => void;
    };
    videoTrack.stop = trackStopMock;

    const audioTrack = new EventTarget() as MediaStreamTrack & {
      stop: () => void;
    };
    audioTrack.stop = audioStopMock;

    const mockStream = {
      getTracks: () => [videoTrack, audioTrack],
      getVideoTracks: () => [videoTrack],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getDisplayMedia: vi.fn().mockResolvedValue(mockStream),
      },
    });

    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(
      new Error("Playback interrupted")
    );

    await act(async () => {
      root.render(createElement(PoseMatch));
    });

    const startCaptureBtn = findButton(container, "Start Live Trainer Capture");
    await act(async () => {
      startCaptureBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(trackStopMock).toHaveBeenCalledTimes(1);
    expect(audioStopMock).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith("Unable to start trainer capture");
    expect(container.textContent).toContain("Start Live Trainer Capture");
    expect(container.textContent).not.toContain("Stop Trainer Capture");
  });

  it("resets trainer capture state when the browser ends the screen-share track", { timeout: 15000 }, async () => {
    const trackStopMock = vi.fn();
    const videoTrack = new EventTarget() as MediaStreamTrack & {
      stop: () => void;
    };
    videoTrack.stop = trackStopMock;

    const mockStream = {
      getTracks: () => [videoTrack],
      getVideoTracks: () => [videoTrack],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getDisplayMedia: vi.fn().mockResolvedValue(mockStream),
      },
    });

    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    await act(async () => {
      root.render(createElement(PoseMatch));
    });

    const startCaptureBtn = findButton(container, "Start Live Trainer Capture");
    await act(async () => {
      startCaptureBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Stop Trainer Capture");
    expect(mockStartConcurrentProcessing).toHaveBeenCalledTimes(1);

    await act(async () => {
      videoTrack.dispatchEvent(new Event("ended"));
    });

    expect(trackStopMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Start Live Trainer Capture");
    expect(container.textContent).not.toContain("Stop Trainer Capture");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(mockStopConcurrentProcessing).toHaveBeenCalledTimes(1);
    expect(mockStartConcurrentProcessing).toHaveBeenLastCalledWith(null, null);
  });
});
