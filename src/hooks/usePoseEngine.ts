import { useCallback, useEffect, useRef, useState } from "react";
import { Pose } from "../types/pose";
import { createPoseEngine, ExerciseType, PoseEngineOutput } from "../analysis/poseEngine";

export function usePoseEngine(exercise: ExerciseType) {
  const engineRef = useRef<ReturnType<typeof createPoseEngine> | null>(null);
  const engineExerciseRef = useRef<ExerciseType>(exercise);
  const [output, setOutput] = useState<PoseEngineOutput | null>(null);

  useEffect(() => {
    engineRef.current = createPoseEngine(exercise, {
      smoothingAlpha: 0.2,
      minAccuracyToCount: 0.8,
    });
    engineExerciseRef.current = exercise;
    setOutput(null);
  }, [exercise]);

  const update = useCallback(
    (pose: Pose | null, accuracy01: number): PoseEngineOutput | null => {
      if (!pose) {
        setOutput(null);
        return null;
      }
      if (!engineRef.current || engineExerciseRef.current !== exercise) {
        engineRef.current = createPoseEngine(exercise, {
          smoothingAlpha: 0.2,
          minAccuracyToCount: 0.8,
        });
        engineExerciseRef.current = exercise;
      }
      const out = engineRef.current.update(pose, accuracy01);
      setOutput(out);
      return out;
    },
    [exercise]
  );

  const reset = useCallback(() => {
    engineRef.current = createPoseEngine(exercise, {
      smoothingAlpha: 0.2,
      minAccuracyToCount: 0.8,
    });
    engineExerciseRef.current = exercise;
    setOutput(null);
  }, [exercise]);

  return { output, update, reset };
}
