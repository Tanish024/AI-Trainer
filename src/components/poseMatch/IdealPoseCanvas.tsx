import { useEffect, useRef } from "react";
import { EXERCISE_ANGLES } from "@/analysis/exerciseAngles";
import { Keypoint } from "@/types/pose";
import { ANGLE_TRIPLES, KEYPOINT_CONNECTIONS, calculateAngle } from "@/utils/poseUtils";

export type IdealExerciseType =
  | "plank"
  | "squat"
  | "pushup"
  | "lunge"
  | "jumping-jack";

export interface IdealJointStatus {
  angle: number;
  target: number;
  status: "good" | "warning" | "bad";
}

export interface IdealPoseCanvasProps {
  exercise: IdealExerciseType;
  userPhase?: string;
  isPlaying?: boolean;
  speed?: number;
  showTargetAngles?: boolean;
  jointStatuses?: Record<string, IdealJointStatus>;
  className?: string;
}

type JointName = keyof typeof ANGLE_TRIPLES;

interface ExerciseRigConfig {
  startPose: Keypoint[];
  targetPose: Keypoint[];
  focusJoints: { joint: JointName; label: string }[];
  floorY: number;
  cycleSeconds: number;
  isStaticHold?: boolean;
  phases: {
    start: string;
    towardTarget: string;
    holdTarget: string;
    returning: string;
  };
}

function kp(x: number, y: number): Keypoint {
  return { x, y, score: 1 };
}

/**
 * Build a 17-keypoint COCO/MediaPipe pose from anatomical points.
 * Uses subtle left/right offset in side views so overlapping limbs remain distinct.
 */
function buildPose(pts: {
  nose: [number, number];
  leftEar: [number, number];
  rightEar: [number, number];
  leftShoulder: [number, number];
  rightShoulder: [number, number];
  leftElbow: [number, number];
  rightElbow: [number, number];
  leftWrist: [number, number];
  rightWrist: [number, number];
  leftHip: [number, number];
  rightHip: [number, number];
  leftKnee: [number, number];
  rightKnee: [number, number];
  leftAnkle: [number, number];
  rightAnkle: [number, number];
}): Keypoint[] {
  const leftEye: [number, number] = [
    (pts.nose[0] + pts.leftEar[0]) * 0.5,
    pts.nose[1] - 0.012,
  ];
  const rightEye: [number, number] = [
    (pts.nose[0] + pts.rightEar[0]) * 0.5,
    pts.nose[1] - 0.012,
  ];

  return [
    kp(...pts.nose),          // 0: nose
    kp(...leftEye),           // 1: leftEye
    kp(...rightEye),          // 2: rightEye
    kp(...pts.leftEar),       // 3: leftEar
    kp(...pts.rightEar),      // 4: rightEar
    kp(...pts.leftShoulder),  // 5: leftShoulder
    kp(...pts.rightShoulder), // 6: rightShoulder
    kp(...pts.leftElbow),     // 7: leftElbow
    kp(...pts.rightElbow),    // 8: rightElbow
    kp(...pts.leftWrist),     // 9: leftWrist
    kp(...pts.rightWrist),    // 10: rightWrist
    kp(...pts.leftHip),       // 11: leftHip
    kp(...pts.rightHip),      // 12: rightHip
    kp(...pts.leftKnee),      // 13: leftKnee
    kp(...pts.rightKnee),     // 14: rightKnee
    kp(...pts.leftAnkle),     // 15: leftAnkle
    kp(...pts.rightAnkle),    // 16: rightAnkle
  ];
}

const EXERCISE_RIGS: Record<IdealExerciseType, ExerciseRigConfig> = {
  plank: {
    floorY: 0.76,
    cycleSeconds: 3.2,
    isStaticHold: true,
    focusJoints: [
      { joint: "leftHip", label: "Hip" },
      { joint: "leftKnee", label: "Knee" },
    ],
    phases: {
      start: "Hold Straight Line",
      towardTarget: "Engage Core",
      holdTarget: "Hold Straight Line",
      returning: "Keep Hips Level",
    },
    startPose: buildPose({
      nose: [0.16, 0.48],
      leftEar: [0.20, 0.46],
      rightEar: [0.21, 0.47],
      leftShoulder: [0.25, 0.53],
      rightShoulder: [0.27, 0.54],
      leftElbow: [0.25, 0.74],
      rightElbow: [0.27, 0.75],
      leftWrist: [0.13, 0.74],
      rightWrist: [0.15, 0.75],
      leftHip: [0.45, 0.60],
      rightHip: [0.47, 0.61],
      leftKnee: [0.65, 0.67],
      rightKnee: [0.66, 0.68],
      leftAnkle: [0.85, 0.74],
      rightAnkle: [0.86, 0.75],
    }),
    targetPose: buildPose({
      nose: [0.16, 0.475],
      leftEar: [0.20, 0.455],
      rightEar: [0.21, 0.465],
      leftShoulder: [0.25, 0.525],
      rightShoulder: [0.27, 0.535],
      leftElbow: [0.25, 0.74],
      rightElbow: [0.27, 0.75],
      leftWrist: [0.13, 0.74],
      rightWrist: [0.15, 0.75],
      leftHip: [0.45, 0.595],
      rightHip: [0.47, 0.605],
      leftKnee: [0.65, 0.668],
      rightKnee: [0.66, 0.678],
      leftAnkle: [0.85, 0.74],
      rightAnkle: [0.86, 0.75],
    }),
  },

  squat: {
    floorY: 0.85,
    cycleSeconds: 2.8,
    focusJoints: [
      { joint: "leftKnee", label: "Knee" },
      { joint: "leftHip", label: "Hip" },
    ],
    phases: {
      start: "Stand Tall",
      towardTarget: "Lower to 90°",
      holdTarget: "Hold 90° Depth",
      returning: "Drive Up",
    },
    startPose: buildPose({
      nose: [0.47, 0.12],
      leftEar: [0.51, 0.12],
      rightEar: [0.53, 0.12],
      leftShoulder: [0.49, 0.21],
      rightShoulder: [0.53, 0.21],
      leftElbow: [0.46, 0.34],
      rightElbow: [0.52, 0.34],
      leftWrist: [0.43, 0.46],
      rightWrist: [0.49, 0.46],
      leftHip: [0.49, 0.45],
      rightHip: [0.53, 0.45],
      leftKnee: [0.48, 0.65],
      rightKnee: [0.52, 0.65],
      leftAnkle: [0.49, 0.85],
      rightAnkle: [0.53, 0.84],
    }),
    targetPose: buildPose({
      nose: [0.54, 0.25],
      leftEar: [0.58, 0.25],
      rightEar: [0.60, 0.25],
      leftShoulder: [0.58, 0.35],
      rightShoulder: [0.62, 0.35],
      leftElbow: [0.43, 0.38],
      rightElbow: [0.46, 0.38],
      leftWrist: [0.30, 0.38],
      rightWrist: [0.33, 0.38],
      leftHip: [0.57, 0.57],
      rightHip: [0.61, 0.57],
      leftKnee: [0.38, 0.65],
      rightKnee: [0.42, 0.64],
      leftAnkle: [0.46, 0.85],
      rightAnkle: [0.50, 0.84],
    }),
  },

  pushup: {
    floorY: 0.77,
    cycleSeconds: 2.6,
    focusJoints: [
      { joint: "leftElbow", label: "Elbow" },
      { joint: "leftHip", label: "Hip" },
    ],
    phases: {
      start: "High Plank",
      towardTarget: "Lower Chest",
      holdTarget: "90° Elbow Depth",
      returning: "Press Up",
    },
    startPose: buildPose({
      nose: [0.18, 0.38],
      leftEar: [0.22, 0.39],
      rightEar: [0.23, 0.40],
      leftShoulder: [0.25, 0.45],
      rightShoulder: [0.27, 0.46],
      leftElbow: [0.24, 0.61],
      rightElbow: [0.26, 0.62],
      leftWrist: [0.23, 0.77],
      rightWrist: [0.25, 0.77],
      leftHip: [0.53, 0.60],
      rightHip: [0.55, 0.61],
      leftKnee: [0.68, 0.68],
      rightKnee: [0.70, 0.69],
      leftAnkle: [0.83, 0.76],
      rightAnkle: [0.85, 0.77],
    }),
    targetPose: buildPose({
      nose: [0.14, 0.49],
      leftEar: [0.18, 0.50],
      rightEar: [0.19, 0.51],
      leftShoulder: [0.21, 0.55],
      rightShoulder: [0.23, 0.56],
      leftElbow: [0.33, 0.65],
      rightElbow: [0.35, 0.66],
      leftWrist: [0.23, 0.77],
      rightWrist: [0.25, 0.77],
      leftHip: [0.51, 0.65],
      rightHip: [0.53, 0.66],
      leftKnee: [0.67, 0.705],
      rightKnee: [0.69, 0.715],
      leftAnkle: [0.83, 0.76],
      rightAnkle: [0.85, 0.77],
    }),
  },

  lunge: {
    floorY: 0.85,
    cycleSeconds: 2.8,
    focusJoints: [
      { joint: "leftKnee", label: "Front Knee" },
      { joint: "rightKnee", label: "Back Knee" },
    ],
    phases: {
      start: "Split Stance",
      towardTarget: "Drop Straight Down",
      holdTarget: "90° Front Knee",
      returning: "Drive Through Heel",
    },
    startPose: buildPose({
      nose: [0.48, 0.14],
      leftEar: [0.51, 0.14],
      rightEar: [0.53, 0.14],
      leftShoulder: [0.49, 0.22],
      rightShoulder: [0.53, 0.22],
      leftElbow: [0.51, 0.34],
      rightElbow: [0.54, 0.34],
      leftWrist: [0.48, 0.44],
      rightWrist: [0.51, 0.44],
      leftHip: [0.49, 0.44],
      rightHip: [0.53, 0.44],
      leftKnee: [0.41, 0.64],
      rightKnee: [0.61, 0.63],
      leftAnkle: [0.33, 0.85],
      rightAnkle: [0.70, 0.83],
    }),
    targetPose: buildPose({
      nose: [0.50, 0.33],
      leftEar: [0.53, 0.33],
      rightEar: [0.55, 0.33],
      leftShoulder: [0.51, 0.41],
      rightShoulder: [0.55, 0.41],
      leftElbow: [0.53, 0.52],
      rightElbow: [0.56, 0.52],
      leftWrist: [0.47, 0.56],
      rightWrist: [0.50, 0.56],
      leftHip: [0.53, 0.65],
      rightHip: [0.55, 0.65],
      leftKnee: [0.33, 0.65],
      rightKnee: [0.57, 0.77],
      leftAnkle: [0.33, 0.85],
      rightAnkle: [0.70, 0.83],
    }),
  },

  "jumping-jack": {
    floorY: 0.87,
    cycleSeconds: 1.6,
    focusJoints: [
      { joint: "leftShoulder", label: "Left Arm" },
      { joint: "rightShoulder", label: "Right Arm" },
    ],
    phases: {
      start: "Feet Together",
      towardTarget: "Jump & Raise Arms",
      holdTarget: "Arms Overhead",
      returning: "Return Together",
    },
    startPose: buildPose({
      nose: [0.50, 0.16],
      leftEar: [0.47, 0.16],
      rightEar: [0.53, 0.16],
      leftShoulder: [0.42, 0.27],
      rightShoulder: [0.58, 0.27],
      leftElbow: [0.39, 0.40],
      rightElbow: [0.61, 0.40],
      leftWrist: [0.38, 0.53],
      rightWrist: [0.62, 0.53],
      leftHip: [0.45, 0.51],
      rightHip: [0.55, 0.51],
      leftKnee: [0.46, 0.69],
      rightKnee: [0.54, 0.69],
      leftAnkle: [0.46, 0.87],
      rightAnkle: [0.54, 0.87],
    }),
    targetPose: buildPose({
      nose: [0.50, 0.14],
      leftEar: [0.47, 0.14],
      rightEar: [0.53, 0.14],
      leftShoulder: [0.42, 0.25],
      rightShoulder: [0.58, 0.25],
      leftElbow: [0.34, 0.14],
      rightElbow: [0.66, 0.14],
      leftWrist: [0.43, 0.06],
      rightWrist: [0.57, 0.06],
      leftHip: [0.45, 0.49],
      rightHip: [0.55, 0.49],
      leftKnee: [0.37, 0.68],
      rightKnee: [0.63, 0.68],
      leftAnkle: [0.30, 0.86],
      rightAnkle: [0.70, 0.86],
    }),
  },
};

function cosineEase(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
}

function interpolatePose(a: Keypoint[], b: Keypoint[], t: number): Keypoint[] {
  return a.map((kpA, i) => {
    const kpB = b[i] ?? kpA;
    return {
      x: kpA.x + (kpB.x - kpA.x) * t,
      y: kpA.y + (kpB.y - kpA.y) * t,
      score: 1,
    };
  });
}

function getCycleState(
  cycleProgress: number,
  rig: ExerciseRigConfig
): { blend: number; phaseLabel: string } {
  if (rig.isStaticHold) {
    const breath = 0.5 + 0.5 * Math.sin(cycleProgress * Math.PI * 2);
    return { blend: breath, phaseLabel: rig.phases.holdTarget };
  }

  // Smooth rep envelope:
  // 0.00..0.40 -> move from start (0) to target (1)
  // 0.40..0.55 -> brief hold at target (1)
  // 0.55..0.90 -> return from target (1) to start (0)
  // 0.90..1.00 -> brief reset at start (0)
  if (cycleProgress < 0.4) {
    return {
      blend: cosineEase(cycleProgress / 0.4),
      phaseLabel: rig.phases.towardTarget,
    };
  }
  if (cycleProgress < 0.55) {
    return {
      blend: 1,
      phaseLabel: rig.phases.holdTarget,
    };
  }
  if (cycleProgress < 0.9) {
    return {
      blend: 1 - cosineEase((cycleProgress - 0.55) / 0.35),
      phaseLabel: rig.phases.returning,
    };
  }
  return {
    blend: 0,
    phaseLabel: rig.phases.start,
  };
}

function phaseToBlend(userPhase: string | undefined, rig: ExerciseRigConfig): number {
  if (rig.isStaticHold) return 0.5;
  switch (userPhase) {
    case "bottom":
    case "open":
    case "holding":
      return 1;
    case "descending":
    case "ascending":
    case "opening":
    case "closing":
      return 0.5;
    default:
      return 0;
  }
}

function statusColor(status: IdealJointStatus["status"]): string {
  if (status === "good") return "#22c55e";
  if (status === "warning") return "#f59e0b";
  return "#ef4444";
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function IdealPoseCanvas({
  exercise,
  userPhase,
  isPlaying = true,
  speed = 1,
  showTargetAngles = true,
  jointStatuses,
  className = "",
}: IdealPoseCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 480, height: 320 });

  // Keep dynamic props in refs so the 60fps RAF loop reads fresh values without restarting
  const propsRef = useRef({
    exercise,
    userPhase,
    isPlaying,
    speed,
    showTargetAngles,
    jointStatuses,
  });

  useEffect(() => {
    propsRef.current = {
      exercise,
      userPhase,
      isPlaying,
      speed,
      showTargetAngles,
      jointStatuses,
    };
  }, [exercise, userPhase, isPlaying, speed, showTargetAngles, jointStatuses]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        sizeRef.current = { width: rect.width, height: rect.height };
      }
    };

    updateSize();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;
    let startTime = performance.now();
    let prevExercise = propsRef.current.exercise;

    const renderFrame = (now: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const {
        exercise: curExercise,
        userPhase: curUserPhase,
        isPlaying: playing,
        speed: curSpeed,
        showTargetAngles: showAngles,
        jointStatuses: statuses,
      } = propsRef.current;

      if (curExercise !== prevExercise) {
        startTime = now;
        prevExercise = curExercise;
      }

      const { width, height } = sizeRef.current;
      const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
      const targetPixelW = Math.max(1, Math.round(width * dpr));
      const targetPixelH = Math.max(1, Math.round(height * dpr));

      if (canvas.width !== targetPixelW || canvas.height !== targetPixelH) {
        canvas.width = targetPixelW;
        canvas.height = targetPixelH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const rig = EXERCISE_RIGS[curExercise] || EXERCISE_RIGS.squat;
      const safeSpeed = Math.max(0.25, Math.min(3, curSpeed || 1));
      const elapsedSec = (now - startTime) / 1000;
      const cycleProgress = ((elapsedSec * safeSpeed) / rig.cycleSeconds) % 1;

      const { blend, phaseLabel } = playing
        ? getCycleState(cycleProgress, rig)
        : {
            blend: phaseToBlend(curUserPhase, rig),
            phaseLabel: curUserPhase ? `Phase: ${curUserPhase}` : rig.phases.start,
          };

      const keypoints = interpolatePose(rig.startPose, rig.targetPose, blend);

      // Uniform aspect-preserving transform so 90° angles remain visually 90°
      const scale = Math.min(width, height) * 0.94;
      const offsetX = (width - scale) / 2;
      const offsetY = (height - scale) / 2;
      const toPx = (pt: Keypoint) => ({
        x: offsetX + pt.x * scale,
        y: offsetY + pt.y * scale,
      });

      // 1. Dark fitness studio background
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, "#070b14");
      bgGrad.addColorStop(0.65, "#0d1526");
      bgGrad.addColorStop(1, "#090f1d");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle radial studio spotlight
      const spotlight = ctx.createRadialGradient(
        width * 0.5,
        height * 0.42,
        scale * 0.05,
        width * 0.5,
        height * 0.45,
        scale * 0.72
      );
      spotlight.addColorStop(0, "rgba(34, 211, 238, 0.12)");
      spotlight.addColorStop(1, "rgba(34, 211, 238, 0)");
      ctx.fillStyle = spotlight;
      ctx.fillRect(0, 0, width, height);

      // Subtle grid lines
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;
      const gridStep = Math.max(24, Math.round(scale / 10));
      for (let gx = (width / 2) % gridStep; gx < width; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = (height / 2) % gridStep; gy < height; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      // Studio floor line
      const floorPxY = offsetY + rig.floorY * scale + 6;
      ctx.strokeStyle = "rgba(34, 211, 238, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(width * 0.08, floorPxY);
      ctx.lineTo(width * 0.92, floorPxY);
      ctx.stroke();
      ctx.restore();

      // 2. Subtle core pulse ring for plank
      if (rig.isStaticHold) {
        const hipMid = {
          x: (toPx(keypoints[11]).x + toPx(keypoints[12]).x) / 2,
          y: (toPx(keypoints[11]).y + toPx(keypoints[12]).y) / 2,
        };
        const pulse = 14 + blend * 7;
        ctx.save();
        ctx.strokeStyle = `rgba(34, 211, 238, ${0.42 - blend * 0.22})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hipMid.x, hipMid.y, pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Draw target angle arcs behind skeleton nodes
      if (showAngles) {
        const targetMap = (EXERCISE_ANGLES[curExercise]?.targets || {}) as Record<string, number | undefined>;
        rig.focusJoints.forEach(({ joint }, idx) => {
          const triple = ANGLE_TRIPLES[joint];
          if (!triple) return;
          const [i1, ip, i3] = triple;
          const k1 = keypoints[i1];
          const kpPivot = keypoints[ip];
          const k3 = keypoints[i3];
          if (!k1 || !kpPivot || !k3) return;

          const p1 = toPx(k1);
          const pivot = toPx(kpPivot);
          const p3 = toPx(k3);

          const liveDeg = Math.round(calculateAngle(k1, kpPivot, k3));
          const targetDeg = targetMap[joint] ?? liveDeg;
          const userJoint = statuses?.[joint];
          const arcColor = userJoint ? statusColor(userJoint.status) : "#22d3ee";

          const a1 = Math.atan2(p1.y - pivot.y, p1.x - pivot.x);
          const a2 = Math.atan2(p3.y - pivot.y, p3.x - pivot.x);
          let diff = a2 - a1;
          while (diff > Math.PI) diff -= 2 * Math.PI;
          while (diff < -Math.PI) diff += 2 * Math.PI;
          const anticlockwise = diff < 0;

          const arcRadius = Math.max(16, scale * 0.065);

          ctx.save();
          ctx.fillStyle = userJoint
            ? `${arcColor}26`
            : "rgba(34, 211, 238, 0.14)";
          ctx.beginPath();
          ctx.moveTo(pivot.x, pivot.y);
          ctx.arc(pivot.x, pivot.y, arcRadius, a1, a2, anticlockwise);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = arcColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pivot.x, pivot.y, arcRadius, a1, a2, anticlockwise);
          ctx.stroke();

          // Label text: show target degree & live user angle if provided
          const labelText = userJoint
            ? `${targetDeg}° Target · You ${Math.round(userJoint.angle)}°`
            : `${targetDeg}° Target`;
          ctx.font = "600 11px ui-sans-serif, system-ui, -apple-system, sans-serif";
          const textW = ctx.measureText(labelText).width;
          const pillW = textW + 14;
          const pillH = 20;
          const yOffset = idx % 2 === 0 ? -30 : 14;
          const rawX = pivot.x + 12;
          const rawY = pivot.y + yOffset;
          const pillX = Math.max(8, Math.min(width - pillW - 8, rawX));
          const pillY = Math.max(38, Math.min(height - pillH - 8, rawY));

          ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
          drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
          ctx.fill();
          ctx.strokeStyle = `${arcColor}99`;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = "#e2e8f0";
          ctx.textBaseline = "middle";
          ctx.fillText(labelText, pillX + 7, pillY + pillH / 2);
          ctx.restore();
        });
      }

      // 4. Draw glowing cyan skeleton lines (skip facial lines 0-4, render clean head circle instead)
      ctx.save();
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = Math.max(3, scale * 0.012);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.shadowColor = "rgba(34, 211, 238, 0.7)";
      ctx.shadowBlur = 12;

      KEYPOINT_CONNECTIONS.forEach(([i, j]) => {
        if (i <= 4 || j <= 4) return;
        const p1 = toPx(keypoints[i]);
        const p2 = toPx(keypoints[j]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      });

      // Neck segment from shoulder midpoint to head center
      const ls = toPx(keypoints[5]);
      const rs = toPx(keypoints[6]);
      const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const nose = toPx(keypoints[0]);
      const lEar = toPx(keypoints[3]);
      const rEar = toPx(keypoints[4]);
      const headCenter = {
        x: (nose.x + lEar.x + rEar.x) / 3,
        y: (nose.y + lEar.y + rEar.y) / 3,
      };
      const headRadius = Math.max(10, scale * 0.045);

      ctx.beginPath();
      ctx.moveTo(shoulderMid.x, shoulderMid.y);
      ctx.lineTo(headCenter.x, headCenter.y);
      ctx.stroke();

      // Head circle
      ctx.fillStyle = "#0b1324";
      ctx.beginPath();
      ctx.arc(headCenter.x, headCenter.y, headRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 5. Crisp joint nodes for body keypoints (5..16)
      ctx.save();
      const nodeRadius = Math.max(3.5, scale * 0.013);
      for (let i = 5; i < keypoints.length; i++) {
        const pt = toPx(keypoints[i]);
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, nodeRadius + 1.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#67e8f9";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, nodeRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 6. Top-left Ideal Phase badge + optional top-right User Phase pill
      ctx.save();
      ctx.font = "600 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
      const badgeText = `IDEAL · ${phaseLabel}`;
      const badgeW = ctx.measureText(badgeText).width + 20;
      const badgeH = 26;
      ctx.fillStyle = "rgba(8, 145, 178, 0.25)";
      drawRoundedRect(ctx, 12, 12, badgeW, badgeH, 999);
      ctx.fill();
      ctx.strokeStyle = "rgba(34, 211, 238, 0.55)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#a5f3fc";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, 22, 12 + badgeH / 2);

      if (curUserPhase && curUserPhase !== "idle") {
        const userText = `YOU · ${curUserPhase.toUpperCase()}`;
        const userW = ctx.measureText(userText).width + 18;
        const ux = Math.max(badgeW + 20, width - userW - 12);
        if (ux + userW <= width - 8) {
          ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
          drawRoundedRect(ctx, ux, 12, userW, badgeH, 999);
          ctx.fill();
          ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
          ctx.stroke();
          ctx.fillStyle = "#cbd5e1";
          ctx.fillText(userText, ux + 9, 12 + badgeH / 2);
        }
      }
      ctx.restore();

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative w-full aspect-video rounded-xl overflow-hidden border border-cyan-500/20 bg-slate-950 ${className}`}
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        aria-label={`Ideal form animation for ${exercise}`}
      />
    </div>
  );
}

export default IdealPoseCanvas;
