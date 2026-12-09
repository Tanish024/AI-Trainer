import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeSegmentAccuracy } from "@/analysis/exerciseAngles";
import { createPoseEngine } from "@/analysis/poseEngine";
import type { Keypoint, Pose } from "@/types/pose";
import { calculateJointAngles } from "@/utils/poseUtils";

function makeKeypoints(overrides: Partial<Record<number, Partial<Keypoint>>> = {}): Keypoint[] {
  const base: Keypoint[] = Array.from({ length: 17 }, () => ({
    x: 0.5,
    y: 0.5,
    score: 0.95,
  }));

  for (const [idxStr, patch] of Object.entries(overrides)) {
    const idx = Number(idxStr);
    base[idx] = { ...base[idx], ...patch };
  }
  return base;
}

/**
 * Helper to create a pose with explicit angles for elbows, knees, hips, and shoulders.
 */
function makePoseFromAngles(opts: {
  leftElbowDeg?: number;
  rightElbowDeg?: number;
  leftKneeDeg?: number;
  rightKneeDeg?: number;
  leftHipDeg?: number;
  rightHipDeg?: number;
  leftShoulderDeg?: number;
  rightShoulderDeg?: number;
  leftScore?: number;
  rightScore?: number;
}): Pose {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const ls = opts.leftScore ?? 0.95;
  const rs = opts.rightScore ?? 0.95;

  // Shoulders & hips form a vertical torso reference (shoulder above hip)
  const lShoulder: [number, number] = [0.4, 0.3];
  const rShoulder: [number, number] = [0.6, 0.3];
  const lHip: [number, number] = [0.4, 0.5];
  const rHip: [number, number] = [0.6, 0.5];

  // Shoulder abduction angle: angle(elbow, shoulder, hip).
  // Hip is straight down from shoulder (0, +1), so rotating by theta puts elbow at (sin(theta), cos(theta)) * len
  const lShRad = rad(opts.leftShoulderDeg ?? 20);
  const rShRad = rad(opts.rightShoulderDeg ?? 20);
  const lElbow: [number, number] = [
    lShoulder[0] - 0.15 * Math.sin(lShRad),
    lShoulder[1] + 0.15 * Math.cos(lShRad),
  ];
  const rElbow: [number, number] = [
    rShoulder[0] + 0.15 * Math.sin(rShRad),
    rShoulder[1] + 0.15 * Math.cos(rShRad),
  ];

  // Elbow angle: angle(shoulder, elbow, wrist).
  // Vector elbow -> shoulder has angle atan2(sy - ey, sx - ex). Rotate by elbowDeg for wrist.
  const lElBase = Math.atan2(lShoulder[1] - lElbow[1], lShoulder[0] - lElbow[0]);
  const rElBase = Math.atan2(rShoulder[1] - rElbow[1], rShoulder[0] - rElbow[0]);
  const lElAng = lElBase + rad(opts.leftElbowDeg ?? 180);
  const rElAng = rElBase - rad(opts.rightElbowDeg ?? 180);
  const lWrist: [number, number] = [
    lElbow[0] + 0.15 * Math.cos(lElAng),
    lElbow[1] + 0.15 * Math.sin(lElAng),
  ];
  const rWrist: [number, number] = [
    rElbow[0] + 0.15 * Math.cos(rElAng),
    rElbow[1] + 0.15 * Math.sin(rElAng),
  ];

  // Hip angle: angle(shoulder, hip, knee).
  // Vector hip -> shoulder is straight up (0, -1 -> -PI/2). Rotate by hipDeg for knee.
  const lHipBase = Math.atan2(lShoulder[1] - lHip[1], lShoulder[0] - lHip[0]);
  const rHipBase = Math.atan2(rShoulder[1] - rHip[1], rShoulder[0] - rHip[0]);
  const lHipAng = lHipBase + rad(opts.leftHipDeg ?? 180);
  const rHipAng = rHipBase - rad(opts.rightHipDeg ?? 180);
  const lKnee: [number, number] = [
    lHip[0] + 0.2 * Math.cos(lHipAng),
    lHip[1] + 0.2 * Math.sin(lHipAng),
  ];
  const rKnee: [number, number] = [
    rHip[0] + 0.2 * Math.cos(rHipAng),
    rHip[1] + 0.2 * Math.sin(rHipAng),
  ];

  // Knee angle: angle(hip, knee, ankle).
  const lKneeBase = Math.atan2(lHip[1] - lKnee[1], lHip[0] - lKnee[0]);
  const rKneeBase = Math.atan2(rHip[1] - rKnee[1], rHip[0] - rKnee[0]);
  const lKneeAng = lKneeBase + rad(opts.leftKneeDeg ?? 180);
  const rKneeAng = rKneeBase - rad(opts.rightKneeDeg ?? 180);
  const lAnkle: [number, number] = [
    lKnee[0] + 0.2 * Math.cos(lKneeAng),
    lKnee[1] + 0.2 * Math.sin(lKneeAng),
  ];
  const rAnkle: [number, number] = [
    rKnee[0] + 0.2 * Math.cos(rKneeAng),
    rKnee[1] + 0.2 * Math.sin(rKneeAng),
  ];

  return {
    score: 0.95,
    keypoints: makeKeypoints({
      0: { x: 0.5, y: 0.15, score: 0.95 },
      5: { x: lShoulder[0], y: lShoulder[1], score: ls },
      6: { x: rShoulder[0], y: rShoulder[1], score: rs },
      7: { x: lElbow[0], y: lElbow[1], score: ls },
      8: { x: rElbow[0], y: rElbow[1], score: rs },
      9: { x: lWrist[0], y: lWrist[1], score: ls },
      10: { x: rWrist[0], y: rWrist[1], score: rs },
      11: { x: lHip[0], y: lHip[1], score: ls },
      12: { x: rHip[0], y: rHip[1], score: rs },
      13: { x: lKnee[0], y: lKnee[1], score: ls },
      14: { x: rKnee[0], y: rKnee[1], score: rs },
      15: { x: lAnkle[0], y: lAnkle[1], score: ls },
      16: { x: rAnkle[0], y: rAnkle[1], score: rs },
    }),
  };
}

describe("calculateJointAngles", () => {
  it("computes exact 90° and 180° joint angles from synthetic keypoints", () => {
    const pose = makePoseFromAngles({
      leftElbowDeg: 90,
      rightElbowDeg: 180,
      leftKneeDeg: 90,
      rightKneeDeg: 180,
      leftHipDeg: 180,
      rightHipDeg: 90,
      leftShoulderDeg: 90,
      rightShoulderDeg: 180,
    });

    const angles = calculateJointAngles(pose);
    expect(angles.leftElbow).toBeCloseTo(90, 1);
    expect(angles.rightElbow).toBeCloseTo(180, 1);
    expect(angles.leftKnee).toBeCloseTo(90, 1);
    expect(angles.rightKnee).toBeCloseTo(180, 1);
    expect(angles.leftHip).toBeCloseTo(180, 1);
    expect(angles.rightHip).toBeCloseTo(90, 1);
    expect(angles.leftShoulder).toBeCloseTo(90, 1);
    expect(angles.rightShoulder).toBeCloseTo(180, 1);
  });

  it("uses the higher-confidence visible side when one side is occluded in side profile", () => {
    const leftVisiblePose = makePoseFromAngles({
      leftElbowDeg: 90,
      rightElbowDeg: 170,
      leftKneeDeg: 95,
      rightKneeDeg: 175,
      leftScore: 0.92,
      rightScore: 0.15,
    });
    const anglesLeft = calculateJointAngles(leftVisiblePose);
    expect(anglesLeft.leftElbow).toBeCloseTo(90, 1);
    expect(anglesLeft.rightElbow).toBeCloseTo(90, 1);
    expect(anglesLeft.leftKnee).toBeCloseTo(95, 1);
    expect(anglesLeft.rightKnee).toBeCloseTo(95, 1);

    const rightVisiblePose = makePoseFromAngles({
      leftElbowDeg: 170,
      rightElbowDeg: 88,
      leftKneeDeg: 175,
      rightKneeDeg: 92,
      leftScore: 0.2,
      rightScore: 0.9,
    });
    const anglesRight = calculateJointAngles(rightVisiblePose);
    expect(anglesRight.leftElbow).toBeCloseTo(88, 1);
    expect(anglesRight.rightElbow).toBeCloseTo(88, 1);
    expect(anglesRight.leftKnee).toBeCloseTo(92, 1);
    expect(anglesRight.rightKnee).toBeCloseTo(92, 1);
  });
});

describe("computeSegmentAccuracy", () => {
  it("scores ideal form highly and marks all target joints as good", () => {
    const cases: Array<{ ex: string; angles: Record<string, number> }> = [
      {
        ex: "plank",
        angles: {
          leftShoulder: 165,
          rightShoulder: 165,
          leftHip: 170,
          rightHip: 170,
          leftKnee: 175,
          rightKnee: 175,
        },
      },
      {
        ex: "squat",
        angles: { leftKnee: 90, rightKnee: 90, leftHip: 115, rightHip: 115 },
      },
      {
        ex: "pushup",
        angles: { leftElbow: 90, rightElbow: 90, leftHip: 180, rightHip: 180 },
      },
      {
        ex: "lunge",
        angles: { leftKnee: 90, rightKnee: 120, leftHip: 150, rightHip: 150 },
      },
      {
        ex: "jumping-jack",
        angles: {
          leftShoulder: 180,
          rightShoulder: 180,
          leftKnee: 170,
          rightKnee: 170,
        },
      },
    ];

    for (const { ex, angles } of cases) {
      const result = computeSegmentAccuracy(angles, ex);
      expect(result.overall).toBeGreaterThanOrEqual(95);
      expect(result.issues).toEqual([]);
      for (const status of Object.values(result.jointStatuses)) {
        expect(status.status).toBe("good");
      }
    }
  });

  it("produces joint-specific cues and bad/warning statuses when off target", () => {
    const squatShallow = computeSegmentAccuracy(
      { leftKnee: 140, rightKnee: 140, leftHip: 115, rightHip: 115 },
      "squat"
    );
    expect(squatShallow.jointStatuses.leftKnee.status).toBe("bad");
    expect(squatShallow.jointStatuses.leftKnee.diff).toBe(50);
    expect(squatShallow.jointStatuses.leftKnee.cue).toBe("Go deeper into the squat");
    expect(squatShallow.issues).toContain("Go deeper into the squat");

    const pushupUnevenElbow = computeSegmentAccuracy(
      { leftElbow: 60, rightElbow: 90, leftHip: 180, rightHip: 180 },
      "pushup"
    );
    expect(pushupUnevenElbow.jointStatuses.leftElbow.status).toBe("bad");
    expect(pushupUnevenElbow.jointStatuses.leftElbow.cue).toBe(
      "Straighten your left elbow"
    );
    expect(pushupUnevenElbow.jointStatuses.rightElbow.status).toBe("good");

    const plankSag = computeSegmentAccuracy(
      {
        leftShoulder: 165,
        rightShoulder: 165,
        leftHip: 135,
        rightHip: 135,
        leftKnee: 175,
        rightKnee: 175,
      },
      "plank"
    );
    expect(plankSag.jointStatuses.leftHip.cue).toBe("Raise your hips slightly");

    const lungeShallow = computeSegmentAccuracy(
      { leftKnee: 145, rightKnee: 120, leftHip: 150, rightHip: 150 },
      "lunge"
    );
    expect(lungeShallow.jointStatuses.leftKnee.cue).toBe(
      "Bend your left knee more"
    );

    const jackLowArms = computeSegmentAccuracy(
      { leftShoulder: 110, rightShoulder: 180, leftKnee: 170, rightKnee: 170 },
      "jumping-jack"
    );
    expect(jackLowArms.jointStatuses.leftShoulder.cue).toBe(
      "Lift your left arm higher"
    );
    expect(jackLowArms.jointStatuses.rightShoulder.status).toBe("good");
  });

  it("evaluates 0° angles, ignores NaN/Infinity, and includes 0% evaluated segments in overall", () => {
    const zeroAngleRes = computeSegmentAccuracy(
      { leftElbow: 0, rightElbow: 90, leftHip: 180, rightHip: 180 },
      "pushup"
    );
    expect(zeroAngleRes.jointStatuses.leftElbow).toBeDefined();
    expect(zeroAngleRes.jointStatuses.leftElbow.angle).toBe(0);
    expect(zeroAngleRes.jointStatuses.leftElbow.status).toBe("bad");

    const nanFiltered = computeSegmentAccuracy(
      {
        leftKnee: Number.NaN,
        rightKnee: Number.POSITIVE_INFINITY,
        leftHip: 115,
        rightHip: 115,
      },
      "squat"
    );
    expect(nanFiltered.jointStatuses.leftKnee).toBeUndefined();
    expect(nanFiltered.jointStatuses.rightKnee).toBeUndefined();
    expect(nanFiltered.core).toBe(100);
    expect(nanFiltered.lowerBody).toBe(0);
    // Lower body had 0 evaluated joints, so overall equals core (100)
    expect(nanFiltered.overall).toBe(100);

    // Extreme knee error drives lowerBody to 0% while core is 100%; overall must average both -> 50%
    const zeroLowerSegment = computeSegmentAccuracy(
      { leftKnee: 0, rightKnee: 0, leftHip: 115, rightHip: 115 },
      "squat"
    );
    expect(zeroLowerSegment.core).toBe(100);
    expect(zeroLowerSegment.lowerBody).toBe(0);
    expect(zeroLowerSegment.overall).toBe(50);
  });
});

describe("createPoseEngine", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function stepFrames(
    engine: ReturnType<typeof createPoseEngine>,
    pose: Pose,
    count: number,
    accuracy01 = 1,
    dtMs = 50
  ) {
    let last = engine.update(pose, accuracy01);
    for (let i = 1; i < count; i++) {
      vi.advanceTimersByTime(dtMs);
      last = engine.update(pose, accuracy01);
    }
    vi.advanceTimersByTime(dtMs);
    return last;
  }

  it("counts squat reps cleanly, including when facing sideways with one leg occluded", () => {
    const engine = createPoseEngine("squat", {
      smoothingAlpha: 1,
      minAccuracyToCount: 0.8,
    });

    const topPose = makePoseFromAngles({
      leftKneeDeg: 175,
      rightKneeDeg: 100,
      leftScore: 0.95,
      rightScore: 0.1, // occluded far leg
    });
    const bottomPose = makePoseFromAngles({
      leftKneeDeg: 85,
      rightKneeDeg: 170,
      leftScore: 0.95,
      rightScore: 0.1, // occluded far leg
    });

    // 2 full reps
    stepFrames(engine, topPose, 2);
    stepFrames(engine, bottomPose, 3);
    let out = stepFrames(engine, topPose, 2);
    expect(out.repCount).toBe(1);

    stepFrames(engine, bottomPose, 3);
    out = stepFrames(engine, topPose, 2);
    expect(out.repCount).toBe(2);
  });

  it("counts pushup reps accurately", () => {
    const engine = createPoseEngine("pushup", {
      smoothingAlpha: 1,
      minAccuracyToCount: 0.8,
    });

    const topPose = makePoseFromAngles({
      leftElbowDeg: 175,
      rightElbowDeg: 175,
      leftHipDeg: 180,
      rightHipDeg: 180,
    });
    const bottomPose = makePoseFromAngles({
      leftElbowDeg: 88,
      rightElbowDeg: 88,
      leftHipDeg: 180,
      rightHipDeg: 180,
    });

    stepFrames(engine, topPose, 2);
    stepFrames(engine, bottomPose, 3);
    let out = stepFrames(engine, topPose, 2);
    expect(out.repCount).toBe(1);

    stepFrames(engine, bottomPose, 3);
    out = stepFrames(engine, topPose, 2);
    expect(out.repCount).toBe(2);
  });

  it("counts lunge reps over front/back knee flexion cycles", () => {
    const engine = createPoseEngine("lunge", {
      smoothingAlpha: 1,
      minAccuracyToCount: 0.8,
    });

    const standing = makePoseFromAngles({
      leftKneeDeg: 172,
      rightKneeDeg: 172,
      leftHipDeg: 170,
      rightHipDeg: 170,
    });
    const bottomLunge = makePoseFromAngles({
      leftKneeDeg: 90,
      rightKneeDeg: 120,
      leftHipDeg: 150,
      rightHipDeg: 150,
    });

    stepFrames(engine, standing, 2);
    stepFrames(engine, bottomLunge, 3);
    let out = stepFrames(engine, standing, 2);
    expect(out.repCount).toBe(1);

    stepFrames(engine, bottomLunge, 3);
    out = stepFrames(engine, standing, 2);
    expect(out.repCount).toBe(2);
  });

  it("counts jumping-jack reps over shoulder abduction cycles", () => {
    const engine = createPoseEngine("jumping-jack", {
      smoothingAlpha: 1,
      minAccuracyToCount: 0.8,
    });

    const closed = makePoseFromAngles({
      leftShoulderDeg: 20,
      rightShoulderDeg: 20,
      leftKneeDeg: 175,
      rightKneeDeg: 175,
    });
    const open = makePoseFromAngles({
      leftShoulderDeg: 165,
      rightShoulderDeg: 165,
      leftKneeDeg: 165,
      rightKneeDeg: 165,
    });

    stepFrames(engine, closed, 2);
    stepFrames(engine, open, 3);
    let out = stepFrames(engine, closed, 2);
    expect(out.repCount).toBe(1);

    stepFrames(engine, open, 3);
    out = stepFrames(engine, closed, 2);
    expect(out.repCount).toBe(2);
  });

  it("accumulates plank holdTimeMs only when accuracy gate and body line pass", () => {
    const engine = createPoseEngine("plank", {
      smoothingAlpha: 1,
      minAccuracyToCount: 0.8,
    });

    const goodPlank = makePoseFromAngles({
      leftHipDeg: 175,
      rightHipDeg: 175,
    });
    const saggingPlank = makePoseFromAngles({
      leftHipDeg: 135,
      rightHipDeg: 135,
    });

    // First frame establishes timestamp, next 5 frames at 100ms = 500ms hold
    let out = stepFrames(engine, goodPlank, 6, 1, 100);
    expect(out.phase).toBe("holding");
    expect(out.holdTimeMs).toBe(500);

    // Sagging plank does not add hold time
    out = stepFrames(engine, saggingPlank, 4, 1, 100);
    expect(out.holdTimeMs).toBe(500);
    expect(out.suggestions.length).toBeGreaterThan(0);

    // Low accuracy gate switches phase to adjusting and pauses hold timer
    out = stepFrames(engine, goodPlank, 3, 0.5, 100);
    expect(out.phase).toBe("adjusting");
    expect(out.holdTimeMs).toBe(500);
  });

  it("transitions cleanly through top -> descending -> bottom -> ascending -> top and ignores half-reps", () => {
    const engine = createPoseEngine("squat", {
      smoothingAlpha: 1,
      minAccuracyToCount: 0.8,
    });

    const topPose = makePoseFromAngles({ leftKneeDeg: 175, rightKneeDeg: 175 });
    const midPose = makePoseFromAngles({ leftKneeDeg: 105, rightKneeDeg: 105 });
    const bottomPose = makePoseFromAngles({ leftKneeDeg: 85, rightKneeDeg: 85 });

    // Start at top
    let out = engine.update(topPose, 1, 1000);
    expect(out.phase).toBe("top");

    // Partial descent enters descending phase without setting wasBelow
    out = engine.update(midPose, 1, 1050);
    expect(out.phase).toBe("descending");

    // Aborting half-rep back to top must not increment repCount
    out = engine.update(topPose, 1, 1100);
    expect(out.phase).toBe("top");
    expect(out.repCount).toBe(0);

    // Full rep cycle: top -> descending -> bottom (hold >= 80ms) -> ascending -> top
    out = engine.update(midPose, 1, 1150);
    expect(out.phase).toBe("descending");

    out = engine.update(bottomPose, 1, 1200);
    expect(out.phase).toBe("bottom");
    out = engine.update(bottomPose, 1, 1300);
    expect(out.phase).toBe("bottom");

    out = engine.update(midPose, 1, 1350);
    expect(out.phase).toBe("ascending");

    out = engine.update(topPose, 1, 1400);
    expect(out.phase).toBe("top");
    expect(out.repCount).toBe(1);
  });
});
