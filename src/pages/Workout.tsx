import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CameraOff,
  CheckCircle,
  ExternalLink,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Info,
  PlayCircle,
  Repeat,
  Sparkles,
  StopCircle,
  Timer,
  Volume2,
  VolumeX,
  Youtube,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { motion, AnimatePresence } from "framer-motion";
import { YouTubePlayer } from "@/components/poseMatch/YouTubePlayer";
import { usePoseDetection } from "@/hooks/usePoseDetection";
import { usePoseEngine } from "@/hooks/usePoseEngine";
import { useVoiceCoach } from "@/hooks/useVoiceCoach";
import type { ExerciseType } from "@/analysis/poseEngine";
import type { Keypoint, Pose } from "@/types/pose";
import {
  ANGLE_TRIPLES,
  calculateJointAngles,
  drawJudgedSkeleton,
  drawSkeleton,
  mirrorPoseX,
  normalizePose,
} from "@/utils/poseUtils";
import { AccuracyMeter } from "@/components/poseMatch/AccuracyMeter";
import {
  IdealPoseCanvas,
  type IdealExerciseType,
} from "@/components/poseMatch/IdealPoseCanvas";
import {
  computeSegmentAccuracy,
  EXERCISE_ANGLES,
  type JointStatus,
  type SegmentScores,
} from "@/analysis/exerciseAngles";

interface FormFeedback {
  score: number; // 0-100
  message: string;
  severity: "excellent" | "good" | "warning" | "critical";
  issues: string[];
  suggestions: string[];
}

interface RepInfo {
  count: number;
  isInPosition: boolean;
  phase: string;
  holdTimeMs: number;
}

interface JointCorrection {
  joint: string;
  label: string;
  angle: number;
  target: number;
  diff: number;
  status: "warning" | "bad";
  cue?: string;
}

const EMPTY_ACCURACY: SegmentScores = {
  overall: 0,
  upperBody: 0,
  core: 0,
  lowerBody: 0,
  issues: [],
  jointStatuses: {},
};

const EXERCISE_NAMES: Record<string, string> = {
  plank: "Plank",
  squat: "Squats",
  pushup: "Push-ups",
  lunge: "Lunges",
  "jumping-jack": "Jumping Jacks",
};

const YOUTUBE_LINKS: Record<string, string> = {
  plank: "https://www.youtube.com/watch?v=pSHjTRCQxIw",
  squat: "https://www.youtube.com/watch?v=aclHkVaku9U",
  pushup: "https://www.youtube.com/watch?v=IODxDxX7oi4",
  lunge: "https://www.youtube.com/watch?v=QOVaHwm-Q6U",
  "jumping-jack": "https://www.youtube.com/watch?v=c4DAnQ6DtF8",
};

const EXERCISE_GATING: Record<
  string,
  { required: string[]; minConf: number; minBodyHeightRatio: number }
> = {
  plank: {
    required: [
      "leftShoulder",
      "rightShoulder",
      "leftHip",
      "rightHip",
      "leftKnee",
      "rightKnee",
    ],
    minConf: 0.65,
    minBodyHeightRatio: 0.35,
  },
  squat: {
    required: ["leftKnee", "rightKnee", "leftHip", "rightHip"],
    minConf: 0.7,
    minBodyHeightRatio: 0.5,
  },
  pushup: {
    required: ["leftElbow", "rightElbow", "leftHip", "rightHip"],
    minConf: 0.65,
    minBodyHeightRatio: 0.35,
  },
  lunge: {
    required: ["leftKnee", "rightKnee", "leftHip", "rightHip"],
    minConf: 0.7,
    minBodyHeightRatio: 0.5,
  },
  "jumping-jack": {
    required: ["leftShoulder", "rightShoulder", "leftKnee", "rightKnee"],
    minConf: 0.65,
    minBodyHeightRatio: 0.45,
  },
};

function formatJointLabel(joint: string): string {
  return joint
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

function getTopJointCorrections(
  jointStatuses: Record<string, JointStatus>
): JointCorrection[] {
  const rank: Record<"warning" | "bad", number> = { bad: 2, warning: 1 };
  return Object.entries(jointStatuses)
    .filter(
      (entry): entry is [string, JointStatus & { status: "warning" | "bad" }] =>
        entry[1].status === "warning" || entry[1].status === "bad"
    )
    .sort((a, b) => {
      const severityDiff = rank[b[1].status] - rank[a[1].status];
      if (severityDiff !== 0) return severityDiff;
      return b[1].diff - a[1].diff;
    })
    .slice(0, 3)
    .map(([joint, st]) => ({
      joint,
      label: formatJointLabel(joint),
      angle: st.angle,
      target: st.target,
      diff: st.diff,
      status: st.status,
      cue: st.cue,
    }));
}

function getPrimaryVoiceCue(seg: SegmentScores): string | null {
  if (seg.overall <= 0) return null;
  const top = getTopJointCorrections(seg.jointStatuses)[0];
  return top?.cue ?? seg.issues[0] ?? null;
}

function mapToEngineExercise(id?: string): ExerciseType {
  switch (id) {
    case "plank":
      return "plank";
    case "squat":
      return "squat";
    case "lunge":
      return "lunge";
    case "jumping-jack":
      return "jumping-jack";
    case "pushup":
    default:
      return "pushup";
  }
}

function mapToIdealExercise(id?: string): IdealExerciseType {
  switch (id) {
    case "plank":
    case "squat":
    case "pushup":
    case "lunge":
    case "jumping-jack":
      return id;
    default:
      return "plank";
  }
}

const Workout = () => {
  const { exerciseId } = useParams();
  const navigate = useNavigate();

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isMountedRef = useRef<boolean>(true);

  const [isActive, setIsActive] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [isMirrored, setIsMirrored] = useState(true);
  const [tutorialOpen, setTutorialOpen] = useState(false);

  const [feedback, setFeedback] = useState<FormFeedback>({
    score: 0,
    message: "Start workout to see feedback",
    severity: "good",
    issues: [],
    suggestions: [],
  });
  const [repInfo, setRepInfo] = useState<RepInfo>({
    count: 0,
    isInPosition: false,
    phase: "up",
    holdTimeMs: 0,
  });
  const [duration, setDuration] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [accuracy, setAccuracy] = useState<SegmentScores>(EMPTY_ACCURACY);

  // Refs prevent stale closures inside the requestAnimationFrame detection loop
  const isActiveRef = useRef<boolean>(false);
  const isStartingWorkoutRef = useRef<boolean>(false);
  const cameraStartPromiseRef = useRef<Promise<boolean> | null>(null);
  const isMirroredRef = useRef<boolean>(true);
  const latestAccuracyRef = useRef<SegmentScores>(EMPTY_ACCURACY);
  const allFormScoresRef = useRef<number[]>([]);
  const latestRepCountRef = useRef<number>(0);
  const activeFramesRef = useRef<number>(0);
  const sessionStartedAtRef = useRef<string | null>(null);
  const activationFramesNeeded = 8;

  isMirroredRef.current = isMirrored;

  const idealExercise = mapToIdealExercise(exerciseId);
  const engineExercise = mapToEngineExercise(exerciseId);

  const { detectPose, isLoading, error } = usePoseDetection();
  const engine = usePoseEngine(engineExercise);
  const voiceCoach = useVoiceCoach();

  const jointCorrections = useMemo(
    () => getTopJointCorrections(accuracy.jointStatuses),
    [accuracy.jointStatuses]
  );

  const validateExerciseFrame = (
    p: Pose,
    ex: string
  ): { ok: boolean; lowVisibility: boolean; issues: string[] } => {
    const cfg = EXERCISE_GATING[ex] || EXERCISE_GATING["plank"];
    const issues: string[] = [];
    const confGate = Math.max(0.5, cfg.minConf - 0.05);
    const video = videoRef.current;
    const vh = video?.videoHeight || 1;
    const yVals: number[] = [];

    if ((p.score ?? 1) < 0.5) {
      return {
        ok: false,
        lowVisibility: true,
        issues: ["Step back so full body is visible"],
      };
    }

    const visibleJoints = new Set<string>();
    for (const joint of cfg.required) {
      const triple = ANGLE_TRIPLES[joint];
      if (!triple) continue;
      const [i1, ip, i3] = triple;
      const kp1 = p.keypoints[i1];
      const kp2 = p.keypoints[ip];
      const kp3 = p.keypoints[i3];
      const minScore = Math.min(kp1?.score ?? 0, kp2?.score ?? 0, kp3?.score ?? 0);
      const avgConf =
        ((kp1?.score || 0) + (kp2?.score || 0) + (kp3?.score || 0)) / 3;
      if (minScore >= 0.5 || avgConf >= confGate) {
        visibleJoints.add(joint);
        [kp1, kp2, kp3]
          .filter((k): k is Keypoint => Boolean(k))
          .forEach((k) => yVals.push(k.y > 1 ? k.y : k.y * vh));
      }
    }

    // Side-profile exercises (plank, squat, pushup) only need one side clearly visible
    const isSideProfileSupported =
      ex === "plank" || ex === "squat" || ex === "pushup";

    let missingRequired = false;
    if (isSideProfileSupported) {
      const baseSegments = Array.from(
        new Set(cfg.required.map((j) => j.replace(/^(left|right)/, "")))
      );
      for (const seg of baseSegments) {
        if (!visibleJoints.has(`left${seg}`) && !visibleJoints.has(`right${seg}`)) {
          missingRequired = true;
          issues.push("Step back so full body is visible");
          break;
        }
      }
    } else {
      const allowedMissing = Math.min(1, Math.floor(cfg.required.length / 3));
      if (visibleJoints.size < cfg.required.length - allowedMissing) {
        missingRequired = true;
        issues.push("Step back so full body is visible");
      }
    }

    let lowCoverage = false;
    if (yVals.length >= 2) {
      const minY = Math.min(...yVals);
      const maxY = Math.max(...yVals);
      const bodyH = Math.max(0, maxY - minY);
      const ratio = bodyH / vh;
      if (ratio < cfg.minBodyHeightRatio) {
        lowCoverage = true;
        issues.push("Step back so full body is visible");
      }
    } else {
      lowCoverage = true;
      issues.push("Step back so full body is visible");
    }

    const deduped = Array.from(new Set(issues));
    return {
      ok: !missingRequired && !lowCoverage,
      lowVisibility: missingRequired || lowCoverage,
      issues: deduped,
    };
  };

  const checkExerciseActivation = (
    angles: Record<string, number>,
    p: Pose,
    ex: string
  ): { ok: boolean; issues: string[] } => {
    const t = (EXERCISE_ANGLES[ex] || EXERCISE_ANGLES["plank"]).tolerance;
    const get = (k: string) => angles[k];
    const near = (k: string, target: number, tol: number = t) => {
      const v = get(k);
      return isFinite(v) && Math.abs(v - target) <= tol;
    };
    const angFromHoriz = (i: number, j: number): number | null => {
      const video = videoRef.current;
      const w = video?.videoWidth || 1;
      const h = video?.videoHeight || 1;
      const a = p.keypoints[i];
      const b = p.keypoints[j];
      if (!a || !b || (a.score ?? 1) < 0.45 || (b.score ?? 1) < 0.45) return null;
      const ax = a.x > 1 ? a.x : a.x * w;
      const ay = a.y > 1 ? a.y : a.y * h;
      const bx = b.x > 1 ? b.x : b.x * w;
      const by = b.y > 1 ? b.y : b.y * h;
      return Math.abs((Math.atan2(by - ay, bx - ax) * 180) / Math.PI);
    };

    const minHoriz = (l: number | null, r: number | null, fallback = 90) => {
      const vals = [l, r].filter((v): v is number => v !== null);
      return vals.length ? Math.min(...vals) : fallback;
    };
    const maxHoriz = (l: number | null, r: number | null, fallback = 0) => {
      const vals = [l, r].filter((v): v is number => v !== null);
      return vals.length ? Math.max(...vals) : fallback;
    };

    let ok = false;
    const issues: string[] = [];

    switch (ex) {
      case "plank": {
        let m = 0;
        if (near("leftHip", 180, 25)) m++;
        if (near("rightHip", 180, 25)) m++;
        if (near("leftKnee", 170, 25)) m++;
        if (near("rightKnee", 170, 25)) m++;
        if (near("leftShoulder", 165, 30)) m++;
        if (near("rightShoulder", 165, 30)) m++;
        const torsoOk = minHoriz(angFromHoriz(5, 11), angFromHoriz(6, 12)) < 30;
        ok = m >= 4 && torsoOk;
        if (!torsoOk) issues.push("Keep torso horizontal");
        break;
      }
      case "squat": {
        let m = 0;
        if (near("leftKnee", 90, 25)) m++;
        if (near("rightKnee", 90, 25)) m++;
        if (near("leftHip", 115, 30)) m++;
        if (near("rightHip", 115, 30)) m++;
        const thighOk = maxHoriz(angFromHoriz(11, 13), angFromHoriz(12, 14)) > 45;
        ok = m >= 3 && thighOk;
        if (!thighOk) issues.push("Thighs more vertical");
        break;
      }
      case "pushup": {
        let m = 0;
        if (near("leftElbow", 90, 25)) m++;
        if (near("rightElbow", 90, 25)) m++;
        if (near("leftHip", 180, 30)) m++;
        if (near("rightHip", 180, 30)) m++;
        const torsoOk = minHoriz(angFromHoriz(5, 11), angFromHoriz(6, 12)) < 30;
        ok = m >= 3 && torsoOk;
        if (!torsoOk) issues.push("Keep torso horizontal");
        break;
      }
      case "lunge": {
        const left = near("leftKnee", 90, 25) && near("rightKnee", 120, 35);
        const right = near("rightKnee", 90, 25) && near("leftKnee", 120, 35);
        const hipOk = near("leftHip", 150, 35) || near("rightHip", 150, 35);
        const thighOk = maxHoriz(angFromHoriz(11, 13), angFromHoriz(12, 14)) > 45;
        ok = (left || right) && hipOk && thighOk;
        if (!thighOk) issues.push("Front thigh more vertical");
        break;
      }
      case "jumping-jack": {
        let m = 0;
        if (near("leftShoulder", 180, 30)) m++;
        if (near("rightShoulder", 180, 30)) m++;
        if (near("leftKnee", 170, 35)) m++;
        if (near("rightKnee", 170, 35)) m++;
        ok = m >= 3;
        break;
      }
      default:
        ok = true;
    }

    return { ok, issues };
  };

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    if (isActive) {
      interval = setInterval(() => setDuration((d) => d + 1), 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isActive]);

  // Reset workout loop, scores, and voice coach cleanly when switching exercises
  useEffect(() => {
    isActiveRef.current = false;
    stopDetectLoop();
    voiceCoach.stopAll();
    activeFramesRef.current = 0;
    allFormScoresRef.current = [];
    latestRepCountRef.current = 0;
    latestAccuracyRef.current = EMPTY_ACCURACY;
    engine.reset();

    setIsActive(false);
    setDuration(0);
    setAccuracy(EMPTY_ACCURACY);
    setRepInfo({ count: 0, isInPosition: false, phase: "up", holdTimeMs: 0 });
    setFeedback({
      score: 0,
      message: "Start workout to see feedback",
      severity: "good",
      issues: [],
      suggestions: [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isActiveRef.current = false;
      stopDetectLoop();
      stopCamera();
      voiceCoach.stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCamera = async (): Promise<boolean> => {
    if (streamRef.current && videoRef.current?.srcObject) {
      return true;
    }
    if (cameraStartPromiseRef.current) {
      return cameraStartPromiseRef.current;
    }

    const startPromise = (async (): Promise<boolean> => {
      setIsStartingCamera(true);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          toast.error("Camera API is unavailable in this browser.");
          return false;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: 1280,
            height: 720,
            facingMode: "user",
          },
          audio: false,
        });

        if (!isMountedRef.current || !videoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }

        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        videoRef.current.onloadedmetadata = () => {
          void videoRef.current?.play().catch(() => {
            // Autoplay failure handled cleanly
          });
          setCameraReady(true);
          if (canvasRef.current && videoRef.current) {
            canvasRef.current.width = videoRef.current.videoWidth;
            canvasRef.current.height = videoRef.current.videoHeight;
          }
        };

        toast.success("Camera ready! Position yourself in frame");
        return true;
      } catch (e) {
        console.error("Error accessing camera:", e);
        toast.error("Could not access camera. Please check permissions.");
        return false;
      } finally {
        if (isMountedRef.current) {
          setIsStartingCamera(false);
        }
        cameraStartPromiseRef.current = null;
      }
    })();

    cameraStartPromiseRef.current = startPromise;
    return startPromise;
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current?.srcObject) {
      const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
      tracks.forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const startDetectLoop = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const detectFrame = async () => {
      if (!isActiveRef.current) return;

      if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
        rafRef.current = requestAnimationFrame(detectFrame);
        return;
      }

      const displayW = canvas.clientWidth || video.videoWidth;
      const displayH = canvas.clientHeight || video.videoHeight;
      const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const targetW = Math.max(1, Math.round(displayW * dpr));
      const targetH = Math.max(1, Math.round(displayH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, displayW, displayH);

      const rawPose = await detectPose(video);
      if (!isActiveRef.current) return;

      let normalizedPose: Pose | null = null;
      let currentSeg: SegmentScores = EMPTY_ACCURACY;
      let lowVisibilityMode = false;

      if (rawPose) {
        const vw = video.videoWidth || displayW;
        const vh = video.videoHeight || displayH;
        normalizedPose = normalizePose(rawPose, vw, vh);
        const displayPose = isMirroredRef.current
          ? mirrorPoseX(normalizedPose)
          : normalizedPose;
        const currentAngles = calculateJointAngles(normalizedPose);
        const exKey = exerciseId || "plank";
        const frameOk = validateExerciseFrame(normalizedPose, exKey);

        // Match <video className="object-cover"> scaling and center crop
        const coverScale = Math.max(displayW / vw, displayH / vh);
        const renderedW = vw * coverScale;
        const renderedH = vh * coverScale;
        const offsetX = (displayW - renderedW) / 2;
        const offsetY = (displayH - renderedH) / 2;

        if (!frameOk.ok) {
          lowVisibilityMode = frameOk.lowVisibility;
          activeFramesRef.current = 0;
          currentSeg = {
            overall: 0,
            upperBody: 0,
            core: 0,
            lowerBody: 0,
            issues: [],
            jointStatuses: {},
          };
          // Calm neutral skeleton color when joints are occluded/out of frame
          ctx.save();
          ctx.translate(offsetX, offsetY);
          drawSkeleton(ctx, displayPose, "#94a3b8", renderedW, renderedH);
          ctx.restore();
        } else {
          const active = checkExerciseActivation(currentAngles, normalizedPose, exKey);
          if (active.ok) {
            activeFramesRef.current = Math.min(
              activationFramesNeeded,
              activeFramesRef.current + 1
            );
          } else {
            activeFramesRef.current = 0;
          }

          if (activeFramesRef.current >= activationFramesNeeded) {
            currentSeg = computeSegmentAccuracy(currentAngles, exKey);
            const overlayColor =
              currentSeg.overall >= 80
                ? "#22c55e"
                : currentSeg.overall >= 60
                  ? "#f59e0b"
                  : "#ef4444";
            ctx.save();
            ctx.translate(offsetX, offsetY);
            drawJudgedSkeleton(
              ctx,
              displayPose,
              currentSeg.jointStatuses,
              renderedW,
              renderedH,
              { fallbackColor: overlayColor, showAngles: true }
            );
            ctx.restore();
          } else {
            currentSeg = {
              overall: 0,
              upperBody: 0,
              core: 0,
              lowerBody: 0,
              issues: active.issues,
              jointStatuses: {},
            };
            ctx.save();
            ctx.translate(offsetX, offsetY);
            drawSkeleton(ctx, displayPose, "#f59e0b", renderedW, renderedH);
            ctx.restore();
          }
        }
      }

      latestAccuracyRef.current = currentSeg;
      setAccuracy(currentSeg);

      const accuracy01 = Math.max(0, Math.min(1, currentSeg.overall / 100));
      const out = normalizedPose
        ? engine.update(normalizedPose, accuracy01)
        : engine.update(null, 0);

      if (lowVisibilityMode) {
        setFeedback({
          score: 0,
          severity: "good",
          message: "Step back so full body is visible",
          issues: [],
          suggestions: [
            "Ensure good lighting",
            "Step back so head-to-toe joints fit cleanly in frame",
          ],
        });
      } else if (out) {
        latestRepCountRef.current = out.repCount;
        setRepInfo({
          count: out.repCount,
          isInPosition:
            out.phase === "bottom" ||
            out.phase === "holding" ||
            out.phase === "open",
          phase: out.phase || "up",
          holdTimeMs: out.holdTimeMs ?? 0,
        });

        const score = currentSeg.overall || 0;
        const sev: FormFeedback["severity"] =
          score >= 85
            ? "excellent"
            : score >= 70
              ? "good"
              : score >= 50
                ? "warning"
                : "critical";

        const message =
          out.phase === "holding"
            ? `Hold steady${out.holdTimeMs ? ` • ${Math.floor(out.holdTimeMs / 1000)}s` : ""}`
            : `Phase: ${out.phase} • Reps: ${out.repCount}`;

        setFeedback({
          score,
          severity: sev,
          message,
          issues: (score > 0 ? currentSeg.issues : []).slice(0, 3),
          suggestions: out.suggestions.slice(0, 3),
        });

        if (isActiveRef.current && score > 0) {
          allFormScoresRef.current.push(score);
        }

        voiceCoach.processFrameFeedback({
          isActive: isActiveRef.current,
          phase: out.phase,
          repCount: out.repCount,
          overallScore: score,
          primaryCue: getPrimaryVoiceCue(currentSeg),
          holdSeconds: out.holdTimeMs
            ? Math.floor(out.holdTimeMs / 1000)
            : undefined,
        });
      } else {
        setFeedback({
          score: 0,
          severity: "good",
          message: "Step back so full body is visible",
          issues: [],
          suggestions: [
            "Ensure good lighting",
            "Move back to fit head-to-toe in view",
          ],
        });
      }

      if (isActiveRef.current) {
        rafRef.current = requestAnimationFrame(detectFrame);
      }
    };

    detectFrame();
  };

  const stopDetectLoop = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const startWorkout = async () => {
    if (isActiveRef.current || isStartingWorkoutRef.current) return;
    isStartingWorkoutRef.current = true;

    try {
      if (!cameraReady) {
        const ok = await startCamera();
        if (!ok || !isMountedRef.current || !streamRef.current) return;
      }

      isActiveRef.current = true;
      sessionStartedAtRef.current = new Date().toISOString();
      allFormScoresRef.current = [];
      latestRepCountRef.current = 0;
      activeFramesRef.current = 0;
      latestAccuracyRef.current = EMPTY_ACCURACY;
      engine.reset();
      voiceCoach.stopAll();

      setIsActive(true);
      setDuration(0);
      setAccuracy(EMPTY_ACCURACY);

      setFeedback({
        score: 0,
        message: "Analyzing your form...",
        severity: "good",
        issues: [],
        suggestions: [],
      });
      setRepInfo({ count: 0, isInPosition: false, phase: "up", holdTimeMs: 0 });

      startDetectLoop();
      voiceCoach.speak("Workout started. Position yourself in frame.", {
        priority: "high",
        force: true,
      });
      toast.success("Workout started! Watch your form feedback");
    } finally {
      isStartingWorkoutRef.current = false;
    }
  };

  const stopWorkout = async () => {
    isActiveRef.current = false;
    setIsActive(false);
    stopDetectLoop();
    voiceCoach.stopAll();

    const scores = allFormScoresRef.current;
    const avgFormScore =
      scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const finalReps = latestRepCountRef.current || repInfo.count;

    const isPlank = (exerciseId || "plank") === "plank";
    const summarySpeech = isPlank
      ? `Workout complete. Held for ${duration} seconds with ${avgFormScore.toFixed(0)} percent average form.`
      : `Workout complete. ${finalReps} ${finalReps === 1 ? "rep" : "reps"} with ${avgFormScore.toFixed(0)} percent average form.`;

    voiceCoach.speak(summarySpeech, { priority: "high", force: true });

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session) {
      const completedAtIso = new Date().toISOString();
      const startedAtIso = sessionStartedAtRef.current ?? completedAtIso;
      sessionStartedAtRef.current = null;
      const roundedFormPercent = Number(avgFormScore.toFixed(2));
      const { error: insertError } = await supabase.from("workout_sessions").insert({
        user_id: session.user.id,
        exercise_name: EXERCISE_NAMES[exerciseId || ""] ?? "Workout",
        duration_seconds: duration,
        reps_completed: finalReps,
        total_reps: finalReps,
        total_exercises: 1,
        form_score: avgFormScore / 100,
        average_form_score: roundedFormPercent,
        status: "completed",
        started_at: startedAtIso,
        completed_at: completedAtIso,
        ended_at: completedAtIso,
      });

      if (insertError) {
        console.error("Failed to save workout session:", insertError);
        toast.error("Workout completed, but failed to save to your history.");
      } else {
        toast.success(
          isPlank
            ? `Great workout! Held ${duration}s with ${avgFormScore.toFixed(0)}% avg form`
            : `Great workout! ${finalReps} reps with ${avgFormScore.toFixed(0)}% avg form`,
          {
            description: `Duration: ${duration}s`,
          }
        );
      }
    } else {
      toast.info(
        isPlank
          ? `Workout complete! Held ${duration}s (${avgFormScore.toFixed(0)}% avg form)`
          : `Workout complete! ${finalReps} reps (${avgFormScore.toFixed(0)}% avg form)`,
        {
          description: "Sign in to save your workout history to your profile.",
          action: {
            label: "Sign In",
            onClick: () => navigate("/auth"),
          },
        }
      );
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case "excellent":
        return "text-green-500";
      case "good":
        return "text-blue-500";
      case "warning":
        return "text-yellow-500";
      case "critical":
        return "text-red-500";
      default:
        return "text-muted-foreground";
    }
  };

  const getSeverityBg = (severity: string) => {
    switch (severity) {
      case "excellent":
        return "bg-green-500/10 border-green-500/20";
      case "good":
        return "bg-blue-500/10 border-blue-500/20";
      case "warning":
        return "bg-yellow-500/10 border-yellow-500/20";
      case "critical":
        return "bg-red-500/10 border-red-500/20";
      default:
        return "bg-muted";
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-primary mx-auto mb-4"></div>
          <p>Loading AI model...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="mb-4">Failed to load pose model.</p>
          <Button onClick={() => navigate("/dashboard")} variant="outline">
            Go back
          </Button>
        </div>
      </div>
    );
  }

  const isPlankExercise = idealExercise === "plank";
  const youtubeUrl = YOUTUBE_LINKS[exerciseId || ""] || YOUTUBE_LINKS.plank;

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-card to-background">
      {/* Header */}
      <header className="border-b border-border bg-card/50 backdrop-blur-lg">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <Button
            onClick={() => navigate("/dashboard")}
            variant="ghost"
            size="sm"
            className="gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </Button>

          <h1 className="text-xl sm:text-2xl font-bold bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent">
            {EXERCISE_NAMES[exerciseId || ""] || "Workout"}
          </h1>

          <div className="flex items-center gap-2">
            <Button
              onClick={voiceCoach.toggleMute}
              variant={voiceCoach.isMuted ? "outline" : "secondary"}
              size="sm"
              disabled={!voiceCoach.isSupported}
              className="gap-2"
              title={
                !voiceCoach.isSupported
                  ? "Web Speech API is not supported in this browser"
                  : voiceCoach.isMuted
                    ? "Unmute Voice Coach"
                    : "Mute Voice Coach"
              }
            >
              {voiceCoach.isMuted || !voiceCoach.isSupported ? (
                <VolumeX className="w-4 h-4 text-muted-foreground" />
              ) : (
                <Volume2 className="w-4 h-4 text-cyan-400" />
              )}
              <span className="hidden sm:inline">
                {!voiceCoach.isSupported
                  ? "Voice Unavailable"
                  : voiceCoach.isMuted
                    ? "Coach Muted"
                    : "Voice Coach On"}
              </span>
            </Button>

            <Button
              onClick={() => setTutorialOpen(true)}
              variant="outline"
              size="sm"
              className="gap-2"
            >
              <Youtube className="w-4 h-4" />
              <span className="hidden sm:inline">Tutorial</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6 space-y-6">
        {/* Live Voice Coach Banner */}
        <Card className="px-4 py-3 bg-slate-950/70 border-cyan-500/25 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                voiceCoach.isSpeaking
                  ? "bg-cyan-400 animate-ping"
                  : voiceCoach.isMuted || !voiceCoach.isSupported
                    ? "bg-slate-600"
                    : "bg-emerald-400"
              }`}
            />
            <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400 shrink-0">
              AI Coach Says:
            </span>
            <p className="text-sm font-medium text-foreground truncate">
              {voiceCoach.isMuted
                ? "Voice coaching muted — form cues still shown below."
                : voiceCoach.lastSpokenCue ||
                  (isActive
                    ? "Analyzing your posture..."
                    : "Enable your camera and press Start Workout.")}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={voiceCoach.toggleMute}
              variant="ghost"
              size="sm"
              disabled={!voiceCoach.isSupported}
              className="h-8 gap-1.5 text-xs"
            >
              {voiceCoach.isMuted ? (
                <>
                  <VolumeX className="w-3.5 h-3.5" />
                  Unmute
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  Mute
                </>
              )}
            </Button>
          </div>
        </Card>

        {/* Main 2-Column Stage: Live Camera + Side-by-Side Ideal Stick Coach */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Left: Live Camera + AI Skeleton Overlay */}
          <Card className="p-4 sm:p-5 bg-card border-border flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-primary" />
                <h2 className="text-base font-semibold">Your Live Camera</h2>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={privacyMode ? "default" : "outline"}
                  onClick={() => setPrivacyMode((v) => !v)}
                  className="h-8 gap-1.5 text-xs"
                >
                  {privacyMode ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      Privacy On
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      Skeleton Only
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant={isMirrored ? "secondary" : "outline"}
                  onClick={() => setIsMirrored((v) => !v)}
                  className="h-8 gap-1.5 text-xs"
                  title="Flip camera horizontally"
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" />
                  {isMirrored ? "Mirrored" : "Normal"}
                </Button>
              </div>
            </div>

            <div className="relative aspect-video bg-slate-950 rounded-xl overflow-hidden border border-border">
              <video
                ref={videoRef}
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
                  isMirrored ? "-scale-x-100" : ""
                } ${privacyMode ? "opacity-0" : "opacity-100"}`}
                playsInline
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
              {privacyMode && cameraReady && (
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-slate-900/90 border border-cyan-500/30 text-[11px] font-medium text-cyan-300 pointer-events-none">
                  Skeleton Only (Privacy Mode)
                </div>
              )}
              {!cameraReady && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90">
                  <Button
                    onClick={startCamera}
                    disabled={isStartingCamera}
                    size="lg"
                    className="gap-2 bg-gradient-to-r from-primary to-secondary text-primary-foreground hover:opacity-90"
                  >
                    <Camera className="w-5 h-5" />
                    {isStartingCamera ? "Starting Camera..." : "Enable Camera"}
                  </Button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              {!isActive ? (
                <>
                  <Button
                    onClick={startWorkout}
                    disabled={!cameraReady}
                    size="lg"
                    className="gap-2 bg-gradient-to-r from-success to-accent text-success-foreground hover:opacity-90"
                  >
                    <PlayCircle className="w-5 h-5" />
                    Start Workout
                  </Button>
                  {cameraReady && (
                    <Button
                      onClick={stopCamera}
                      size="lg"
                      variant="outline"
                      className="gap-2"
                    >
                      <CameraOff className="w-5 h-5" />
                      Disable Camera
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  onClick={stopWorkout}
                  size="lg"
                  variant="destructive"
                  className="gap-2"
                >
                  <StopCircle className="w-5 h-5" />
                  Stop Workout
                </Button>
              )}
            </div>
          </Card>

          {/* Right: Side-by-Side Ideal Form Stick Coach */}
          <Card className="p-4 sm:p-5 bg-card border-border flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-400" />
                <h2 className="text-base font-semibold">
                  Ideal Form Stick Coach
                </h2>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-medium">
                {EXERCISE_NAMES[idealExercise]} Reference
              </span>
            </div>

            <IdealPoseCanvas
              exercise={idealExercise}
              userPhase={isActive ? repInfo.phase : undefined}
              isPlaying={true}
              showTargetAngles={true}
              jointStatuses={isActive ? accuracy.jointStatuses : undefined}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground px-1">
              <span>
                Match the cyan target arcs · Green = on target, Amber = adjust, Red = off target
              </span>
              {isActive && (
                <span className="font-semibold text-foreground capitalize">
                  Your Phase: {repInfo.phase}
                </span>
              )}
            </div>
          </Card>
        </div>

        {/* Bottom Telemetry: Metrics, Rep/Hold/Duration Counters & Joint Corrections */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {/* Rep / Hold & Duration Telemetry */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              <Card className="p-4 bg-card border-border flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
                  <Repeat className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">
                    {isPlankExercise ? "Good Hold" : "Reps"}
                  </p>
                  <p className="text-2xl font-bold">
                    {isPlankExercise
                      ? `${Math.floor(repInfo.holdTimeMs / 1000)}s`
                      : repInfo.count}
                  </p>
                </div>
              </Card>

              <Card className="p-4 bg-card border-border flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400">
                  <Timer className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">
                    Duration
                  </p>
                  <p className="text-2xl font-bold">{formatTime(duration)}</p>
                </div>
              </Card>

              <Card className="p-4 bg-card border-border flex items-center gap-3 col-span-2 sm:col-span-1">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400">
                  <CheckCircle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wide">
                    Form Score
                  </p>
                  <p className="text-2xl font-bold">{feedback.score}%</p>
                </div>
              </Card>
            </div>

            {/* Form Feedback & Joint-Level Corrections */}
            <Card className={`p-6 border ${getSeverityBg(feedback.severity)}`}>
              <div className="flex items-center gap-2 mb-3">
                {feedback.severity === "excellent" && (
                  <CheckCircle className="w-5 h-5 text-green-500" />
                )}
                {feedback.severity === "good" && (
                  <CheckCircle className="w-5 h-5 text-blue-500" />
                )}
                {feedback.severity === "warning" && (
                  <AlertCircle className="w-5 h-5 text-yellow-500" />
                )}
                {feedback.severity === "critical" && (
                  <AlertCircle className="w-5 h-5 text-red-500" />
                )}
                <h3 className="text-lg font-semibold">
                  AI Angle Judge &amp; Form Feedback
                </h3>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key="feedback-panel"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="space-y-4"
                >
                  <p
                    className={`text-base font-medium ${getSeverityColor(
                      feedback.severity
                    )}`}
                  >
                    {feedback.message}
                  </p>

                  {jointCorrections.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Top Joint Adjustments
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {jointCorrections.map((jc) => (
                          <div
                            key={jc.joint}
                            className={`rounded-lg border p-3 text-sm ${
                              jc.status === "bad"
                                ? "bg-red-500/10 border-red-500/30"
                                : "bg-amber-500/10 border-amber-500/30"
                            }`}
                          >
                            <div className="font-semibold text-foreground">
                              {jc.label}: {jc.angle}°{" "}
                              <span className="text-xs font-normal text-muted-foreground">
                                (target {jc.target}°)
                              </span>
                            </div>
                            {jc.cue && (
                              <p className="text-xs text-muted-foreground mt-1">
                                {jc.cue}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {feedback.issues.length > 0 && jointCorrections.length === 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" />
                        Issues Detected:
                      </p>
                      {feedback.issues.map((issue, index) => (
                        <div
                          key={index}
                          className="flex items-start gap-2 text-sm"
                        >
                          <span className="text-destructive mt-0.5">•</span>
                          <span className="text-muted-foreground">{issue}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {feedback.suggestions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
                        <Info className="w-4 h-4" />
                        How to Fix:
                      </p>
                      {feedback.suggestions.map((suggestion, index) => (
                        <div
                          key={index}
                          className="flex items-start gap-2 text-sm"
                        >
                          <span className="text-primary mt-0.5">→</span>
                          <span className="text-foreground font-medium">
                            {suggestion}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {!isActive && feedback.issues.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Start your workout to see real-time AI angle feedback and
                      hear live voice coaching.
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>
            </Card>
          </div>

          {/* Right Sidebar: AccuracyMeter */}
          <div>
            <AccuracyMeter
              metrics={accuracy}
              isActive={isActive && cameraReady}
            />
          </div>
        </div>
      </div>

      {/* Secondary Tutorial Dialog */}
      <Dialog open={tutorialOpen} onOpenChange={setTutorialOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 pr-6">
              <span>
                {EXERCISE_NAMES[exerciseId || ""] || "Exercise"} Video Tutorial
              </span>
            </DialogTitle>
            <DialogDescription>
              Watch a quick reference clip or open the tutorial on YouTube.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <YouTubePlayer />
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() => window.open(youtubeUrl, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink className="w-4 h-4" />
                Open Default {EXERCISE_NAMES[exerciseId || ""] || ""} Tutorial on
                YouTube
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Workout;
