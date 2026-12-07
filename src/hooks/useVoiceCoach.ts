import { useCallback, useEffect, useRef, useState } from "react";

export type SpeechPriority = "high" | "normal";

export interface SpeakOptions {
  priority?: SpeechPriority;
  force?: boolean;
}

export interface ProcessFrameFeedbackParams {
  isActive: boolean;
  phase: string;
  repCount: number;
  overallScore: number;
  primaryCue?: string | null;
  holdSeconds?: number;
}

export interface UseVoiceCoachOptions {
  initialMuted?: boolean;
  rate?: number;
}

export interface UseVoiceCoachReturn {
  isSupported: boolean;
  isMuted: boolean;
  setIsMuted: (muted: boolean | ((prev: boolean) => boolean)) => void;
  toggleMute: () => void;
  isSpeaking: boolean;
  rate: number;
  setRate: (rate: number) => void;
  lastSpokenCue: string | null;
  speak: (text: string, options?: SpeakOptions) => boolean;
  processFrameFeedback: (params: ProcessFrameFeedbackParams) => void;
  stopAll: () => void;
}

const DEFAULT_RATE = 1.05;
const GLOBAL_NORMAL_COOLDOWN_MS = 3500;
const PER_CUE_COOLDOWN_MS = 6000;
const POSITIVE_COOLDOWN_MS = 12000;
const PERSISTENCE_FRAMES = 12;
const PERSISTENCE_MS = 500;
const GOOD_FORM_SUSTAIN_MS = 1500;

const POSITIVE_PHRASES = [
  "Good form",
  "Keep it steady",
  "Nice control",
  "Great posture",
] as const;

function checkSpeechSupport(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

function selectPreferredVoice(synth: SpeechSynthesis): SpeechSynthesisVoice | null {
  try {
    const voices = synth.getVoices();
    if (!voices.length) return null;
    return (
      voices.find((v) => v.lang.toLowerCase() === "en-us" && v.localService) ||
      voices.find((v) => v.lang.toLowerCase().startsWith("en-")) ||
      voices[0] ||
      null
    );
  } catch {
    return null;
  }
}

export function useVoiceCoach(options: UseVoiceCoachOptions = {}): UseVoiceCoachReturn {
  const isSupported = checkSpeechSupport();

  const [isMuted, setIsMutedState] = useState<boolean>(options.initialMuted ?? false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [rate, setRateState] = useState<number>(options.rate ?? DEFAULT_RATE);
  const [lastSpokenCue, setLastSpokenCue] = useState<string | null>(null);

  const isMutedRef = useRef<boolean>(options.initialMuted ?? false);
  const isSpeakingRef = useRef<boolean>(false);
  const rateRef = useRef<number>(options.rate ?? DEFAULT_RATE);
  const utteranceIdRef = useRef<number>(0);

  // Cooldown & anti-spam tracking
  const lastNormalSpokenAtRef = useRef<number>(0);
  const perCueLastSpokenRef = useRef<Map<string, number>>(new Map());
  const lastPositiveAtRef = useRef<number>(0);
  const positivePhraseIndexRef = useRef<number>(0);

  // Frame-level persistence & milestone tracking
  const cueStreakRef = useRef<{ cue: string | null; count: number; firstSeenAt: number }>({
    cue: null,
    count: 0,
    firstSeenAt: 0,
  });
  const lastRepCountRef = useRef<number>(0);
  const lastHoldMilestoneRef = useRef<number>(0);
  const goodFormStartMsRef = useRef<number | null>(null);

  const resetTrackingRefs = useCallback(() => {
    cueStreakRef.current = { cue: null, count: 0, firstSeenAt: 0 };
    lastRepCountRef.current = 0;
    lastHoldMilestoneRef.current = 0;
    goodFormStartMsRef.current = null;
  }, []);

  const cancelSynthesis = useCallback(() => {
    utteranceIdRef.current += 1;
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    if (!isSupported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors on unsupported/locked states
    }
  }, [isSupported]);

  const stopAll = useCallback(() => {
    cancelSynthesis();
    resetTrackingRefs();
  }, [cancelSynthesis, resetTrackingRefs]);

  const setIsMuted = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof value === "function" ? value(isMutedRef.current) : value;
      isMutedRef.current = next;
      setIsMutedState(next);
      if (next) {
        cancelSynthesis();
      }
    },
    [cancelSynthesis]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, [setIsMuted]);

  const setRate = useCallback((nextRate: number) => {
    const clamped = Math.max(0.5, Math.min(2, nextRate));
    rateRef.current = clamped;
    setRateState(clamped);
  }, []);

  const speak = useCallback(
    (text: string, speakOptions: SpeakOptions = {}): boolean => {
      const trimmed = text.trim();
      if (!trimmed || !isSupported || isMutedRef.current) {
        return false;
      }

      const priority: SpeechPriority = speakOptions.priority ?? "normal";
      const force = speakOptions.force ?? false;
      const now = Date.now();
      const normalizedKey = trimmed.toLowerCase();
      const synth = window.speechSynthesis;

      if (priority === "normal" && !force) {
        if (isSpeakingRef.current || synth.speaking || synth.pending) {
          return false;
        }
        if (now - lastNormalSpokenAtRef.current < GLOBAL_NORMAL_COOLDOWN_MS) {
          return false;
        }
        const lastForCue = perCueLastSpokenRef.current.get(normalizedKey) ?? 0;
        if (now - lastForCue < PER_CUE_COOLDOWN_MS) {
          return false;
        }
      }

      if (priority === "high" || force) {
        cancelSynthesis();
      }

      try {
        const utterance = new SpeechSynthesisUtterance(trimmed);
        utterance.rate = rateRef.current;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;

        const voice = selectPreferredVoice(synth);
        if (voice) {
          utterance.voice = voice;
        }

        const currentUtteranceId = ++utteranceIdRef.current;

        utterance.onstart = () => {
          if (utteranceIdRef.current !== currentUtteranceId) return;
          isSpeakingRef.current = true;
          setIsSpeaking(true);
        };

        utterance.onend = () => {
          if (utteranceIdRef.current !== currentUtteranceId) return;
          isSpeakingRef.current = false;
          setIsSpeaking(false);
        };

        utterance.onerror = () => {
          if (utteranceIdRef.current !== currentUtteranceId) return;
          isSpeakingRef.current = false;
          setIsSpeaking(false);
        };

        isSpeakingRef.current = true;
        setIsSpeaking(true);
        setLastSpokenCue(trimmed);

        perCueLastSpokenRef.current.set(normalizedKey, now);
        if (priority === "normal") {
          lastNormalSpokenAtRef.current = now;
        }

        synth.speak(utterance);
        return true;
      } catch {
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        return false;
      }
    },
    [cancelSynthesis, isSupported]
  );

  const processFrameFeedback = useCallback(
    (params: ProcessFrameFeedbackParams) => {
      const { isActive, phase, repCount, overallScore, primaryCue, holdSeconds } = params;

      if (!isActive) {
        cueStreakRef.current = { cue: null, count: 0, firstSeenAt: 0 };
        goodFormStartMsRef.current = null;
        return;
      }

      const now = Date.now();

      // Handle workout reset if repCount dropped back to 0
      if (repCount < lastRepCountRef.current) {
        lastRepCountRef.current = repCount;
      }

      // High-priority event 1: rep completion
      if (repCount > lastRepCountRef.current) {
        lastRepCountRef.current = repCount;
        const announcement =
          repCount % 5 === 0 && overallScore >= 80
            ? `Rep ${repCount}, great form!`
            : `${repCount}`;
        speak(announcement, { priority: "high" });
        return;
      }

      // High-priority event 2: plank hold milestones every 10 seconds
      if (typeof holdSeconds === "number") {
        if (holdSeconds < lastHoldMilestoneRef.current) {
          lastHoldMilestoneRef.current = 0;
        }
        if (phase === "holding") {
          const milestone = Math.floor(holdSeconds / 10) * 10;
          if (milestone >= 10 && milestone > lastHoldMilestoneRef.current) {
            lastHoldMilestoneRef.current = milestone;
            speak(`${milestone} seconds, hold steady`, { priority: "high" });
            return;
          }
        }
      }

      // Form correction persistence check
      const cue = primaryCue?.trim() || null;
      if (cue) {
        goodFormStartMsRef.current = null;

        if (cueStreakRef.current.cue === cue) {
          cueStreakRef.current.count += 1;
        } else {
          cueStreakRef.current = {
            cue,
            count: 1,
            firstSeenAt: now,
          };
        }

        const { count, firstSeenAt } = cueStreakRef.current;
        const persisted =
          count >= PERSISTENCE_FRAMES ||
          (count >= 4 && now - firstSeenAt >= PERSISTENCE_MS);

        if (persisted) {
          speak(cue, { priority: "normal" });
        }
        return;
      }

      // No active issue: reset cue streak and evaluate positive reinforcement
      cueStreakRef.current = { cue: null, count: 0, firstSeenAt: 0 };

      if (overallScore >= 85 && phase !== "idle") {
        if (goodFormStartMsRef.current === null) {
          goodFormStartMsRef.current = now;
        }
        const sustainedGoodForm = now - goodFormStartMsRef.current >= GOOD_FORM_SUSTAIN_MS;
        const offPositiveCooldown = now - lastPositiveAtRef.current >= POSITIVE_COOLDOWN_MS;

        if (sustainedGoodForm && offPositiveCooldown) {
          const phrase =
            POSITIVE_PHRASES[positivePhraseIndexRef.current % POSITIVE_PHRASES.length];
          if (speak(phrase, { priority: "normal" })) {
            lastPositiveAtRef.current = now;
            positivePhraseIndexRef.current += 1;
            goodFormStartMsRef.current = now;
          }
        }
      } else {
        goodFormStartMsRef.current = null;
      }
    },
    [speak]
  );

  // Cancel any active speech on unmount
  useEffect(() => {
    return () => {
      stopAll();
    };
  }, [stopAll]);

  return {
    isSupported,
    isMuted,
    setIsMuted,
    toggleMute,
    isSpeaking,
    rate,
    setRate,
    lastSpokenCue,
    speak,
    processFrameFeedback,
    stopAll,
  };
}
