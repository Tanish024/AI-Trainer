-- =====================================================================
-- Forward Migration (BUG-067):
--   1. Update `public.check_user_achievements(UUID)` so `'total_exercises'`
--      unlocks based on `COUNT(DISTINCT exercise_id)` in
--      `public.exercise_performances` (not repeated sets) and avoids
--      nullable `NOT IN` traps via `NOT EXISTS`.
--   2. Update `public.handle_workout_completion()` to idempotently resolve
--      `public.exercises` by slug or name and record an
--      `exercise_performances` row whenever a `workout_sessions` row
--      transitions to `'completed'`, triggering personal records &
--      `'Exercise Explorer'` progression safely without breaking inserts
--      for custom/unmapped exercise names.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.check_user_achievements(user_uuid UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    achievement_record RECORD;
    user_stat_value INTEGER;
    criteria_met BOOLEAN;
BEGIN
    IF to_regclass('public.achievements') IS NULL
       OR to_regclass('public.user_achievements') IS NULL THEN
        RETURN;
    END IF;

    FOR achievement_record IN
        SELECT a.*
        FROM public.achievements a
        WHERE a.is_active = true
          AND NOT EXISTS (
              SELECT 1
              FROM public.user_achievements ua
              WHERE ua.user_id = user_uuid
                AND ua.achievement_id = a.id
          )
    LOOP
        criteria_met := false;
        user_stat_value := 0;

        CASE achievement_record.criteria_type
            WHEN 'workouts_completed' THEN
                SELECT COUNT(*) INTO user_stat_value
                FROM public.workout_sessions
                WHERE user_id = user_uuid AND status = 'completed';

                criteria_met := user_stat_value >= achievement_record.criteria_value;

            WHEN 'streak_days' THEN
                SELECT COALESCE(current_streak, 0) INTO user_stat_value
                FROM public.profiles
                WHERE id = user_uuid;

                criteria_met := user_stat_value >= achievement_record.criteria_value;

            WHEN 'total_reps' THEN
                SELECT COALESCE(SUM(COALESCE(NULLIF(total_reps, 0), reps_completed, 0)), 0) INTO user_stat_value
                FROM public.workout_sessions
                WHERE user_id = user_uuid AND status = 'completed';

                criteria_met := user_stat_value >= achievement_record.criteria_value;

            WHEN 'total_exercises' THEN
                SELECT COUNT(DISTINCT exercise_id) INTO user_stat_value
                FROM public.exercise_performances
                WHERE user_id = user_uuid
                  AND exercise_id IS NOT NULL;

                criteria_met := user_stat_value >= achievement_record.criteria_value;

            WHEN 'perfect_form_count' THEN
                SELECT COUNT(*) INTO user_stat_value
                FROM public.exercise_performances
                WHERE user_id = user_uuid AND average_form_score >= 95.0;

                criteria_met := user_stat_value >= achievement_record.criteria_value;

            WHEN 'friends_count' THEN
                SELECT COUNT(*) INTO user_stat_value
                FROM public.friendships
                WHERE (user_id = user_uuid OR friend_id = user_uuid) AND status = 'accepted';

                criteria_met := user_stat_value >= achievement_record.criteria_value;

            ELSE
                criteria_met := false;
        END CASE;

        IF criteria_met THEN
            INSERT INTO public.user_achievements (user_id, achievement_id, progress_when_unlocked)
            VALUES (user_uuid, achievement_record.id, user_stat_value)
            ON CONFLICT (user_id, achievement_id) DO NOTHING;

            UPDATE public.profiles
            SET xp_points = COALESCE(xp_points, 0) + COALESCE(achievement_record.xp_reward, 0)
            WHERE id = user_uuid;

            IF to_regclass('public.notifications') IS NOT NULL THEN
                INSERT INTO public.notifications (user_id, type, title, message)
                VALUES (
                    user_uuid,
                    'achievement',
                    'Achievement Unlocked! 🎉',
                    'You unlocked: ' || achievement_record.name
                );
            END IF;
        END IF;
    END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_workout_completion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    effective_date DATE;
    effective_reps INTEGER;
    effective_form DECIMAL(5,2);
    clamped_form DECIMAL(5,2);
    effective_exercises INTEGER;
    raw_label TEXT;
    lookup_slug TEXT;
    matched_exercise_id UUID;
BEGIN
    IF NEW.status = 'completed' AND (OLD IS NULL OR OLD.status IS NULL OR OLD.status != 'completed') THEN
        effective_date := DATE(COALESCE(NEW.ended_at, NEW.completed_at, NOW()));
        effective_reps := COALESCE(NULLIF(NEW.total_reps, 0), NEW.reps_completed, 0);
        effective_form := COALESCE(
            NEW.average_form_score,
            CASE WHEN NEW.form_score IS NOT NULL THEN NEW.form_score * 100 ELSE NULL END
        );
        clamped_form := CASE
            WHEN effective_form IS NOT NULL THEN LEAST(100, GREATEST(0, ROUND(effective_form, 2)))
            ELSE NULL
        END;
        effective_exercises := GREATEST(COALESCE(NEW.total_exercises, 0), CASE WHEN NEW.exercise_name IS NOT NULL THEN 1 ELSE 0 END);

        -- Update streak
        PERFORM public.update_user_streak(NEW.user_id, effective_date);

        -- Award XP & level up (every 100 XP)
        UPDATE public.profiles
        SET
            xp_points = COALESCE(xp_points, 0) + (10 + (effective_exercises * 5)),
            level = ((COALESCE(xp_points, 0) + (10 + (effective_exercises * 5))) / 100) + 1
        WHERE id = NEW.user_id;

        -- Update or create daily stats
        INSERT INTO public.daily_stats (
            user_id,
            date,
            workouts_completed,
            total_duration_seconds,
            total_exercises,
            total_reps,
            total_calories_burned,
            average_form_score
        )
        VALUES (
            NEW.user_id,
            effective_date,
            1,
            COALESCE(NEW.duration_seconds, 0),
            effective_exercises,
            effective_reps,
            COALESCE(NEW.total_calories_burned, 0),
            clamped_form
        )
        ON CONFLICT (user_id, date)
        DO UPDATE SET
            workouts_completed = public.daily_stats.workouts_completed + 1,
            total_duration_seconds = public.daily_stats.total_duration_seconds + EXCLUDED.total_duration_seconds,
            total_exercises = public.daily_stats.total_exercises + EXCLUDED.total_exercises,
            total_reps = public.daily_stats.total_reps + EXCLUDED.total_reps,
            total_calories_burned = public.daily_stats.total_calories_burned + EXCLUDED.total_calories_burned,
            average_form_score = COALESCE(
                (public.daily_stats.average_form_score + EXCLUDED.average_form_score) / 2,
                EXCLUDED.average_form_score,
                public.daily_stats.average_form_score
            ),
            updated_at = NOW();

        -- Resolve matching catalog exercise and record an exercise_performances row
        -- cleanly before checking PRs and achievement unlocks.
        IF to_regclass('public.exercises') IS NOT NULL
           AND to_regclass('public.exercise_performances') IS NOT NULL THEN
            raw_label := LOWER(TRIM(COALESCE(NEW.exercise_name, NEW.title, '')));
            IF raw_label <> '' THEN
                lookup_slug := CASE raw_label
                    WHEN 'plank' THEN 'plank-hold'
                    WHEN 'plank hold' THEN 'plank-hold'
                    WHEN 'squat' THEN 'bodyweight-squat'
                    WHEN 'squats' THEN 'bodyweight-squat'
                    WHEN 'bodyweight squat' THEN 'bodyweight-squat'
                    WHEN 'pushup' THEN 'push-up'
                    WHEN 'push-up' THEN 'push-up'
                    WHEN 'push-ups' THEN 'push-up'
                    WHEN 'lunge' THEN 'forward-lunge'
                    WHEN 'lunges' THEN 'forward-lunge'
                    WHEN 'forward lunge' THEN 'forward-lunge'
                    WHEN 'jumping-jack' THEN 'jumping-jacks'
                    WHEN 'jumping jacks' THEN 'jumping-jacks'
                    ELSE REGEXP_REPLACE(raw_label, '\s+', '-', 'g')
                END;

                SELECT e.id INTO matched_exercise_id
                FROM public.exercises e
                WHERE e.slug = lookup_slug
                   OR LOWER(e.slug) = raw_label
                   OR LOWER(e.name) = raw_label
                LIMIT 1;

                IF matched_exercise_id IS NOT NULL
                   AND NOT EXISTS (
                       SELECT 1
                       FROM public.exercise_performances ep
                       WHERE ep.session_id = NEW.id
                         AND ep.exercise_id = matched_exercise_id
                   ) THEN
                    INSERT INTO public.exercise_performances (
                        session_id,
                        exercise_id,
                        user_id,
                        reps_completed,
                        sets_completed,
                        duration_seconds,
                        average_form_score,
                        best_form_score,
                        worst_form_score,
                        started_at,
                        ended_at
                    )
                    VALUES (
                        NEW.id,
                        matched_exercise_id,
                        NEW.user_id,
                        effective_reps,
                        1,
                        NEW.duration_seconds,
                        clamped_form,
                        clamped_form,
                        clamped_form,
                        COALESCE(NEW.started_at, NEW.completed_at, NOW()),
                        COALESCE(NEW.ended_at, NEW.completed_at, NOW())
                    );
                END IF;
            END IF;
        END IF;

        -- Check achievements after exercise_performances & daily stats are updated
        PERFORM public.check_user_achievements(NEW.user_id);
    END IF;

    RETURN NEW;
END;
$$;
