import { useCallback, useEffect, useRef, useState } from 'react';
import type { Pose, Keypoint } from '../types/pose';

const MEDIAPIPE_WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm';
const MEDIAPIPE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

interface MediaPipeLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

interface PoseLandmarkerResult {
  landmarks?: MediaPipeLandmark[][];
  poseLandmarks?: MediaPipeLandmark[][];
}

interface PoseLandmarkerInstance {
  setOptions(options: { runningMode: 'IMAGE' | 'VIDEO' }): Promise<void>;
  detectForVideo(video: HTMLVideoElement, timestampMs: number): PoseLandmarkerResult;
  detect(media: HTMLImageElement | HTMLCanvasElement): PoseLandmarkerResult;
  close?: () => void;
}

interface MoveNetDetectorInstance {
  estimatePoses(
    media: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
  ): Promise<Array<{ keypoints: Keypoint[]; score?: number }>>;
  dispose?: () => void;
}

function selectPrimaryPerson(poseList: MediaPipeLandmark[][]): MediaPipeLandmark[] | null {
  if (!poseList || poseList.length === 0) return null;
  if (poseList.length === 1) return poseList[0];

  // Multi-person detection: select the person with highest confidence, size, and centrality
  let bestPose = poseList[0];
  let bestScore = 0;

  for (const pose of poseList) {
    const avgConfidence =
      pose.reduce((sum: number, point: MediaPipeLandmark) => sum + (point.visibility ?? 0.5), 0) / pose.length;

    const leftShoulder = pose[11] || { x: 0.5, y: 0.3 };
    const rightShoulder = pose[12] || { x: 0.5, y: 0.3 };
    const leftHip = pose[23] || { x: 0.5, y: 0.7 };
    const rightHip = pose[24] || { x: 0.5, y: 0.7 };

    const shoulderWidth = Math.abs(leftShoulder.x - rightShoulder.x);
    const torsoHeight = Math.abs((leftShoulder.y + rightShoulder.y) / 2 - (leftHip.y + rightHip.y) / 2);
    const poseSize = shoulderWidth + torsoHeight;

    const centerX = (leftShoulder.x + rightShoulder.x + leftHip.x + rightHip.x) / 4;
    const centerY = (leftShoulder.y + rightShoulder.y + leftHip.y + rightHip.y) / 4;
    const distanceFromCenter = Math.abs(centerX - 0.5) + Math.abs(centerY - 0.5);

    const compositeScore = avgConfidence * 0.4 + poseSize * 0.3 + (1 - distanceFromCenter) * 0.3;

    if (compositeScore > bestScore) {
      bestScore = compositeScore;
      bestPose = pose;
    }
  }

  return bestPose;
}

function mapToNormalizedPose(landmarks: MediaPipeLandmark[]): Pose {
  // MediaPipe indices: https://developers.google.com/mediapipe/solutions/vision/pose_landmarker
  const MP = {
    nose: 0,
    leftEye: 2,
    rightEye: 5,
    leftEar: 7,
    rightEar: 8,
    leftShoulder: 11,
    rightShoulder: 12,
    leftElbow: 13,
    rightElbow: 14,
    leftWrist: 15,
    rightWrist: 16,
    leftHip: 23,
    rightHip: 24,
    leftKnee: 25,
    rightKnee: 26,
    leftAnkle: 27,
    rightAnkle: 28,
  } as const;

  const pick = (i: number, name: string): Keypoint => {
    const p = landmarks[i] || {};
    return {
      x: p.x ?? 0,
      y: p.y ?? 0,
      score: p.visibility ?? 0.9,
      name,
    } as Keypoint;
  };

  const keypoints: Keypoint[] = [
    pick(MP.nose, 'nose'),
    pick(MP.leftEye, 'leftEye'),
    pick(MP.rightEye, 'rightEye'),
    pick(MP.leftEar, 'leftEar'),
    pick(MP.rightEar, 'rightEar'),
    pick(MP.leftShoulder, 'leftShoulder'),
    pick(MP.rightShoulder, 'rightShoulder'),
    pick(MP.leftElbow, 'leftElbow'),
    pick(MP.rightElbow, 'rightElbow'),
    pick(MP.leftWrist, 'leftWrist'),
    pick(MP.rightWrist, 'rightWrist'),
    pick(MP.leftHip, 'leftHip'),
    pick(MP.rightHip, 'rightHip'),
    pick(MP.leftKnee, 'leftKnee'),
    pick(MP.rightKnee, 'rightKnee'),
    pick(MP.leftAnkle, 'leftAnkle'),
    pick(MP.rightAnkle, 'rightAnkle'),
  ];
  const score = keypoints.reduce((s, k) => s + (k.score || 0), 0) / keypoints.length;
  return { keypoints, score };
}

function getMediaDimensions(
  media: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement
): { width: number; height: number } {
  if (media instanceof HTMLVideoElement) {
    return { width: media.videoWidth, height: media.videoHeight };
  }
  if (media instanceof HTMLImageElement) {
    return {
      width: media.naturalWidth || media.width,
      height: media.naturalHeight || media.height,
    };
  }
  return { width: media.width, height: media.height };
}

function normalizeMoveNetPose(pose: Pose, width: number, height: number): Pose {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  const keypoints: Keypoint[] = (pose.keypoints || []).map((kp) => ({
    ...kp,
    x: kp.x > 1 ? kp.x / safeW : kp.x,
    y: kp.y > 1 ? kp.y / safeH : kp.y,
  }));
  const score =
    pose.score ??
    (keypoints.length > 0
      ? keypoints.reduce((sum, kp) => sum + (kp.score || 0), 0) / keypoints.length
      : 0);
  return { keypoints, score };
}

// Use MediaPipe Pose Landmarker for better multi-angle robustness.
// We map its 33 landmarks to the app's normalized [0, 1] 17-keypoint format.
export function usePoseDetection() {
  const landmarkerRef = useRef<PoseLandmarkerInstance | null>(null);
  const moveNetRef = useRef<MoveNetDetectorInstance | null>(null);
  const runningModeRef = useRef<'IMAGE' | 'VIDEO'>('VIDEO');
  const lastVideoTsRef = useRef<number>(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Performance tracking
  const frameCountRef = useRef(0);
  const lastFrameTimeRef = useRef(Date.now());
  const processingTimeRef = useRef(0);
  const targetFPSRef = useRef(30);
  const frameSkipCounterRef = useRef(0);
  const adaptiveFrameSkipRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function loadMoveNetFallback() {
      try {
        await import('@tensorflow/tfjs-backend-webgl');
        const tf = await import('@tensorflow/tfjs');
        await tf.setBackend('webgl');
        await tf.ready();
        if (tf.getBackend() !== 'webgl') {
          await import('@tensorflow/tfjs-backend-cpu');
          await tf.setBackend('cpu');
          await tf.ready();
        }
        const poseDetection = await import('@tensorflow-models/pose-detection');
        const det = await poseDetection.createDetector(
          poseDetection.SupportedModels.MoveNet,
          { modelType: poseDetection.movenet.modelType.SINGLEPOSE_THUNDER }
        );
        if (cancelled) {
          det.dispose?.();
          return;
        }
        moveNetRef.current = det;
        setIsLoading(false);
        setError(null);
      } catch (err) {
        console.error('MoveNet fallback load error:', err);
        if (!cancelled) {
          setError('Failed to load pose detector');
          setIsLoading(false);
        }
      }
    }

    async function loadLandmarker() {
      try {
        const visionNs = await import('@mediapipe/tasks-vision');
        const { FilesetResolver, PoseLandmarker } = visionNs;
        const basePath = `${import.meta.env.BASE_URL || '/'}wasm`.replace(/\/{2,}/g, '/');
        const wasmSources = [basePath, MEDIAPIPE_WASM_CDN];
        const delegates: Array<'GPU' | 'CPU'> = ['GPU', 'CPU'];

        let landmarker: PoseLandmarkerInstance | null = null;
        let lastError: unknown = null;

        for (const wasmBase of wasmSources) {
          if (cancelled) return;
          let vision;
          try {
            vision = await FilesetResolver.forVisionTasks(wasmBase);
          } catch (wasmErr) {
            lastError = wasmErr;
            continue;
          }

          for (const delegate of delegates) {
            if (cancelled) return;
            try {
              landmarker = await PoseLandmarker.createFromOptions(vision, {
                baseOptions: {
                  modelAssetPath: MEDIAPIPE_MODEL_URL,
                  delegate,
                },
                runningMode: 'VIDEO',
                numPoses: 1,
                minPoseDetectionConfidence: 0.5,
                minPosePresenceConfidence: 0.5,
                minTrackingConfidence: 0.5,
                outputSegmentationMasks: false,
              });
              break;
            } catch (delegateErr) {
              lastError = delegateErr;
              console.warn(`MediaPipe ${delegate} delegate failed for ${wasmBase}:`, delegateErr);
            }
          }

          if (landmarker) break;
        }

        if (!landmarker) {
          throw lastError ?? new Error('MediaPipe PoseLandmarker failed to initialize');
        }

        if (cancelled) {
          landmarker.close?.();
          return;
        }

        landmarkerRef.current = landmarker;
        runningModeRef.current = 'VIDEO';
        setIsLoading(false);
        setError(null);
      } catch (e) {
        console.error('PoseLandmarker load error:', e);
        if (!cancelled) {
          await loadMoveNetFallback();
        }
      }
    }

    loadLandmarker();
    return () => {
      cancelled = true;
      if (landmarkerRef.current) {
        try {
          landmarkerRef.current.close?.();
        } catch {
          // Ignore MediaPipe close errors during teardown
        }
        landmarkerRef.current = null;
      }
      if (moveNetRef.current) {
        try {
          moveNetRef.current.dispose?.();
        } catch {
          // Ignore MoveNet dispose errors during teardown
        }
        moveNetRef.current = null;
      }
    };
  }, []);

  const shouldSkipFrame = useCallback(() => {
    const now = Date.now();
    const timeSinceLastFrame = now - lastFrameTimeRef.current;
    const targetInterval = 1000 / targetFPSRef.current;

    if (adaptiveFrameSkipRef.current) {
      frameSkipCounterRef.current++;
      if (frameSkipCounterRef.current < 2) {
        return true;
      }
      frameSkipCounterRef.current = 0;
    }

    if (timeSinceLastFrame < targetInterval * 0.8) {
      return true;
    }

    lastFrameTimeRef.current = now;
    return false;
  }, []);

  const updatePerformanceMetrics = useCallback((processingTime: number) => {
    processingTimeRef.current = processingTime;
    frameCountRef.current++;

    const targetProcessingTime = (1000 / targetFPSRef.current) * 0.7;
    adaptiveFrameSkipRef.current = processingTime > targetProcessingTime;
  }, []);

  const detectPose = useCallback(
    async (
      media: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
      options: { skipFrameCheck?: boolean; forceDetection?: boolean } = {}
    ): Promise<Pose | null> => {
      const startTime = Date.now();

      if (!options.forceDetection && !options.skipFrameCheck && shouldSkipFrame()) {
        return null;
      }

      const lm = landmarkerRef.current;
      const mn = moveNetRef.current;

      try {
        if (media instanceof HTMLVideoElement) {
          if (media.videoWidth <= 0 || media.videoHeight <= 0 || media.readyState < 2) {
            return null;
          }
        }

        if (lm) {
          if (media instanceof HTMLVideoElement) {
            if (runningModeRef.current !== 'VIDEO') {
              await lm.setOptions({ runningMode: 'VIDEO' });
              runningModeRef.current = 'VIDEO';
            }
            const rawNow = performance.now();
            const ts = rawNow > lastVideoTsRef.current ? rawNow : lastVideoTsRef.current + 1;
            lastVideoTsRef.current = ts;
            const res = lm.detectForVideo(media, ts);
            const list = res?.landmarks ?? res?.poseLandmarks ?? [];
            const primaryPose = selectPrimaryPerson(list);
            if (!primaryPose) return null;
            return mapToNormalizedPose(primaryPose);
          }

          if (runningModeRef.current !== 'IMAGE') {
            await lm.setOptions({ runningMode: 'IMAGE' });
            runningModeRef.current = 'IMAGE';
          }
          const res = lm.detect(media);
          const list = res?.landmarks ?? res?.poseLandmarks ?? [];
          const primaryPose = selectPrimaryPerson(list);
          if (!primaryPose) return null;
          return mapToNormalizedPose(primaryPose);
        }

        if (mn) {
          const { width, height } = getMediaDimensions(media);
          if (width <= 0 || height <= 0) return null;
          const poses = await mn.estimatePoses(media);
          if (poses && poses.length > 0) {
            return normalizeMoveNetPose(poses[0] as Pose, width, height);
          }
          return null;
        }
        return null;
      } catch (err) {
        console.error('Pose detection error:', err);
        return null;
      } finally {
        const processingTime = Date.now() - startTime;
        updatePerformanceMetrics(processingTime);
      }
    },
    [shouldSkipFrame, updatePerformanceMetrics]
  );

  const getPerformanceMetrics = useCallback(
    () => ({
      frameCount: frameCountRef.current,
      avgProcessingTime: processingTimeRef.current,
      adaptiveSkipEnabled: adaptiveFrameSkipRef.current,
      targetFPS: targetFPSRef.current,
    }),
    []
  );

  const setTargetFPS = useCallback((fps: number) => {
    targetFPSRef.current = fps;
  }, []);

  return {
    isReady: !isLoading && !error,
    detectPose,
    isLoading,
    error,
    shouldSkipFrame,
    getPerformanceMetrics,
    setTargetFPS,
  };
}
