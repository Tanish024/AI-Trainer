export type AngleTargets = {
  // degrees target values for key joints
  // keys correspond to calculateJointAngles() result keys
  targets: Partial<Record<
    | 'leftElbow'
    | 'rightElbow'
    | 'leftShoulder'
    | 'rightShoulder'
    | 'leftHip'
    | 'rightHip'
    | 'leftKnee'
    | 'rightKnee',
    number
  >>;
  // allowed absolute error per joint (degrees)
  tolerance: number;
};

export const EXERCISE_ANGLES: Record<string, AngleTargets> = {
  plank: {
    targets: {
      leftShoulder: 165,
      rightShoulder: 165,
      leftHip: 170,
      rightHip: 170,
      leftKnee: 175,
      rightKnee: 175,
    },
    tolerance: 12,
  },

  squat: {
    // bottom position indicative targets: knees ~ 90, hip angle ~ 115 (parallel squat)
    targets: {
      leftKnee: 90,
      rightKnee: 90,
      leftHip: 115,
      rightHip: 115,
    },
    tolerance: 15,
  },

  pushup: {
    // elbows ~90 at bottom; back line straight (~180 hips)
    targets: {
      leftElbow: 90,
      rightElbow: 90,
      leftHip: 180,
      rightHip: 180,
    },
    tolerance: 10,
  },

  lunge: {
    // front knee ~90, back knee more open ~120
    targets: {
      leftKnee: 90,
      rightKnee: 120,
      leftHip: 150,
      rightHip: 150,
    },
    tolerance: 15,
  },

  'jumping-jack': {
    // arms overhead ~180, knees softly extended ~170
    targets: {
      leftShoulder: 180,
      rightShoulder: 180,
      leftKnee: 170,
      rightKnee: 170,
    },
    tolerance: 20,
  },
};

export type JointStatus = {
  angle: number;
  target: number;
  diff: number;
  status: 'good' | 'warning' | 'bad';
  cue?: string;
};

export type SegmentScores = {
  overall: number;
  upperBody: number;
  core: number;
  lowerBody: number;
  issues: string[];
  jointStatuses: Record<string, JointStatus>;
};

function getJointCue(
  joint: string,
  cur: number,
  target: number,
  exerciseKey: string
): string {
  const lower = joint.toLowerCase();
  const side = lower.startsWith('left') ? 'left' : lower.startsWith('right') ? 'right' : '';

  if (lower.includes('hip')) {
    if (cur < target) {
      if (exerciseKey === 'squat' || exerciseKey === 'lunge') {
        return 'Keep your chest up';
      }
      return 'Raise your hips slightly';
    }
    return exerciseKey === 'squat' ? 'Hinge slightly at your hips' : 'Lower your hips';
  }

  if (lower.includes('knee')) {
    if (cur > target) {
      if (exerciseKey === 'squat') {
        return 'Go deeper into the squat';
      }
      return side ? `Bend your ${side} knee more` : 'Bend your knees more';
    }
    if (target >= 160) {
      return side ? `Straighten your ${side} knee` : 'Straighten your knees';
    }
    return side ? `Ease up slightly on your ${side} knee` : 'Ease up slightly on your knees';
  }

  if (lower.includes('elbow')) {
    if (cur < target) {
      return side ? `Straighten your ${side} elbow` : 'Straighten your elbows';
    }
    return side ? `Bend your ${side} elbow more` : 'Bend your elbows more';
  }

  if (lower.includes('shoulder')) {
    if (cur < target) {
      return side ? `Lift your ${side} arm higher` : 'Lift your arms higher';
    }
    return side ? `Lower your ${side} arm slightly` : 'Lower your arms slightly';
  }

  return 'Adjust your posture';
}

// Compute per-segment accuracy from current joint angles vs targets with tolerance window
export function computeSegmentAccuracy(
  currentAngles: Record<string, number>,
  exerciseKey: string
): SegmentScores {
  const cfg = EXERCISE_ANGLES[exerciseKey] || EXERCISE_ANGLES['plank'];
  const tol = cfg.tolerance;

  const scores: Record<string, number[]> = {
    upper: [],
    core: [],
    lower: [],
  };

  const issues: string[] = [];
  const jointStatuses: Record<string, JointStatus> = {};

  const pushScore = (name: string, pct: number) => {
    const n = name.toLowerCase();
    if (n.includes('shoulder') || n.includes('elbow')) scores.upper.push(pct);
    else if (n.includes('hip')) scores.core.push(pct);
    else if (n.includes('knee')) scores.lower.push(pct);
  };

  for (const [joint, target] of Object.entries(cfg.targets)) {
    const raw = currentAngles[joint];
    if (raw === undefined || !Number.isFinite(raw) || target === undefined) continue;
    const cur = raw;
    const err = Math.abs(cur - target);
    let pct: number;
    if (err <= tol) {
      const inside = 1 - err / tol;
      pct = 0.85 + 0.15 * inside;
    } else {
      const scale = (err - tol) / tol;
      pct = 0.85 * Math.exp(-1.5 * scale * scale);
    }
    pushScore(joint, pct);

    let status: JointStatus['status'] = 'good';
    let cue: string | undefined;

    if (err > tol) {
      status = err > tol * 1.8 ? 'bad' : 'warning';
      cue = getJointCue(joint, cur, target, exerciseKey);
      if (!issues.includes(cue)) {
        issues.push(cue);
      }
    }

    jointStatuses[joint] = {
      angle: Math.round(cur),
      target,
      diff: Math.round(err),
      status,
      ...(cue ? { cue } : {}),
    };
  }

  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

  const upper = avg(scores.upper) * 100;
  const core = avg(scores.core) * 100;
  const lower = avg(scores.lower) * 100;
  const present: number[] = [];
  if (scores.upper.length > 0) present.push(upper);
  if (scores.core.length > 0) present.push(core);
  if (scores.lower.length > 0) present.push(lower);
  const overall = present.length ? present.reduce((a, b) => a + b, 0) / present.length : 0;

  return {
    overall: Math.round(overall),
    upperBody: Math.round(upper),
    core: Math.round(core),
    lowerBody: Math.round(lower),
    issues,
    jointStatuses,
  };
}
