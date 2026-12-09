import { Pose } from '../../types/pose';

interface VideoSkeletonOverlayProps {
  pose: Pose | null;
  videoWidth: number;
  videoHeight: number;
  normalized?: boolean;
}

const POSE_CONNECTIONS = [
  [5, 6], [5, 7], [7, 9], [6, 8], [8, 10], // Arms
  [5, 11], [6, 12], [11, 12], // Torso
  [11, 13], [13, 15], [12, 14], [14, 16], // Legs
];

export const VideoSkeletonOverlay = ({
  pose,
  videoWidth,
  videoHeight,
  normalized = true,
}: VideoSkeletonOverlayProps) => {
  if (!pose) return null;

  const toX = (x: number) => (normalized ? x * videoWidth : x);
  const toY = (y: number) => (normalized ? y * videoHeight : y);

  return (
    <svg
      className="absolute top-0 left-0 pointer-events-none"
      width={videoWidth}
      height={videoHeight}
      style={{ zIndex: 10 }}
    >
      {/* Draw connections */}
      {POSE_CONNECTIONS.map(([startIdx, endIdx], idx) => {
        const start = pose.keypoints[startIdx];
        const end = pose.keypoints[endIdx];
        
        if (start && end && (start.score ?? 0) > 0.3 && (end.score ?? 0) > 0.3) {
          return (
            <line
              key={`connection-${idx}`}
              x1={toX(start.x)}
              y1={toY(start.y)}
              x2={toX(end.x)}
              y2={toY(end.y)}
              stroke="#3B82F6"
              strokeWidth="3"
              opacity="0.8"
            />
          );
        }
        return null;
      })}

      {/* Draw keypoints */}
      {pose.keypoints.map((kp, idx) => {
        if ((kp.score ?? 0) > 0.3) {
          return (
            <circle
              key={`keypoint-${idx}`}
              cx={toX(kp.x)}
              cy={toY(kp.y)}
              r="5"
              fill="#3B82F6"
              opacity="0.9"
            />
          );
        }
        return null;
      })}
    </svg>
  );
};
