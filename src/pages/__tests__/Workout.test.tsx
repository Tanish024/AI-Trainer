// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Workout from "@/pages/Workout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const {
  mockSpeak,
  mockStopAll,
  mockToastSuccess,
  mockToastError,
  mockDetectPose,
  mockGetSession,
  mockInsert,
} = vi.hoisted(() => ({
  mockSpeak: vi.fn(),
  mockStopAll: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
  mockDetectPose: vi.fn(async () => null),
  mockGetSession: vi.fn(async (): Promise<{ data: { session: { user: { id: string } } | null } }> => ({
    data: { session: null },
  })),
  mockInsert: vi.fn(async (): Promise<{ error: null | { message: string } }> => ({
    error: null,
  })),
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({ exerciseId: "squat" }),
  useNavigate: () => vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
    info: vi.fn(),
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: mockGetSession,
    },
    from: vi.fn(() => ({
      insert: mockInsert,
    })),
  },
}));

vi.mock("@/hooks/usePoseDetection", () => ({
  usePoseDetection: () => ({
    detectPose: mockDetectPose,
    isLoading: false,
    error: null,
  }),
}));

vi.mock("@/hooks/useVoiceCoach", () => ({
  useVoiceCoach: () => ({
    isSupported: true,
    isMuted: false,
    setIsMuted: vi.fn(),
    toggleMute: vi.fn(),
    isSpeaking: false,
    rate: 1.05,
    lastSpokenCue: null,
    speak: mockSpeak,
    processFrameFeedback: vi.fn(),
    stopAll: mockStopAll,
  }),
}));

vi.mock("@/components/poseMatch/IdealPoseCanvas", () => ({
  IdealPoseCanvas: () => createElement("div", { "data-testid": "ideal-pose-canvas" }),
}));

vi.mock("@/components/poseMatch/YouTubePlayer", () => ({
  YouTubePlayer: () => createElement("div", { "data-testid": "youtube-player" }),
}));

vi.mock("@/components/poseMatch/AccuracyMeter", () => ({
  AccuracyMeter: () => createElement("div", { "data-testid": "accuracy-meter" }),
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

describe("Workout camera permission & startWorkout gating", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => undefined);
    const mock2dContext = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      ((contextId: string) =>
        contextId === "2d"
          ? mock2dContext
          : null) as typeof HTMLCanvasElement.prototype.getContext
    );
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("aborts cleanly when camera permission fails and keeps Start Workout inactive", { timeout: 15000 }, async () => {
    const getUserMediaMock = vi
      .fn()
      .mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    await act(async () => {
      root.render(createElement(Workout));
    });

    const enableBtn = findButton(container, "Enable Camera");
    await act(async () => {
      enableBtn.click();
      await Promise.resolve();
    });

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith(
      "Could not access camera. Please check permissions."
    );
    expect(mockToastSuccess).not.toHaveBeenCalledWith(
      "Workout started! Watch your form feedback"
    );
    expect(mockSpeak).not.toHaveBeenCalled();

    const startBtn = findButton(container, "Start Workout");
    expect(startBtn.disabled).toBe(true);
    expect(container.textContent).not.toContain("Stop Workout");
  });

  it("starts workout once when camera resolves and prevents duplicate double-start", { timeout: 15000 }, async () => {
    const mockTrack = { stop: vi.fn() };
    const mockStream = {
      getTracks: () => [mockTrack],
    } as unknown as MediaStream;

    const getUserMediaMock = vi.fn().mockResolvedValue(mockStream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    await act(async () => {
      root.render(createElement(Workout));
    });

    const enableBtn = findButton(container, "Enable Camera");
    await act(async () => {
      enableBtn.click();
      await Promise.resolve();
    });

    const videoEl = container.querySelector("video");
    expect(videoEl).not.toBeNull();
    if (!videoEl) return;

    Object.defineProperty(videoEl, "videoWidth", { value: 640, configurable: true });
    Object.defineProperty(videoEl, "videoHeight", { value: 480, configurable: true });

    await act(async () => {
      videoEl.dispatchEvent(new Event("loadedmetadata"));
    });

    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Camera ready! Position yourself in frame"
    );

    const startBtn = findButton(container, "Start Workout");
    expect(startBtn.disabled).toBe(false);

    await act(async () => {
      startBtn.click();
      startBtn.click();
      await Promise.resolve();
    });

    expect(mockSpeak).toHaveBeenCalledTimes(1);
    expect(mockSpeak).toHaveBeenCalledWith(
      "Workout started. Position yourself in frame.",
      { priority: "high", force: true }
    );
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Workout started! Watch your form feedback"
    );
    expect(container.textContent).toContain("Stop Workout");
  });

  it("submits completed status and session metadata on stopWorkout for authenticated users", { timeout: 15000 }, async () => {
    const mockTrack = { stop: vi.fn() };
    const mockStream = {
      getTracks: () => [mockTrack],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(mockStream) },
    });
    mockGetSession.mockResolvedValueOnce({
      data: { session: { user: { id: "user-abc" } } },
    });
    mockInsert.mockResolvedValueOnce({ error: null });

    await act(async () => {
      root.render(createElement(Workout));
    });

    await act(async () => {
      findButton(container, "Enable Camera").click();
      await Promise.resolve();
    });

    const videoEl = container.querySelector("video")!;
    Object.defineProperty(videoEl, "videoWidth", { value: 640, configurable: true });
    Object.defineProperty(videoEl, "videoHeight", { value: 480, configurable: true });
    await act(async () => {
      videoEl.dispatchEvent(new Event("loadedmetadata"));
    });

    await act(async () => {
      findButton(container, "Start Workout").click();
      await Promise.resolve();
    });

    await act(async () => {
      findButton(container, "Stop Workout").click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-abc",
        exercise_name: "Squats",
        status: "completed",
        total_exercises: 1,
        reps_completed: 0,
        total_reps: 0,
        average_form_score: 0,
        started_at: expect.any(String),
        completed_at: expect.any(String),
        ended_at: expect.any(String),
      })
    );
  });
});
