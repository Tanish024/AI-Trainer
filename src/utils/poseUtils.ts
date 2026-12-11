import { Keypoint, Pose, AccuracyMetrics } from '../types/pose';
import type { JointStatus } from '../analysis/exerciseAngles';

export const KEYPOINT_CONNECTIONS = [
  [0, 1], [0, 2], [1, 3], [2, 4],
  [5, 6], [5, 7], [7, 9], [6, 8], [8, 10],
  [5, 11], [6, 12], [11, 12],
  [11, 13], [13, 15], [12, 14], [14, 16]
];

export const KEYPOINT_NAMES: string[] = [
  'nose','leftEye','rightEye','leftEar','rightEar','leftShoulder','rightShoulder','leftElbow','rightElbow','leftWrist','rightWrist','leftHip','rightHip','leftKnee','rightKnee','leftAnkle','rightAnkle'
];

export const UPPER_BODY_KEYPOINTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const LOWER_BODY_KEYPOINTS = [11, 12, 13, 14, 15, 16];
export const CORE_KEYPOINTS = [5, 6, 11, 12];

export function calculateEuclideanDistance(
  point1: Keypoint,
  point2: Keypoint
): number {
  const dx = point1.x - point2.x;
  const dy = point1.y - point2.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// Calculate Euclidean distance after normalizing pixel coordinates by width/height.
// Expects normalized [0..1] coordinates by default; pass normalized = false for pixel coordinates.
export function calculateNormalizedDistance(
  p1: Keypoint,
  p2: Keypoint,
  width: number,
  height: number,
  normalized: boolean = true
): number {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  const a = normalized ? { x: p1.x, y: p1.y } : { x: p1.x / safeW, y: p1.y / safeH };
  const b = normalized ? { x: p2.x, y: p2.y } : { x: p2.x / safeW, y: p2.y / safeH };
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function calculateAngle(
  point1: Keypoint,
  point2: Keypoint,
  point3: Keypoint
): number {
  const vector1 = {
    x: point1.x - point2.x,
    y: point1.y - point2.y
  };

  const vector2 = {
    x: point3.x - point2.x,
    y: point3.y - point2.y
  };

  const dotProduct = vector1.x * vector2.x + vector1.y * vector2.y;

  const magnitude1 = Math.sqrt(vector1.x * vector1.x + vector1.y * vector1.y);
  const magnitude2 = Math.sqrt(vector2.x * vector2.x + vector2.y * vector2.y);

  if (magnitude1 === 0 || magnitude2 === 0) return 0;

  const cosAngle = dotProduct / (magnitude1 * magnitude2);
  const angleRad = Math.acos(Math.max(-1, Math.min(1, cosAngle)));
  const angleDeg = (angleRad * 180) / Math.PI;

  return angleDeg;
}

function tripletConfidence(p1?: Keypoint, p2?: Keypoint, p3?: Keypoint): number {
  if (!p1 || !p2 || !p3) return 0;
  return ((p1.score ?? 1) + (p2.score ?? 1) + (p3.score ?? 1)) / 3;
}

function resolveBilateralAngles(
  kp: Keypoint[],
  leftTriple: [number, number, number],
  rightTriple: [number, number, number]
): { left: number; right: number } {
  const l1 = kp[leftTriple[0]];
  const l2 = kp[leftTriple[1]];
  const l3 = kp[leftTriple[2]];
  const r1 = kp[rightTriple[0]];
  const r2 = kp[rightTriple[1]];
  const r3 = kp[rightTriple[2]];

  const leftValid = Boolean(l1 && l2 && l3);
  const rightValid = Boolean(r1 && r2 && r3);

  const leftRaw = leftValid ? calculateAngle(l1, l2, l3) : 0;
  const rightRaw = rightValid ? calculateAngle(r1, r2, r3) : 0;

  const leftConf = tripletConfidence(l1, l2, l3);
  const rightConf = tripletConfidence(r1, r2, r3);

  // In side-profile camera views, mirror the clearly visible limb onto an occluded opposite limb
  if (leftConf < 0.45 && rightConf >= 0.5 && rightRaw > 0) {
    return { left: rightRaw, right: rightRaw };
  }
  if (rightConf < 0.45 && leftConf >= 0.5 && leftRaw > 0) {
    return { left: leftRaw, right: leftRaw };
  }

  return { left: leftRaw, right: rightRaw };
}

export function calculateJointAngles(pose: Pose): Record<string, number> {
  const kp = pose.keypoints;
  const elbow = resolveBilateralAngles(kp, [5, 7, 9], [6, 8, 10]);
  const shoulder = resolveBilateralAngles(kp, [7, 5, 11], [8, 6, 12]);
  const hip = resolveBilateralAngles(kp, [5, 11, 13], [6, 12, 14]);
  const knee = resolveBilateralAngles(kp, [11, 13, 15], [12, 14, 16]);
  const armpit = resolveBilateralAngles(kp, [11, 5, 7], [12, 6, 8]);

  return {
    leftElbow: elbow.left,
    rightElbow: elbow.right,
    leftShoulder: shoulder.left,
    rightShoulder: shoulder.right,
    leftHip: hip.left,
    rightHip: hip.right,
    leftKnee: knee.left,
    rightKnee: knee.right,
    // Additional key exercise joints
    leftAnkle: kp[13] && kp[15] && kp[16] ? calculateAngle(kp[13], kp[15], kp[16]) : 0,
    rightAnkle: kp[14] && kp[16] && kp[15] ? calculateAngle(kp[14], kp[16], kp[15]) : 0,
    leftArmpit: armpit.left,
    rightArmpit: armpit.right,
    torsoLean: hip.left, // shoulder-hip-knee (for posture)
    neckTilt: kp[0] && kp[5] && kp[6] ? calculateAngle(kp[5], kp[0], kp[6]) : 0 // leftShoulder-nose-rightShoulder
  };
}

// Enhanced angle calculation for real-time feedback
export function calculateKeyExerciseAngles(pose: Pose): Record<string, { angle: number; confidence: number; isValid: boolean }> {
  const kp = pose.keypoints;
  const results: Record<string, { angle: number; confidence: number; isValid: boolean }> = {};
  
  const angleData = [
    { name: 'leftElbow', points: [5, 7, 9], minConfidence: 0.7 },
    { name: 'rightElbow', points: [6, 8, 10], minConfidence: 0.7 },
    { name: 'leftShoulder', points: [7, 5, 11], minConfidence: 0.6 },
    { name: 'rightShoulder', points: [8, 6, 12], minConfidence: 0.6 },
    { name: 'leftHip', points: [5, 11, 13], minConfidence: 0.8 },
    { name: 'rightHip', points: [6, 12, 14], minConfidence: 0.8 },
    { name: 'leftKnee', points: [11, 13, 15], minConfidence: 0.7 },
    { name: 'rightKnee', points: [12, 14, 16], minConfidence: 0.7 }
  ];
  
  angleData.forEach(({ name, points, minConfidence }) => {
    const [p1Idx, p2Idx, p3Idx] = points;
    const p1 = kp[p1Idx];
    const p2 = kp[p2Idx];
    const p3 = kp[p3Idx];
    
    if (p1 && p2 && p3) {
      const avgConfidence = ((p1.score || 0) + (p2.score || 0) + (p3.score || 0)) / 3;
      const isValid = avgConfidence >= minConfidence;
      const angle = isValid ? calculateAngle(p1, p2, p3) : 0;
      
      results[name] = {
        angle,
        confidence: avgConfidence,
        isValid
      };
    } else {
      results[name] = {
        angle: 0,
        confidence: 0,
        isValid: false
      };
    }
  });
  
  return results;
}

// Angle triples to render (index-based: [p1, pivot, p3])
export const ANGLE_TRIPLES: Record<string, [number, number, number]> = {
  leftElbow: [5, 7, 9],
  rightElbow: [6, 8, 10],
  leftShoulder: [7, 5, 11],
  rightShoulder: [8, 6, 12],
  leftHip: [5, 11, 13],
  rightHip: [6, 12, 14],
  leftKnee: [11, 13, 15],
  rightKnee: [12, 14, 16]
};

// Draws the two lines used for angle measurement and labels the angle value near the pivot.
export function drawAngleLines(
  ctx: CanvasRenderingContext2D,
  p1: Keypoint,
  pivot: Keypoint,
  p3: Keypoint,
  label: string,
  color: string,
  width: number,
  height: number,
  normalized: boolean = true
) {
  const toCanvas = (pt: Keypoint) => ({
    x: normalized ? pt.x * width : pt.x,
    y: normalized ? pt.y * height : pt.y
  });
  const a = toCanvas(p1);
  const b = toCanvas(pivot);
  const c = toCanvas(p3);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;

  // Lines to pivot
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(a.x, a.y);
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.stroke();

  // Angle label
  const angle = Math.round(calculateAngle(p1, pivot, p3));
  const labelX = b.x + 8;
  const labelY = b.y - 8;
  ctx.fillStyle = color;
  ctx.font = 'bold 12px ui-sans-serif, system-ui';
  ctx.fillText(`${label}: ${angle}°`, labelX, Math.max(12, labelY));
  ctx.restore();
}

// Draw standard set of joint angle lines and labels for a given pose.
export function drawJointAnglesOverlay(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  width: number,
  height: number,
  color: string,
  normalized: boolean = true
) {
  const kp = pose.keypoints;
  (Object.entries(ANGLE_TRIPLES) as [string, [number, number, number]][]).forEach(([name, [i1, ip, i3]]) => {
    const p1 = kp[i1];
    const pivot = kp[ip];
    const p3 = kp[i3];
    if (!p1 || !pivot || !p3) return;
    if ((p1.score || 0) < 0.2 || (pivot.score || 0) < 0.2 || (p3.score || 0) < 0.2) return;
    drawAngleLines(ctx, p1, pivot, p3, name, color, width, height, normalized);
  });
}

// Compute per-keypoint normalized distances and aggregate mean distance.
export function calculatePoseDistances(
  a: Pose,
  b: Pose,
  width: number,
  height: number,
  normalized: boolean = true
): { perKeypoint: number[]; mean: number } {
  const len = Math.min(a.keypoints.length, b.keypoints.length);
  const distances: number[] = [];
  for (let i = 0; i < len; i++) {
    const d = calculateNormalizedDistance(a.keypoints[i], b.keypoints[i], width, height, normalized);
    distances.push(d);
  }
  const mean = distances.length ? distances.reduce((x, y) => x + y, 0) / distances.length : 0;
  return { perKeypoint: distances, mean };
}

export function normalizePose(
  pose: Pose,
  width: number,
  height: number,
  normalized: boolean = true
): Pose {
  if (normalized) return pose;
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  return {
    ...pose,
    keypoints: pose.keypoints.map(kp => ({
      ...kp,
      x: kp.x / safeW,
      y: kp.y / safeH
    }))
  };
}

export function calculatePoseAccuracy(
  userPose: Pose | null,
  referencePose: Pose | null
): AccuracyMetrics {
  if (!userPose || !referencePose) {
    return { overall: 0, upperBody: 0, lowerBody: 0, core: 0 };
  }

  const calculateRegionAccuracy = (keypointIndices: number[]): number => {
    let totalDistance = 0;
    let validPoints = 0;

    keypointIndices.forEach(idx => {
      const userKp = userPose.keypoints[idx];
      const refKp = referencePose.keypoints[idx];

      if (userKp && refKp && (userKp.score || 0) > 0.3 && (refKp.score || 0) > 0.3) {
        const distance = calculateEuclideanDistance(userKp, refKp);
        totalDistance += distance;
        validPoints++;
      }
    });

    if (validPoints === 0) return 0;

    const avgDistance = totalDistance / validPoints;
    const maxDistance = 0.3;
    const accuracy = Math.max(0, Math.min(100, (1 - avgDistance / maxDistance) * 100));
    return accuracy;
  };

  const calculateAngleAccuracy = (): number => {
    try {
      const userAngles = calculateJointAngles(userPose);
      const refAngles = calculateJointAngles(referencePose);

      const jointNames = Object.keys(userAngles);
      let totalAngleDiff = 0;
      let validJoints = 0;

      jointNames.forEach(joint => {
        const userAngle = userAngles[joint];
        const refAngle = refAngles[joint];

        if (userAngle > 0 && refAngle > 0) {
          const angleDiff = Math.abs(userAngle - refAngle);
          totalAngleDiff += angleDiff;
          validJoints++;
        }
      });

      if (validJoints === 0) return 0;

      const avgAngleDiff = totalAngleDiff / validJoints;
      const maxAngleDiff = 45;
      const angleAccuracy = Math.max(0, Math.min(100, (1 - avgAngleDiff / maxAngleDiff) * 100));

      return angleAccuracy;
    } catch {
      return 0;
    }
  };

  const distanceUpperBody = calculateRegionAccuracy(UPPER_BODY_KEYPOINTS);
  const distanceLowerBody = calculateRegionAccuracy(LOWER_BODY_KEYPOINTS);
  const distanceCore = calculateRegionAccuracy(CORE_KEYPOINTS);
  const angleAccuracy = calculateAngleAccuracy();

  const upperBody = (distanceUpperBody * 0.7) + (angleAccuracy * 0.3);
  const lowerBody = (distanceLowerBody * 0.7) + (angleAccuracy * 0.3);
  const core = (distanceCore * 0.7) + (angleAccuracy * 0.3);
  const overall = (upperBody + lowerBody + core) / 3;

  return { overall, upperBody, lowerBody, core };
}

export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  color: string = '#39FF14',
  width: number,
  height: number,
  normalized: boolean = true
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.fillStyle = color;

  KEYPOINT_CONNECTIONS.forEach(([i, j]) => {
    const kp1 = pose.keypoints[i];
    const kp2 = pose.keypoints[j];

    if (kp1 && kp2 && (kp1.score || 0) > 0.2 && (kp2.score || 0) > 0.2) {
      ctx.beginPath();
      const x1 = normalized ? kp1.x * width : kp1.x;
      const y1 = normalized ? kp1.y * height : kp1.y;
      const x2 = normalized ? kp2.x * width : kp2.x;
      const y2 = normalized ? kp2.y * height : kp2.y;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  });

  pose.keypoints.forEach(kp => {
    if ((kp.score || 0) > 0.2) {
      ctx.beginPath();
      const cx = normalized ? kp.x * width : kp.x;
      const cy = normalized ? kp.y * height : kp.y;
      ctx.arc(cx, cy, 5, 0, 2 * Math.PI);
      ctx.fill();
    }
  });
}

const STATUS_COLORS: Record<JointStatus['status'], string> = {
  good: '#22c55e',
  warning: '#f59e0b',
  bad: '#ef4444',
};

const KEYPOINT_TO_JOINT: Record<number, string> = {
  5: 'leftShoulder',
  6: 'rightShoulder',
  7: 'leftElbow',
  8: 'rightElbow',
  11: 'leftHip',
  12: 'rightHip',
  13: 'leftKnee',
  14: 'rightKnee',
};

function getConnectionJointKeys(i: number, j: number): string[] {
  const key = `${Math.min(i, j)}-${Math.max(i, j)}`;
  switch (key) {
    case '5-6':
      return ['leftShoulder', 'rightShoulder'];
    case '5-7':
      return ['leftElbow', 'leftShoulder'];
    case '7-9':
      return ['leftElbow'];
    case '6-8':
      return ['rightElbow', 'rightShoulder'];
    case '8-10':
      return ['rightElbow'];
    case '5-11':
      return ['leftHip', 'leftShoulder'];
    case '6-12':
      return ['rightHip', 'rightShoulder'];
    case '11-12':
      return ['leftHip', 'rightHip'];
    case '11-13':
      return ['leftKnee', 'leftHip'];
    case '13-15':
      return ['leftKnee'];
    case '12-14':
      return ['rightKnee', 'rightHip'];
    case '14-16':
      return ['rightKnee'];
    default:
      return [];
  }
}

function pickWorstStatusColor(
  jointKeys: string[],
  jointStatuses: Record<string, JointStatus>,
  fallbackColor: string
): string {
  const rank: Record<JointStatus['status'], number> = { good: 1, warning: 2, bad: 3 };
  let worst: JointStatus['status'] | null = null;
  for (const k of jointKeys) {
    const st = jointStatuses[k]?.status;
    if (st && (!worst || rank[st] > rank[worst])) {
      worst = st;
    }
  }
  return worst ? STATUS_COLORS[worst] : fallbackColor;
}

/**
 * Mirror a Pose horizontally across the X axis (defaults to normalized 0..1; pass normalized = false and width for pixels).
 */
export function mirrorPoseX(pose: Pose, width?: number, normalized: boolean = true): Pose {
  return {
    ...pose,
    keypoints: pose.keypoints.map((kp) => ({
      ...kp,
      x: !normalized && width ? width - kp.x : 1 - kp.x,
    })),
  };
}

/**
 * Draw a color-coded skeleton and live joint angle arcs/readouts using per-joint evaluation statuses.
 */
export function drawJudgedSkeleton(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  jointStatuses: Record<string, JointStatus>,
  width: number,
  height: number,
  options: { fallbackColor?: string; showAngles?: boolean; normalized?: boolean } = {}
): void {
  const { fallbackColor = '#38bdf8', showAngles = true, normalized = true } = options;
  const kp = pose.keypoints;

  const toCanvas = (pt: Keypoint) => ({
    x: normalized ? pt.x * width : pt.x,
    y: normalized ? pt.y * height : pt.y,
  });

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Draw per-limb segments colored by worst associated joint status
  KEYPOINT_CONNECTIONS.forEach(([i, j]) => {
    const kp1 = kp[i];
    const kp2 = kp[j];
    if (!kp1 || !kp2 || (kp1.score || 0) <= 0.2 || (kp2.score || 0) <= 0.2) return;

    const p1 = toCanvas(kp1);
    const p2 = toCanvas(kp2);
    const segColor = pickWorstStatusColor(getConnectionJointKeys(i, j), jointStatuses, fallbackColor);

    ctx.strokeStyle = segColor;
    ctx.lineWidth = 4;
    ctx.shadowColor = `${segColor}88`;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  });

  ctx.shadowBlur = 0;

  // 2. Draw angle arcs & live angle pills for judged joints
  if (showAngles) {
    (Object.entries(ANGLE_TRIPLES) as [string, [number, number, number]][]).forEach(
      ([jointName, [i1, ip, i3]]) => {
        const status = jointStatuses[jointName];
        if (!status) return;

        const kp1 = kp[i1];
        const kpPivot = kp[ip];
        const kp3 = kp[i3];
        if (!kp1 || !kpPivot || !kp3) return;
        if ((kp1.score || 0) <= 0.2 || (kpPivot.score || 0) <= 0.2 || (kp3.score || 0) <= 0.2) {
          return;
        }

        const p1 = toCanvas(kp1);
        const pivot = toCanvas(kpPivot);
        const p3 = toCanvas(kp3);
        const color = STATUS_COLORS[status.status];

        const a1 = Math.atan2(p1.y - pivot.y, p1.x - pivot.x);
        const a2 = Math.atan2(p3.y - pivot.y, p3.x - pivot.x);
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        const anticlockwise = diff < 0;

        ctx.fillStyle = `${color}2b`;
        ctx.beginPath();
        ctx.moveTo(pivot.x, pivot.y);
        ctx.arc(pivot.x, pivot.y, 20, a1, a2, anticlockwise);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pivot.x, pivot.y, 20, a1, a2, anticlockwise);
        ctx.stroke();

        // Crisp pill badge with live angle
        const label = `${Math.round(status.angle)}°`;
        ctx.font = 'bold 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
        const textW = ctx.measureText(label).width;
        const pillW = textW + 12;
        const pillH = 20;
        const pillX = Math.max(4, Math.min(width - pillW - 4, pivot.x + 10));
        const pillY = Math.max(4, Math.min(height - pillH - 4, pivot.y - 24));

        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        const r = Math.min(6, pillW / 2, pillH / 2);
        ctx.beginPath();
        ctx.moveTo(pillX + r, pillY);
        ctx.lineTo(pillX + pillW - r, pillY);
        ctx.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + r);
        ctx.lineTo(pillX + pillW, pillY + pillH - r);
        ctx.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - r, pillY + pillH);
        ctx.lineTo(pillX + r, pillY + pillH);
        ctx.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + pillH - r);
        ctx.lineTo(pillX, pillY + r);
        ctx.quadraticCurveTo(pillX, pillY, pillX + r, pillY);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = status.status === 'good' ? '#dcfce7' : status.status === 'warning' ? '#fef3c7' : '#fee2e2';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + 6, pillY + pillH / 2);
      }
    );
  }

  // 3. Draw individual joint nodes
  kp.forEach((pt, idx) => {
    if ((pt.score || 0) <= 0.2) return;
    const { x, y } = toCanvas(pt);
    const jointName = KEYPOINT_TO_JOINT[idx];
    const jointColor =
      jointName && jointStatuses[jointName]
        ? STATUS_COLORS[jointStatuses[jointName].status]
        : fallbackColor;

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, 2 * Math.PI);
    ctx.fill();

    ctx.fillStyle = jointColor;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, 2 * Math.PI);
    ctx.fill();
  });

  ctx.restore();
}

// Render all keypoints with their index and optional name for debugging alignment/scaling issues.
export function drawKeypointDebug(
  ctx: CanvasRenderingContext2D,
  pose: Pose,
  width: number,
  height: number,
  options: { showNames?: boolean; minScore?: number; color?: string; normalized?: boolean } = {}
) {
  const { showNames = false, minScore = 0.0, color = '#ff69b4', normalized = true } = options;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.font = 'bold 11px ui-sans-serif, system-ui';
  pose.keypoints.forEach((kp, idx) => {
    const sc = kp.score ?? 0;
    if (sc < minScore) return;
    const x = normalized ? kp.x * width : kp.x;
    const y = normalized ? kp.y * height : kp.y;
    // dot
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
    // label
    const name = kp.name || KEYPOINT_NAMES[idx] || String(idx);
    const text = showNames ? `${idx}:${name}` : `${idx}`;
    ctx.fillText(text, x + 6, Math.max(10, y - 6));
  });
  ctx.restore();
}

export function getMotivationalMessage(accuracy: number): string {
  if (accuracy >= 90) return "Perfect form! 🔥";
  if (accuracy >= 80) return "Excellent work!";
  if (accuracy >= 70) return "Great job! Keep it up!";
  if (accuracy >= 60) return "Good effort! Minor adjustments needed";
  if (accuracy >= 50) return "You're getting there!";
  return "Focus on matching the trainer's position";
}

// Per-joint angle diffs between two poses
export function calculatePerJointAngleDiffs(
  a: Pose,
  b: Pose
): Record<string, number> {
  const aAngles = calculateJointAngles(a);
  const bAngles = calculateJointAngles(b);
  const result: Record<string, number> = {};
  for (const name of Object.keys(ANGLE_TRIPLES)) {
    const aVal = (aAngles as Record<string, number>)[name] ?? 0;
    const bVal = (bAngles as Record<string, number>)[name] ?? 0;
    const diff = Math.abs(aVal - bVal);
    result[name] = isFinite(diff) ? diff : 0;
  }
  return result;
}

export type AngleWeights = Partial<Record<keyof ReturnType<typeof calculateJointAngles>, number>>;

// Weighted angle-only accuracy score (0..100). Higher weight increases influence.
export function calculateAngleWeightedAccuracy(
  user: Pose | null,
  ref: Pose | null,
  weights?: AngleWeights,
  maxAngleDiff: number = 45
): number {
  if (!user || !ref) return 0;
  const diffs = calculatePerJointAngleDiffs(user, ref);
  const defaultWeights: Record<string, number> = {
    leftElbow: 1.5,
    rightElbow: 1.5,
    leftKnee: 1.5,
    rightKnee: 1.5,
    leftShoulder: 1,
    rightShoulder: 1,
    leftHip: 1,
    rightHip: 1
  };
  const w: Record<string, number> = {
    ...defaultWeights,
    ...(weights as Record<string, number> | undefined),
  };
  let sumW = 0;
  let accum = 0;
  for (const [joint, diff] of Object.entries(diffs)) {
    const weight = w[joint] ?? 1;
    sumW += weight;
    const acc = Math.max(0, Math.min(1, 1 - diff / maxAngleDiff)); // 0..1
    accum += acc * weight;
  }
  if (sumW === 0) return 0;
  return Math.round((accum / sumW) * 100);
}

export interface PoseMatchJointAccuracyInput {
  similarity: number;
  feedback: string;
  severity: 'excellent' | 'good' | 'needs_improvement' | 'poor';
}

export interface PoseMatchJointDetail {
  jointName: string;
  userAngle: number;
  trainerAngle: number;
  angleDifference: number;
  accuracy: number;
  confidence: number;
  feedback: string;
  severity: 'excellent' | 'good' | 'minor' | 'moderate' | 'major';
}

export type JointAccuracyDetails = PoseMatchJointDetail;

interface JointGroupSpec {
  leftKey: keyof typeof ANGLE_TRIPLES;
  rightKey: keyof typeof ANGLE_TRIPLES;
  keypointIndices: [number, number];
}

const POSE_MATCH_JOINT_GROUPS: Record<string, JointGroupSpec> = {
  shoulders: { leftKey: 'leftShoulder', rightKey: 'rightShoulder', keypointIndices: [5, 6] },
  elbows: { leftKey: 'leftElbow', rightKey: 'rightElbow', keypointIndices: [7, 8] },
  hips: { leftKey: 'leftHip', rightKey: 'rightHip', keypointIndices: [11, 12] },
  knees: { leftKey: 'leftKnee', rightKey: 'rightKnee', keypointIndices: [13, 14] },
};

function hasValidTriplet(pose: Pose, triple: [number, number, number]): boolean {
  const [i0, i1, i2] = triple;
  const kp0 = pose.keypoints[i0];
  const kp1 = pose.keypoints[i1];
  const kp2 = pose.keypoints[i2];
  if (!kp0 || !kp1 || !kp2) return false;
  if (
    !Number.isFinite(kp0.x) || !Number.isFinite(kp0.y) ||
    !Number.isFinite(kp1.x) || !Number.isFinite(kp1.y) ||
    !Number.isFinite(kp2.x) || !Number.isFinite(kp2.y)
  ) {
    return false;
  }
  const s0 = kp0.score ?? 1;
  const s1 = kp1.score ?? 1;
  const s2 = kp2.score ?? 1;
  return s0 > 0 && s1 > 0 && s2 > 0;
}

function getComparableGroupAngle(
  pose: Pose,
  angles: Record<string, number>,
  spec: JointGroupSpec
): number | null {
  const values: number[] = [];
  const leftVal = angles[spec.leftKey];
  if (
    hasValidTriplet(pose, ANGLE_TRIPLES[spec.leftKey]) &&
    typeof leftVal === 'number' &&
    Number.isFinite(leftVal)
  ) {
    values.push(leftVal);
  }
  const rightVal = angles[spec.rightKey];
  if (
    hasValidTriplet(pose, ANGLE_TRIPLES[spec.rightKey]) &&
    typeof rightVal === 'number' &&
    Number.isFinite(rightVal)
  ) {
    values.push(rightVal);
  }
  if (values.length === 0) return null;
  return values.reduce((sum, val) => sum + val, 0) / values.length;
}

function getGroupVisibilityConfidence(
  userPose: Pose,
  referencePose: Pose,
  keypointIndices: [number, number]
): number {
  const scores: number[] = [];
  for (const idx of keypointIndices) {
    const us = userPose.keypoints[idx]?.score;
    if (typeof us === 'number' && Number.isFinite(us)) {
      scores.push(Math.max(0, Math.min(1, us)));
    }
    const ts = referencePose.keypoints[idx]?.score;
    if (typeof ts === 'number' && Number.isFinite(ts)) {
      scores.push(Math.max(0, Math.min(1, ts)));
    }
  }
  if (scores.length === 0) return 0;
  return scores.reduce((sum, val) => sum + val, 0) / scores.length;
}

/**
 * Maps PoseMatch per-group feedback (`shoulders`, `elbows`, `hips`, `knees`)
 * to comparable bilateral joint angles, preserves valid `0°` angles, omits
 * non-angular groups (`nose`, `wrists`, `ankles`) or missing joints, and computes
 * real visibility confidence from the underlying keypoints.
 */
export function buildPoseMatchJointDetails(
  userPose: Pose | null,
  referencePose: Pose | null,
  jointAccuracies: Record<string, PoseMatchJointAccuracyInput>
): PoseMatchJointDetail[] {
  if (!userPose || !referencePose) return [];

  const uAngles = calculateJointAngles(userPose);
  const tAngles = calculateJointAngles(referencePose);
  const details: PoseMatchJointDetail[] = [];

  for (const [joint, data] of Object.entries(jointAccuracies)) {
    const spec = POSE_MATCH_JOINT_GROUPS[joint];
    if (!spec) continue;

    const userAngle = getComparableGroupAngle(userPose, uAngles, spec);
    const trainerAngle = getComparableGroupAngle(referencePose, tAngles, spec);
    if (
      typeof userAngle !== 'number' ||
      !Number.isFinite(userAngle) ||
      typeof trainerAngle !== 'number' ||
      !Number.isFinite(trainerAngle)
    ) {
      continue;
    }

    const angleDifference = Math.abs(userAngle - trainerAngle);
    const confidence = getGroupVisibilityConfidence(userPose, referencePose, spec.keypointIndices);

    details.push({
      jointName: joint,
      userAngle,
      trainerAngle,
      angleDifference,
      accuracy: data.similarity,
      confidence,
      feedback: data.feedback,
      severity:
        data.severity === 'excellent'
          ? 'excellent'
          : data.severity === 'good'
          ? 'good'
          : data.severity === 'needs_improvement'
          ? 'minor'
          : 'major',
    });
  }

  return details;
}
