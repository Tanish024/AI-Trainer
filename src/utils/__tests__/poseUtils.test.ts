import { describe, expect, it, vi } from "vitest";
import type { Keypoint, Pose } from "@/types/pose";
import type { JointStatus } from "@/analysis/exerciseAngles";
import {
  calculateAngle,
  calculateJointAngles,
  drawJudgedSkeleton,
  mirrorPoseX,
} from "@/utils/poseUtils";

function createStandingPose(overrides: Partial<Record<number, Partial<Keypoint>>> = {}): Pose {
  const defaults: Array<[number, number, number, string]> = [
    [0.5, 0.1, 0.95, "nose"],
    [0.48, 0.08, 0.95, "leftEye"],
    [0.52, 0.08, 0.95, "rightEye"],
    [0.46, 0.1, 0.95, "leftEar"],
    [0.54, 0.1, 0.95, "rightEar"],
    [0.4, 0.25, 0.95, "leftShoulder"],
    [0.6, 0.25, 0.95, "rightShoulder"],
    [0.4, 0.4, 0.95, "leftElbow"],
    [0.6, 0.4, 0.95, "rightElbow"],
    [0.4, 0.55, 0.95, "leftWrist"],
    [0.6, 0.55, 0.95, "rightWrist"],
    [0.44, 0.52, 0.95, "leftHip"],
    [0.56, 0.52, 0.95, "rightHip"],
    [0.44, 0.72, 0.95, "leftKnee"],
    [0.56, 0.72, 0.95, "rightKnee"],
    [0.44, 0.92, 0.95, "leftAnkle"],
    [0.56, 0.92, 0.95, "rightAnkle"],
  ];

  return {
    score: 0.95,
    keypoints: defaults.map(([x, y, score, name], index) => ({
      x,
      y,
      score,
      name,
      ...(overrides[index] ?? {}),
    })),
  };
}

describe("poseUtils", () => {
  describe("calculateAngle", () => {
    it("computes right and straight angles accurately and returns 0 for zero-length vectors", () => {
      const a: Keypoint = { x: 0, y: 1, score: 1 };
      const b: Keypoint = { x: 0, y: 0, score: 1 };
      const c: Keypoint = { x: 1, y: 0, score: 1 };
      expect(calculateAngle(a, b, c)).toBeCloseTo(90, 4);

      const d: Keypoint = { x: 0, y: -1, score: 1 };
      expect(calculateAngle(a, b, d)).toBeCloseTo(180, 4);

      expect(calculateAngle(b, b, c)).toBe(0);
    });
  });

  describe("calculateJointAngles", () => {
    it("mirrors visible right-side joint angles onto an occluded left side in side-profile views", () => {
      // Right elbow at 90° with high confidence (>= 0.5); left elbow occluded (< 0.45) at 180°
      const pose = createStandingPose({
        5: { score: 0.2 },
        7: { score: 0.2 },
        9: { score: 0.2 },
        6: { x: 0.6, y: 0.25, score: 0.92 },
        8: { x: 0.6, y: 0.4, score: 0.92 },
        10: { x: 0.75, y: 0.4, score: 0.92 },
      });

      const angles = calculateJointAngles(pose);
      expect(angles.rightElbow).toBeCloseTo(90, 2);
      expect(angles.leftElbow).toBeCloseTo(90, 2);
    });

    it("mirrors visible left-side knee angles onto an occluded right knee", () => {
      // Left knee bent to 90° (hip 0.44,0.52 -> knee 0.44,0.72 -> ankle 0.24,0.72)
      const pose = createStandingPose({
        11: { score: 0.95 },
        13: { score: 0.95 },
        15: { x: 0.24, y: 0.72, score: 0.95 },
        12: { score: 0.15, },
        14: { score: 0.15 },
        16: { score: 0.15 },
      });

      const angles = calculateJointAngles(pose);
      expect(angles.leftKnee).toBeCloseTo(90, 2);
      expect(angles.rightKnee).toBeCloseTo(90, 2);
    });

    it("keeps both side angles independent when both limbs have strong confidence", () => {
      const pose = createStandingPose({
        9: { x: 0.55, y: 0.4, score: 0.95 }, // 90° left elbow
        10: { x: 0.6, y: 0.55, score: 0.95 }, // 180° right elbow
      });

      const angles = calculateJointAngles(pose);
      expect(angles.leftElbow).toBeCloseTo(90, 2);
      expect(angles.rightElbow).toBeCloseTo(180, 2);
    });
  });

  describe("mirrorPoseX", () => {
    it("mirrors X coordinates in normalized [0..1] mode without mutating the input pose", () => {
      const original = createStandingPose({
        5: { x: 0.25, y: 0.3, score: 0.88 },
      });

      const mirrored = mirrorPoseX(original);
      expect(mirrored.keypoints[5].x).toBeCloseTo(0.75, 5);
      expect(mirrored.keypoints[5].y).toBeCloseTo(0.3, 5);
      expect(mirrored.keypoints[5].score).toBe(0.88);
      expect(original.keypoints[5].x).toBeCloseTo(0.25, 5);
    });

    it("mirrors X coordinates in pixel mode relative to the provided canvas width", () => {
      const pixelPose = createStandingPose({
        0: { x: 120, y: 80, score: 0.9 },
        6: { x: 500, y: 200, score: 0.85 },
      });

      const mirrored = mirrorPoseX(pixelPose, 640, false);
      expect(mirrored.keypoints[0].x).toBeCloseTo(520, 5);
      expect(mirrored.keypoints[0].y).toBe(80);
      expect(mirrored.keypoints[6].x).toBeCloseTo(140, 5);
      expect(mirrored.score).toBe(pixelPose.score);
    });
  });

  describe("drawJudgedSkeleton", () => {
    it("renders color-coded limbs and joint angle readouts without throwing", () => {
      const strokeStyles: string[] = [];
      const fillTexts: string[] = [];

      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        closePath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        arc: vi.fn(),
        quadraticCurveTo: vi.fn(),
        stroke: vi.fn(() => {
          strokeStyles.push(String(ctx.strokeStyle));
        }),
        fill: vi.fn(),
        fillText: vi.fn((text: string) => {
          fillTexts.push(text);
        }),
        measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
        strokeStyle: "",
        fillStyle: "",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        shadowColor: "",
        shadowBlur: 0,
        font: "",
        textBaseline: "alphabetic",
      } as unknown as CanvasRenderingContext2D;

      const pose = createStandingPose();
      const statuses: Record<string, JointStatus> = {
        leftElbow: { angle: 92.4, target: 90, diff: 2.4, status: "good" },
        rightKnee: { angle: 138.6, target: 90, diff: 48.6, status: "bad", cue: "Squat deeper" },
      };

      drawJudgedSkeleton(ctx, pose, statuses, 640, 480);

      expect(ctx.save).toHaveBeenCalledTimes(1);
      expect(ctx.restore).toHaveBeenCalledTimes(1);
      expect(strokeStyles).toContain("#22c55e");
      expect(strokeStyles).toContain("#ef4444");
      expect(fillTexts).toContain("92°");
      expect(fillTexts).toContain("139°");
    });
  });
});
