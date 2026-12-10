-- BUG-002: Enforce caller authorization (auth.uid()) and privacy visibility
-- across SECURITY DEFINER workout, recommendation, and leaderboard RPCs.

CREATE OR REPLACE FUNCTION public.get_user_workout_stats(user_uuid UUID, days_back INTEGER DEFAULT 30)
RETURNS TABLE (
    total_workouts BIGINT,
    total_duration_minutes INTEGER,
    total_calories DECIMAL,
    average_form_score DECIMAL,
    total_exercises BIGINT,
    improvement_percentage DECIMAL
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_days_back INTEGER := GREATEST(1, COALESCE(days_back, 30));
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM user_uuid THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH scoped AS (
        SELECT
            ws.id,
            COALESCE(ws.duration_seconds, 0) AS duration_seconds,
            COALESCE(ws.total_calories_burned, 0) AS total_calories_burned,
            COALESCE(
                ws.average_form_score,
                CASE WHEN ws.form_score IS NOT NULL THEN ws.form_score * 100 ELSE NULL END
            ) AS effective_form_score,
            GREATEST(
                COALESCE(ws.total_exercises, 0),
                CASE WHEN ws.exercise_name IS NOT NULL THEN 1 ELSE 0 END
            ) AS effective_exercises,
            COALESCE(ws.started_at, ws.completed_at, ws.created_at) AS session_ts
        FROM public.workout_sessions ws
        WHERE ws.user_id = user_uuid
          AND COALESCE(ws.status, 'completed') = 'completed'
          AND COALESCE(ws.started_at, ws.completed_at, ws.created_at) > NOW() - (INTERVAL '1 day' * v_days_back)
    ),
    windowed AS (
        SELECT
            COUNT(DISTINCT s.id)::BIGINT AS total_workouts,
            (COALESCE(SUM(s.duration_seconds), 0) / 60)::INTEGER AS total_duration_minutes,
            COALESCE(SUM(s.total_calories_burned), 0)::DECIMAL AS total_calories,
            AVG(s.effective_form_score)::DECIMAL AS average_form_score,
            COALESCE(SUM(s.effective_exercises), 0)::BIGINT AS total_exercises,
            AVG(CASE WHEN s.session_ts > NOW() - INTERVAL '7 days' THEN s.effective_form_score END) AS recent_avg,
            NULLIF(AVG(CASE WHEN s.session_ts <= NOW() - INTERVAL '7 days' THEN s.effective_form_score END), 0) AS historical_avg
        FROM scoped s
    )
    SELECT
        w.total_workouts,
        w.total_duration_minutes,
        w.total_calories,
        w.average_form_score,
        w.total_exercises,
        COALESCE(
            CASE
                WHEN w.total_workouts > 1 AND w.recent_avg IS NOT NULL AND w.historical_avg IS NOT NULL THEN
                    ((w.recent_avg - w.historical_avg) / w.historical_avg) * 100
                ELSE 0
            END,
            0
        )::DECIMAL AS improvement_percentage
    FROM windowed w;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_recommended_exercises(user_uuid UUID, limit_count INTEGER DEFAULT 10)
RETURNS TABLE (
    exercise_id UUID,
    name TEXT,
    category TEXT,
    difficulty_level TEXT,
    recommendation_score DECIMAL
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(limit_count, 10), 100));
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM user_uuid THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH user_profile AS (
        SELECT p.fitness_level, p.fitness_goals
        FROM public.profiles p
        WHERE p.id = user_uuid
    ),
    user_history AS (
        SELECT DISTINCT ep.exercise_id
        FROM public.exercise_performances ep
        WHERE ep.user_id = user_uuid
    )
    SELECT
        e.id,
        e.name,
        e.category,
        e.difficulty_level,
        (
            COALESCE((e.times_performed::DECIMAL / NULLIF((SELECT MAX(ex.times_performed) FROM public.exercises ex), 0)), 0) * 30 +
            (COALESCE(e.average_rating, 0) / 5.0) * 20 +
            (CASE WHEN e.difficulty_level = (SELECT up.fitness_level FROM user_profile up) THEN 30 ELSE 0 END) +
            (CASE WHEN e.id IN (SELECT uh.exercise_id FROM user_history uh) THEN -20 ELSE 20 END)
        )::DECIMAL AS recommendation_score
    FROM public.exercises e
    WHERE e.is_active = true
    ORDER BY recommendation_score DESC
    LIMIT v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_global_leaderboard(limit_count INTEGER DEFAULT 100)
RETURNS TABLE (
    rank BIGINT,
    user_id UUID,
    full_name TEXT,
    avatar_url TEXT,
    xp_points INTEGER,
    level INTEGER,
    current_streak INTEGER,
    total_workouts BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(limit_count, 100), 500));
BEGIN
    RETURN QUERY
    SELECT
        ROW_NUMBER() OVER (ORDER BY COALESCE(p.xp_points, 0) DESC) AS rank,
        p.id,
        p.full_name,
        p.avatar_url,
        COALESCE(p.xp_points, 0)::INTEGER,
        COALESCE(p.level, 1)::INTEGER,
        COALESCE(p.current_streak, 0)::INTEGER,
        COUNT(ws.id)
    FROM public.profiles p
    LEFT JOIN public.workout_sessions ws
        ON ws.user_id = p.id AND COALESCE(ws.status, 'completed') = 'completed'
    WHERE COALESCE(p.show_on_leaderboard, true) = true
      AND COALESCE(p.profile_visibility, 'public') = 'public'
    GROUP BY p.id
    ORDER BY COALESCE(p.xp_points, 0) DESC
    LIMIT v_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_friends_leaderboard(user_uuid UUID)
RETURNS TABLE (
    rank BIGINT,
    user_id UUID,
    full_name TEXT,
    avatar_url TEXT,
    xp_points INTEGER,
    level INTEGER,
    current_streak INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM user_uuid THEN
        RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH friend_ids AS (
        SELECT f.friend_id AS id FROM public.friendships f WHERE f.user_id = user_uuid AND f.status = 'accepted'
        UNION
        SELECT f.user_id AS id FROM public.friendships f WHERE f.friend_id = user_uuid AND f.status = 'accepted'
        UNION
        SELECT user_uuid AS id
    )
    SELECT
        ROW_NUMBER() OVER (ORDER BY COALESCE(p.xp_points, 0) DESC) AS rank,
        p.id,
        p.full_name,
        p.avatar_url,
        COALESCE(p.xp_points, 0)::INTEGER,
        COALESCE(p.level, 1)::INTEGER,
        COALESCE(p.current_streak, 0)::INTEGER
    FROM public.profiles p
    WHERE p.id IN (SELECT fi.id FROM friend_ids fi)
      AND (
          p.id = user_uuid
          OR (
              COALESCE(p.profile_visibility, 'public') IN ('public', 'friends')
              AND COALESCE(p.show_on_leaderboard, true) = true
          )
      )
    ORDER BY COALESCE(p.xp_points, 0) DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_workout_stats(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_workout_stats(UUID, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.get_recommended_exercises(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recommended_exercises(UUID, INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.get_friends_leaderboard(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_friends_leaderboard(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.get_global_leaderboard(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_global_leaderboard(INTEGER) TO anon, authenticated;
