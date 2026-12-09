// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVoiceCoach, type UseVoiceCoachReturn } from "@/hooks/useVoiceCoach";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class MockSpeechSynthesisUtterance {
  text: string;
  rate = 1;
  pitch = 1;
  volume = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function mountUseVoiceCoach() {
  let latest: UseVoiceCoachReturn | null = null;
  function Harness() {
    latest = useVoiceCoach();
    return null;
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  let root: Root | null = null;

  act(() => {
    root = createRoot(container);
    root.render(createElement(Harness));
  });

  return {
    get hook(): UseVoiceCoachReturn {
      if (!latest) throw new Error("Hook did not mount");
      return latest;
    },
    unmount() {
      act(() => {
        root?.unmount();
      });
      container.remove();
    },
  };
}

describe("useVoiceCoach", () => {
  const spokenTexts: string[] = [];
  const utterances: MockSpeechSynthesisUtterance[] = [];
  let cancelSpy: ReturnType<typeof vi.fn<() => void>>;
  let speakSpy: ReturnType<typeof vi.fn<(u: MockSpeechSynthesisUtterance) => void>>;
  let synthMock: {
    speaking: boolean;
    pending: boolean;
    getVoices: () => SpeechSynthesisVoice[];
    speak: (u: MockSpeechSynthesisUtterance) => void;
    cancel: () => void;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    spokenTexts.length = 0;
    utterances.length = 0;

    cancelSpy = vi.fn<() => void>(() => {
      synthMock.speaking = false;
      synthMock.pending = false;
    });

    speakSpy = vi.fn<(u: MockSpeechSynthesisUtterance) => void>((u) => {
      spokenTexts.push(u.text);
      utterances.push(u);
      // Simulate speech completing asynchronously or manually via u.onend()
      synthMock.speaking = false;
      u.onend?.();
    });

    synthMock = {
      speaking: false,
      pending: false,
      getVoices: () => [],
      speak: speakSpy,
      cancel: cancelSpy,
    };

    Object.defineProperty(window, "speechSynthesis", {
      value: synthMock,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "SpeechSynthesisUtterance", {
      value: MockSpeechSynthesisUtterance,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { speechSynthesis?: unknown }).speechSynthesis;
    delete (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
  });

  it("reports unsupported cleanly when speechSynthesis is missing", () => {
    delete (window as { speechSynthesis?: unknown }).speechSynthesis;
    const mounted = mountUseVoiceCoach();
    expect(mounted.hook.isSupported).toBe(false);
    expect(mounted.hook.speak("Straighten your back")).toBe(false);
    mounted.unmount();
  });

  it("toggles mute, cancels active speech, and blocks speaking while muted", () => {
    const mounted = mountUseVoiceCoach();
    expect(mounted.hook.isSupported).toBe(true);
    expect(mounted.hook.isMuted).toBe(false);

    act(() => {
      mounted.hook.toggleMute();
    });
    expect(mounted.hook.isMuted).toBe(true);
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    let spoke = false;
    act(() => {
      spoke = mounted.hook.speak("Lower your hips", { force: true });
    });
    expect(spoke).toBe(false);
    expect(speakSpy).not.toHaveBeenCalled();

    act(() => {
      mounted.hook.toggleMute();
    });
    expect(mounted.hook.isMuted).toBe(false);

    act(() => {
      spoke = mounted.hook.speak("Lower your hips", { force: true });
    });
    expect(spoke).toBe(true);
    expect(spokenTexts).toEqual(["Lower your hips"]);

    mounted.unmount();
  });

  it("requires cue persistence across frames before speaking and enforces cooldowns", () => {
    const mounted = mountUseVoiceCoach();

    // 11 noisy frames within < 500ms should not trigger speech (threshold is 12 frames)
    act(() => {
      for (let i = 0; i < 11; i++) {
        vi.advanceTimersByTime(16);
        mounted.hook.processFrameFeedback({
          isActive: true,
          phase: "holding",
          repCount: 0,
          overallScore: 65,
          primaryCue: "Lower your hips",
        });
      }
    });
    expect(speakSpy).not.toHaveBeenCalled();

    // 12th frame triggers the correction
    act(() => {
      vi.advanceTimersByTime(16);
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "holding",
        repCount: 0,
        overallScore: 65,
        primaryCue: "Lower your hips",
      });
    });
    expect(spokenTexts).toEqual(["Lower your hips"]);

    // Switching to another cue within 3500ms global cooldown is suppressed
    act(() => {
      for (let i = 0; i < 15; i++) {
        vi.advanceTimersByTime(50);
        mounted.hook.processFrameFeedback({
          isActive: true,
          phase: "holding",
          repCount: 0,
          overallScore: 60,
          primaryCue: "Straighten your knees",
        });
      }
    });
    expect(spokenTexts).toEqual(["Lower your hips"]);

    // After 3500ms global cooldown elapses, the new persistent cue is spoken
    act(() => {
      vi.advanceTimersByTime(3600);
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "holding",
        repCount: 0,
        overallScore: 60,
        primaryCue: "Straighten your knees",
      });
    });
    expect(spokenTexts).toEqual(["Lower your hips", "Straighten your knees"]);

    mounted.unmount();
  });

  it("interrupts active speech for high-priority rep announcements", () => {
    const mounted = mountUseVoiceCoach();

    // Advance past initial timestamp 0 and push reps 1..5
    act(() => {
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "ascending",
        repCount: 1,
        overallScore: 75,
      });
    });
    expect(cancelSpy).toHaveBeenCalled();
    expect(spokenTexts[0]).toBe("1");

    act(() => {
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "ascending",
        repCount: 5,
        overallScore: 90,
      });
    });
    expect(spokenTexts[1]).toBe("Rep 5, great form!");

    mounted.unmount();
  });

  it("cancels speechSynthesis on unmount", () => {
    const mounted = mountUseVoiceCoach();
    cancelSpy.mockClear();

    mounted.unmount();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it("gates overlapping normal speech until async onend fires", () => {
    speakSpy.mockImplementation((u) => {
      spokenTexts.push(u.text);
      utterances.push(u);
      synthMock.speaking = true;
    });

    const mounted = mountUseVoiceCoach();

    let firstSpoke = false;
    act(() => {
      firstSpoke = mounted.hook.speak("Lower your hips", { priority: "normal" });
    });
    expect(firstSpoke).toBe(true);
    expect(mounted.hook.isSpeaking).toBe(true);

    // Even after cooldown elapses, another normal cue is blocked while speech is still active
    let blockedSpoke = true;
    act(() => {
      vi.advanceTimersByTime(4000);
      blockedSpoke = mounted.hook.speak("Keep chest lifted", { priority: "normal" });
    });
    expect(blockedSpoke).toBe(false);
    expect(spokenTexts).toEqual(["Lower your hips"]);

    // Once async onend completes, normal speech can run again
    act(() => {
      synthMock.speaking = false;
      utterances[0]?.onend?.();
    });
    expect(mounted.hook.isSpeaking).toBe(false);

    let nextSpoke = false;
    act(() => {
      nextSpoke = mounted.hook.speak("Keep chest lifted", { priority: "normal" });
    });
    expect(nextSpoke).toBe(true);
    expect(spokenTexts).toEqual(["Lower your hips", "Keep chest lifted"]);

    mounted.unmount();
  });

  it("announces plank 10s hold milestones without duplicating intermediate seconds", () => {
    const mounted = mountUseVoiceCoach();

    act(() => {
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "holding",
        repCount: 0,
        overallScore: 90,
        holdSeconds: 9,
      });
    });
    expect(spokenTexts).toEqual([]);

    act(() => {
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "holding",
        repCount: 0,
        overallScore: 90,
        holdSeconds: 10,
      });
    });
    expect(spokenTexts).toEqual(["10 seconds, hold steady"]);

    // Intermediate seconds within the same 10s bucket should not re-trigger
    act(() => {
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "holding",
        repCount: 0,
        overallScore: 90,
        holdSeconds: 15,
      });
    });
    expect(spokenTexts).toEqual(["10 seconds, hold steady"]);

    act(() => {
      mounted.hook.processFrameFeedback({
        isActive: true,
        phase: "holding",
        repCount: 0,
        overallScore: 92,
        holdSeconds: 20,
      });
    });
    expect(spokenTexts).toEqual(["10 seconds, hold steady", "20 seconds, hold steady"]);

    mounted.unmount();
  });
});
