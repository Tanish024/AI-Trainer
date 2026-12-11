import { describe, expect, it } from "vitest";
import type { Keypoint, Pose } from "@/types/pose";
import { computeAlignedPoseAccuracy } from "@/utils/poseAccuracy";
import { CORE_KEYPOINTS, LOWER_BODY_KEYPOINTS, UPPER_BODY_KEYPOINTS } from "@/utils/poseUtils";

function makeBasePose(overrides: Partial<Record<number, Partial<Keypoint>>> = {}): Pose {
  const coords: Array<[number, number]> = [
    [0.5, 0.12], // 0 nose
    [0.48, 0.1], // 1 leftEye
    [0.52, 0.1], // 2 rightEye
    [0.46, 0.12], // 3 leftEar
    [0.54, 0.12], // 4 rightEar
    [0.38, 0.25], // 5 leftShoulder
    [0.62, 0.25], // 6 rightShoulder
    [0.34, 0.4], // 7 leftElbow
    [0.66, 0.4], // 8 rightElbow
    [0.32, 0.55], // 9 leftWrist
    [0.68, 0.55], // 10 rightWrist
    [0.42, 0.52], // 11 leftHip
    [0.58, 0.52], // 12 rightHip
    [0.42, 0.72], // 13 leftKnee
    [0.58, 0.72], // 14 rightKnee
    [0.42, 0.92], // 15 leftAnkle
    [0.58, 0.92], // 16 rightAnkle
  ];

  return {
    score: 0.95,
    keypoints: coords.map(([x, y], index) => ({
      x,
      y,
      score: 0.95,
      ...(overrides[index] ?? {}),
    })),
  };
}

function transformPose(pose: Pose, scale: number, dx: number, dy: number): Pose {
  return {
    ...pose,
    keypoints: pose.keypoints.map((kp) => ({
      ...kp,
      x: kp.x * scale + dx,
      y: kp.y * scale + dy,
    })),
  };
}

describe("computeAlignedPoseAccuracy", () => {
  it("returns zeroed metrics when userPose or referencePose is null", () => {
    const pose = makeBasePose();
    expect(computeAlignedPoseAccuracy(null, pose)).toEqual({
      overall: 0,
      upperBody: 0,
      lowerBody: 0,
      core: 0,
    });
    expect(computeAlignedPoseAccuracy(pose, null)).toEqual({
      overall: 0,
      upperBody: 0,
      lowerBody: 0,
      core: 0,
    });
  });

  it("scores 100% for identical poses and remains invariant to translation and uniform scale", () => {
    const refPose = makeBasePose();
    const identical = computeAlignedPoseAccuracy(refPose, refPose);
    expect(identical.overall).toBeCloseTo(100, 4);
    expect(identical.upperBody).toBeCloseTo(100, 4);
    expect(identical.lowerBody).toBeCloseTo(100, 4);
    expect(identical.core).toBeCloseTo(100, 4);

    const shiftedAndScaled = transformPose(refPose, 1.85, 0.42, -0.18);
    const aligned = computeAlignedPoseAccuracy(shiftedAndScaled, refPose);
    expect(aligned.overall).toBeCloseTo(100, 3);
    expect(aligned.upperBody).toBeCloseTo(100, 3);
    expect(aligned.lowerBody).toBeCloseTo(100, 3);
    expect(aligned.core).toBeCloseTo(100, 3);
  });

  it("keeps all returned region and overall accuracies bounded in [0, 100]", () => {
    const refPose = makeBasePose();
    const wildlyDifferent = makeBasePose(
      Object.fromEntries(
        Array.from({ length: 17 }, (_, idx) => [
          idx,
          { x: idx % 2 === 0 ? -5 : 5, y: idx % 3 === 0 ? 4 : -4 },
        ])
      )
    );

    const metrics = computeAlignedPoseAccuracy(wildlyDifferent, refPose);
    for (const value of [metrics.overall, metrics.upperBody, metrics.lowerBody, metrics.core]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
  });

  it("reflects localized region errors symmetrically between lower-body and upper-body perturbations", () => {
    const refPose = makeBasePose();

    // Perturb only lower-body non-core keypoints (knees + ankles)
    const lowerOnlyOffsets: Partial<Record<number, Partial<Keypoint>>> = {};
    for (const idx of LOWER_BODY_KEYPOINTS) {
      if (!CORE_KEYPOINTS.includes(idx)) {
        lowerOnlyOffsets[idx] = { x: idx === 13 || idx === 15 ? 0.1 : 0.9, y: 0.65 };
      }
    }
    const lowerMismatch = makeBasePose(lowerOnlyOffsets);
    const lowerMetrics = computeAlignedPoseAccuracy(lowerMismatch, refPose);
    expect(lowerMetrics.lowerBody).toBeLessThan(lowerMetrics.upperBody);

    // Perturb only upper-body non-core keypoints (elbows + wrists + head)
    const upperOnlyOffsets: Partial<Record<number, Partial<Keypoint>>> = {};
    for (const idx of UPPER_BODY_KEYPOINTS) {
      if (!CORE_KEYPOINTS.includes(idx)) {
        upperOnlyOffsets[idx] = { x: idx % 2 === 0 ? 0.95 : 0.05, y: 0.15 };
      }
    }
    const upperMismatch = makeBasePose(upperOnlyOffsets);
    const upperMetrics = computeAlignedPoseAccuracy(upperMismatch, refPose);
    expect(upperMetrics.upperBody).toBeLessThan(upperMetrics.lowerBody);

    // Symmetry check: swapping userPose and referencePose preserves the same accuracy
    const swapped = computeAlignedPoseAccuracy(refPose, upperMismatch);
    expect(swapped.overall).toBeCloseTo(upperMetrics.overall, 2);
  });
});
