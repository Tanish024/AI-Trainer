-- =====================================================================
-- PR 6 Forward Migration: Schema Drift Fixes, Trigger Security,
-- Duplicate Policy Cleanup, and Atomic Supplement Order RPC
-- =====================================================================

-- 1. Align workout_sessions columns for both minimal & extended API flows
ALTER TABLE IF EXISTS public.workout_sessions
    ALTER COLUMN exercise_name DROP NOT NULL,
    ALTER COLUMN form_score TYPE DECIMAL(5,2);

-- 2. Drop duplicate 20251005161232 RLS policies on profiles & workout_sessions
--    and ensure canonical policies exist cleanly
DO $$
BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
        DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
        DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Users can view own profile'
        ) THEN
            CREATE POLICY "Users can view own profile"
                ON public.profiles FOR SELECT
                USING (auth.uid() = id);
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Users can update own profile'
        ) THEN
            CREATE POLICY "Users can update own profile"
                ON public.profiles FOR UPDATE
                USING (auth.uid() = id)
                WITH CHECK (auth.uid() = id);
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'Users can insert own profile'
        ) THEN
            CREATE POLICY "Users can insert own profile"
                ON public.profiles FOR INSERT
                WITH CHECK (auth.uid() = id);
        END IF;
    END IF;

    IF to_regclass('public.workout_sessions') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can view their own sessions" ON public.workout_sessions;
        DROP POLICY IF EXISTS "Users can create their own sessions" ON public.workout_sessions;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'workout_sessions' AND policyname = 'Users can view own workout sessions'
        ) THEN
            CREATE POLICY "Users can view own workout sessions"
                ON public.workout_sessions FOR SELECT
                USING (auth.uid() = user_id);
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'workout_sessions' AND policyname = 'Users can insert own workout sessions'
        ) THEN
            CREATE POLICY "Users can insert own workout sessions"
                ON public.workout_sessions FOR INSERT
                WITH CHECK (auth.uid() = user_id);
        END IF;
    END IF;
END $$;

-- 3. Harden trigger & helper functions with SECURITY DEFINER SET search_path = ''
--    and public.-qualified table names

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_last_active()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.last_active_at = NOW();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_user_streak(user_uuid UUID, workout_date DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    last_date DATE;
    new_streak INTEGER;
BEGIN
    SELECT last_workout_date INTO last_date
    FROM public.profiles
    WHERE id = user_uuid;

    IF last_date IS NULL THEN
        new_streak := 1;
    ELSIF workout_date = last_date THEN
        RETURN;
    ELSIF workout_date = last_date + 1 THEN
        SELECT COALESCE(current_streak, 0) + 1 INTO new_streak
        FROM public.profiles
        WHERE id = user_uuid;
    ELSE
        new_streak := 1;
    END IF;

    UPDATE public.profiles
    SET
        current_streak = new_streak,
        longest_streak = GREATEST(COALESCE(longest_streak, 0), new_streak),
        last_workout_date = workout_date
    WHERE id = user_uuid;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_exercise_rating()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.exercises
    SET
        total_ratings = (
            SELECT COUNT(*)
            FROM public.exercise_ratings
            WHERE exercise_id = NEW.exercise_id
        ),
        average_rating = (
            SELECT COALESCE(AVG(rating), 0)
            FROM public.exercise_ratings
            WHERE exercise_id = NEW.exercise_id
        ),
        updated_at = NOW()
    WHERE id = NEW.exercise_id;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_exercise_popularity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    UPDATE public.exercises
    SET
        times_performed = COALESCE(times_performed, 0) + 1,
        updated_at = NOW()
    WHERE id = NEW.exercise_id;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_personal_records()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    current_max_reps DECIMAL(10,2);
    current_best_form DECIMAL(10,2);
BEGIN
    -- Check max reps record (only when reps_completed is present and positive)
    IF NEW.reps_completed IS NOT NULL AND NEW.reps_completed > 0 THEN
        SELECT value INTO current_max_reps
        FROM public.personal_records
        WHERE user_id = NEW.user_id
          AND exercise_id = NEW.exercise_id
          AND record_type = 'max_reps';

        IF current_max_reps IS NULL OR NEW.reps_completed > current_max_reps THEN
            INSERT INTO public.personal_records (user_id, exercise_id, record_type, value, previous_record, session_id)
            VALUES (NEW.user_id, NEW.exercise_id, 'max_reps', NEW.reps_completed, current_max_reps, NEW.session_id)
            ON CONFLICT (user_id, exercise_id, record_type)
            DO UPDATE SET
                value = NEW.reps_completed,
                previous_record = public.personal_records.value,
                session_id = NEW.session_id,
                achieved_at = NOW();

            UPDATE public.exercise_performances
            SET is_personal_best = true
            WHERE id = NEW.id;

            INSERT INTO public.notifications (user_id, type, title, message)
            VALUES (
                NEW.user_id,
                'milestone',
                'New Personal Record! 🏆',
                'You hit a new max reps record!'
            );
        END IF;
    END IF;

    -- Check best form record (guard against NULL average_form_score)
    IF NEW.average_form_score IS NOT NULL AND NEW.average_form_score > 0 THEN
        SELECT value INTO current_best_form
        FROM public.personal_records
        WHERE user_id = NEW.user_id
          AND exercise_id = NEW.exercise_id
          AND record_type = 'best_form';

        IF current_best_form IS NULL OR NEW.average_form_score > current_best_form THEN
            INSERT INTO public.personal_records (user_id, exercise_id, record_type, value, previous_record, session_id)
            VALUES (NEW.user_id, NEW.exercise_id, 'best_form', NEW.average_form_score, current_best_form, NEW.session_id)
            ON CONFLICT (user_id, exercise_id, record_type)
            DO UPDATE SET
                value = NEW.average_form_score,
                previous_record = public.personal_records.value,
                session_id = NEW.session_id,
                achieved_at = NOW();
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_post_like_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.community_posts
        SET likes_count = COALESCE(likes_count, 0) + 1
        WHERE id = NEW.post_id;

        INSERT INTO public.notifications (user_id, type, title, message, related_user_id, related_post_id)
        SELECT
            cp.user_id,
            'like',
            'New Like',
            COALESCE((SELECT full_name FROM public.profiles WHERE id = NEW.user_id), 'Someone') || ' liked your post',
            NEW.user_id,
            NEW.post_id
        FROM public.community_posts cp
        WHERE cp.id = NEW.post_id AND cp.user_id != NEW.user_id;

    ELSIF TG_OP = 'DELETE' THEN
        UPDATE public.community_posts
        SET likes_count = GREATEST(0, COALESCE(likes_count, 0) - 1)
        WHERE id = OLD.post_id;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_post_comment_count()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE public.community_posts
        SET comments_count = COALESCE(comments_count, 0) + 1
        WHERE id = NEW.post_id;

        INSERT INTO public.notifications (user_id, type, title, message, related_user_id, related_post_id)
        SELECT
            cp.user_id,
            'comment',
            'New Comment',
            COALESCE((SELECT full_name FROM public.profiles WHERE id = NEW.user_id), 'Someone') || ' commented on your post',
            NEW.user_id,
            NEW.post_id
        FROM public.community_posts cp
        WHERE cp.id = NEW.post_id AND cp.user_id != NEW.user_id;

    ELSIF TG_OP = 'DELETE' THEN
        UPDATE public.community_posts
        SET comments_count = GREATEST(0, COALESCE(comments_count, 0) - 1)
        WHERE id = OLD.post_id;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_friend_request()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.status = 'pending' AND (OLD IS NULL OR OLD.status IS NULL OR OLD.status != 'pending') THEN
        INSERT INTO public.notifications (user_id, type, title, message, related_user_id)
        SELECT
            NEW.friend_id,
            'friend_request',
            'New Friend Request',
            COALESCE((SELECT full_name FROM public.profiles WHERE id = NEW.user_id), 'Someone') || ' sent you a friend request',
            NEW.user_id;
    ELSIF NEW.status = 'accepted' AND OLD IS NOT NULL AND OLD.status = 'pending' THEN
        INSERT INTO public.notifications (user_id, type, title, message, related_user_id)
        SELECT
            NEW.user_id,
            'friend_request',
            'Friend Request Accepted',
            COALESCE((SELECT full_name FROM public.profiles WHERE id = NEW.friend_id), 'Someone') || ' accepted your friend request',
            NEW.friend_id;
    END IF;

    RETURN NEW;
END;
$$;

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
BEGIN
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
          AND COALESCE(ws.started_at, ws.completed_at, ws.created_at) > NOW() - (INTERVAL '1 day' * days_back)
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
BEGIN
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
    LIMIT limit_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_system_stats()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.system_statistics (stat_key, stat_value, stat_label)
    SELECT 'total_users', COUNT(*)::TEXT, 'Total Users'
    FROM public.profiles
    ON CONFLICT (stat_key)
    DO UPDATE SET stat_value = EXCLUDED.stat_value, last_calculated = NOW();

    INSERT INTO public.system_statistics (stat_key, stat_value, stat_label)
    SELECT 'total_workouts', COUNT(*)::TEXT, 'Workouts Completed'
    FROM public.workout_sessions
    WHERE COALESCE(status, 'completed') = 'completed'
    ON CONFLICT (stat_key)
    DO UPDATE SET stat_value = EXCLUDED.stat_value, last_calculated = NOW();

    INSERT INTO public.system_statistics (stat_key, stat_value, stat_label)
    SELECT 'total_exercises', COUNT(*)::TEXT, 'Exercises Available'
    FROM public.exercises
    WHERE is_active = true
    ON CONFLICT (stat_key)
    DO UPDATE SET stat_value = EXCLUDED.stat_value, last_calculated = NOW();

    INSERT INTO public.system_statistics (stat_key, stat_value, stat_label)
    SELECT 'avg_satisfaction', COALESCE(ROUND(AVG(rating) * 20)::TEXT, '0') || '%', 'User Satisfaction'
    FROM public.exercise_ratings
    ON CONFLICT (stat_key)
    DO UPDATE SET stat_value = EXCLUDED.stat_value, last_calculated = NOW();

    INSERT INTO public.system_statistics (stat_key, stat_value, stat_label)
    SELECT 'active_users', COUNT(DISTINCT user_id)::TEXT, 'Active Users'
    FROM public.workout_sessions
    WHERE COALESCE(started_at, completed_at, created_at) > NOW() - INTERVAL '30 days'
      AND COALESCE(status, 'completed') = 'completed'
    ON CONFLICT (stat_key)
    DO UPDATE SET stat_value = EXCLUDED.stat_value, last_calculated = NOW();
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
    GROUP BY p.id
    ORDER BY COALESCE(p.xp_points, 0) DESC
    LIMIT limit_count;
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
    ORDER BY COALESCE(p.xp_points, 0) DESC;
END;
$$;

-- 4. Atomic Supplement Order RPC (server-side catalog pricing & rollback safety)
CREATE OR REPLACE FUNCTION public.create_supplement_order(
    p_customer_email TEXT,
    p_customer_name TEXT DEFAULT NULL,
    p_address TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_postal_code TEXT DEFAULT NULL,
    p_items JSONB DEFAULT '[]'::jsonb
)
RETURNS TABLE (
    order_id UUID,
    subtotal NUMERIC,
    shipping NUMERIC,
    total NUMERIC,
    items JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_email TEXT := TRIM(COALESCE(p_customer_email, ''));
    v_order_id UUID := extensions.gen_random_uuid();
    v_user_id UUID := auth.uid();
    v_subtotal NUMERIC(10,2) := 0;
    v_shipping NUMERIC(10,2) := 0;
    v_total NUMERIC(10,2) := 0;
    v_item JSONB;
    v_product_id TEXT;
    v_quantity INTEGER;
    v_unit_price NUMERIC(10,2);
    v_product_name TEXT;
    v_resolved_items JSONB := '[]'::jsonb;
BEGIN
    IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Valid customer email is required' USING ERRCODE = '22023';
    END IF;

    IF p_items IS NULL OR jsonb_typeof(p_items) != 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Order must contain at least one item' USING ERRCODE = '22023';
    END IF;

    -- Aggregate and validate items against authoritative server-side catalog
    FOR v_item IN
        SELECT
            elem->>'product_id' AS product_id,
            SUM((elem->>'quantity')::INTEGER)::INTEGER AS quantity
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY elem->>'product_id'
    LOOP
        v_product_id := COALESCE(v_item.product_id, '');
        v_quantity := v_item.quantity;

        IF v_quantity IS NULL OR v_quantity < 1 OR v_quantity > 100 THEN
            RAISE EXCEPTION 'Invalid item quantity for product %', v_product_id USING ERRCODE = '22023';
        END IF;

        CASE v_product_id
            WHEN '1' THEN v_product_name := 'Premium Whey Protein'; v_unit_price := 49.99;
            WHEN '2' THEN v_product_name := 'Pre-Workout Energy Boost'; v_unit_price := 39.99;
            WHEN '3' THEN v_product_name := 'Daily Multivitamin'; v_unit_price := 29.99;
            WHEN '4' THEN v_product_name := 'BCAA Recovery Formula'; v_unit_price := 34.99;
            WHEN '5' THEN v_product_name := 'Mass Gainer Pro'; v_unit_price := 59.99;
            WHEN '6' THEN v_product_name := 'Creatine Monohydrate'; v_unit_price := 24.99;
            ELSE
                RAISE EXCEPTION 'Unknown product_id: %', v_product_id USING ERRCODE = '22023';
        END CASE;

        v_subtotal := ROUND(v_subtotal + (v_unit_price * v_quantity), 2);
        v_resolved_items := v_resolved_items || jsonb_build_array(
            jsonb_build_object(
                'id', v_product_id,
                'name', v_product_name,
                'quantity', v_quantity,
                'price', v_unit_price
            )
        );
    END LOOP;

    v_shipping := CASE WHEN v_subtotal >= 50 THEN 0.00 ELSE 5.99 END;
    v_total := ROUND(v_subtotal + v_shipping, 2);

    INSERT INTO public.orders (
        id,
        user_id,
        customer_name,
        customer_email,
        address,
        city,
        postal_code,
        subtotal,
        shipping,
        total,
        status
    )
    VALUES (
        v_order_id,
        v_user_id,
        NULLIF(TRIM(COALESCE(p_customer_name, '')), ''),
        v_email,
        NULLIF(TRIM(COALESCE(p_address, '')), ''),
        NULLIF(TRIM(COALESCE(p_city, '')), ''),
        NULLIF(TRIM(COALESCE(p_postal_code, '')), ''),
        v_subtotal,
        v_shipping,
        v_total,
        'created'
    );

    INSERT INTO public.order_items (
        order_id,
        product_id,
        name,
        quantity,
        price
    )
    SELECT
        v_order_id,
        elem->>'id',
        elem->>'name',
        (elem->>'quantity')::INTEGER,
        (elem->>'price')::NUMERIC(10,2)
    FROM jsonb_array_elements(v_resolved_items) AS elem;

    RETURN QUERY
    SELECT v_order_id, v_subtotal, v_shipping, v_total, v_resolved_items;
END;
$$;

REVOKE ALL ON FUNCTION public.create_supplement_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_supplement_order(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;
