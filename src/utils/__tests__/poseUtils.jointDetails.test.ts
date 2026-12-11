import { describe, expect, it } from "vitest";
import type { Keypoint, Pose } from "@/types/pose";
import {
  buildPoseMatchJointDetails,
  type PoseMatchJointAccuracyInput,
} from "@/utils/poseUtils";

function makePose(overrides: Partial<Record<number, Partial<Keypoint>>> = {}): Pose {
  // Default upright standing normalized skeleton
  const base: Array<[number, number, number]> = [
    [0.5, 0.12, 0.9], // 0 nose
    [0.48, 0.1, 0.9], // 1 leftEye
    [0.52, 0.1, 0.9], // 2 rightEye
    [0.46, 0.12, 0.9], // 3 leftEar
    [0.54, 0.12, 0.9], // 4 rightEar
    [0.4, 0.25, 0.9], // 5 leftShoulder
    [0.6, 0.25, 0.9], // 6 rightShoulder
    [0.4, 0.4, 0.9], // 7 leftElbow
    [0.6, 0.4, 0.9], // 8 rightElbow
    [0.4, 0.55, 0.9], // 9 leftWrist (straight down -> 180° elbow)
    [0.6, 0.55, 0.9], // 10 rightWrist
    [0.44, 0.52, 0.9], // 11 leftHip
    [0.56, 0.52, 0.9], // 12 rightHip
    [0.44, 0.72, 0.9], // 13 leftKnee
    [0.56, 0.72, 0.9], // 14 rightKnee
    [0.44, 0.92, 0.9], // 15 leftAnkle
    [0.56, 0.92, 0.9], // 16 rightAnkle
  ];

  const keypoints: Keypoint[] = base.map(([x, y, score], idx) => ({
    x,
    y,
    score,
    ...(overrides[idx] ?? {}),
  }));

  return { keypoints, score: 0.9 };
}

describe("buildPoseMatchJointDetails", () => {
  const sampleAccuracies: Record<string, PoseMatchJointAccuracyInput> = {
    nose: { similarity: 95, feedback: "Perfect alignment!", severity: "excellent" },
    shoulders: { similarity: 92, feedback: "Perfect alignment!", severity: "excellent" },
    elbows: { similarity: 45, feedback: "Significant adjustment needed for elbows", severity: "poor" },
    wrists: { similarity: 88, feedback: "Good position", severity: "good" },
    hips: { similarity: 80, feedback: "Good position", severity: "good" },
    knees: { similarity: 68, feedback: "Adjust knees", severity: "needs_improvement" },
    ankles: { similarity: 70, feedback: "Adjust ankles", severity: "needs_improvement" },
  };

  it("returns empty array when userPose or referencePose is null", () => {
    const pose = makePose();
    expect(buildPoseMatchJointDetails(null, pose, sampleAccuracies)).toEqual([]);
    expect(buildPoseMatchJointDetails(pose, null, sampleAccuracies)).toEqual([]);
  });

  it("omits non-angular groups (nose, wrists, ankles) and maps real bilateral angles and confidences", () => {
    const userPose = makePose({
      5: { score: 0.6 },
      6: { score: 0.8 },
      9: { x: 0.55, y: 0.4, score: 0.9 }, // leftElbow 90°
      10: { x: 0.45, y: 0.4, score: 0.9 }, // rightElbow 90°
      7: { score: 0.5 },
      8: { score: 0.7 },
    });
    const trainerPose = makePose({
      5: { score: 0.9 },
      6: { score: 0.9 },
      7: { score: 0.9 },
      8: { score: 0.9 },
    });

    const details = buildPoseMatchJointDetails(userPose, trainerPose, sampleAccuracies);
    const names = details.map((d) => d.jointName);
    expect(names).toEqual(["shoulders", "elbows", "hips", "knees"]);
    expect(names).not.toContain("nose");
    expect(names).not.toContain("wrists");
    expect(names).not.toContain("ankles");

    const elbows = details.find((d) => d.jointName === "elbows");
    expect(elbows).toBeDefined();
    expect(elbows?.userAngle).toBeCloseTo(90, 1);
    expect(elbows?.trainerAngle).toBeCloseTo(180, 1);
    expect(elbows?.angleDifference).toBeCloseTo(90, 1);
    expect(elbows?.confidence).toBeCloseTo((0.5 + 0.7 + 0.9 + 0.9) / 4, 4);
    expect(elbows?.severity).toBe("major");

    const shoulders = details.find((d) => d.jointName === "shoulders");
    expect(shoulders?.confidence).toBeCloseTo((0.6 + 0.8 + 0.9 + 0.9) / 4, 4);

    const knees = details.find((d) => d.jointName === "knees");
    expect(knees?.severity).toBe("minor");
  });

  it("preserves valid 0-degree joint angles without truthiness collapse", () => {
    // Fully folded elbows (wrist directly back onto shoulder -> 0° elbow angle)
    const userPose = makePose({
      9: { x: 0.4, y: 0.25, score: 0.95 },
      10: { x: 0.6, y: 0.25, score: 0.95 },
    });
    // 90-degree bent elbows on trainer
    const trainerPose = makePose({
      9: { x: 0.55, y: 0.4, score: 0.85 },
      10: { x: 0.45, y: 0.4, score: 0.85 },
    });

    const details = buildPoseMatchJointDetails(userPose, trainerPose, {
      elbows: sampleAccuracies.elbows,
    });

    expect(details).toHaveLength(1);
    expect(details[0].userAngle).toBeCloseTo(0, 4);
    expect(details[0].trainerAngle).toBeCloseTo(90, 4);
    expect(details[0].angleDifference).toBeCloseTo(90, 4);
  });

  it("skips a joint group when all underlying keypoints on either side have zero confidence", () => {
    const userPose = makePose({
      13: { score: 0 },
      14: { score: 0 },
    });
    const trainerPose = makePose();

    const details = buildPoseMatchJointDetails(userPose, trainerPose, sampleAccuracies);
    expect(details.map((d) => d.jointName)).not.toContain("knees");
  });
});
