-- =====================================================================
-- Forward Migration (BUG-086):
--   1. Drop legacy `NOT NULL` and `DEFAULT NOW()` from
--      `public.workout_sessions.completed_at` so `'in_progress'` sessions
--      do not get stamped with a misleading completion timestamp at start.
--   2. Clear any prior `completed_at` values on incomplete sessions that
--      never ended.
--   3. Add a lightweight `BEFORE INSERT OR UPDATE` trigger to populate
--      `completed_at` automatically when `status = 'completed'`.
-- =====================================================================

DO $$
BEGIN
    IF to_regclass('public.workout_sessions') IS NOT NULL THEN
        ALTER TABLE public.workout_sessions
            ALTER COLUMN completed_at DROP NOT NULL,
            ALTER COLUMN completed_at DROP DEFAULT;

        UPDATE public.workout_sessions
        SET completed_at = NULL
        WHERE status IN ('in_progress', 'paused', 'abandoned')
          AND ended_at IS NULL
          AND completed_at IS NOT NULL;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sync_workout_session_completed_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    IF NEW.status = 'completed' THEN
        NEW.completed_at := COALESCE(NEW.completed_at, NEW.ended_at, NOW());
    END IF;
    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF to_regclass('public.workout_sessions') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS sync_workout_session_completed_at_trg ON public.workout_sessions;
        CREATE TRIGGER sync_workout_session_completed_at_trg
            BEFORE INSERT OR UPDATE ON public.workout_sessions
            FOR EACH ROW EXECUTE FUNCTION public.sync_workout_session_completed_at();
    END IF;
END $$;
