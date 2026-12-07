-- =====================================================================
-- Forward Reconciliation Migration: Schema Alignment & RLS Hardening
-- Safe and idempotent for databases created with either the minimal
-- (20251005161232) or extended (20251005174600) schema.
-- =====================================================================

-- 1. Reconcile profiles columns
ALTER TABLE IF EXISTS public.profiles
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS height_cm DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS age INTEGER,
    ADD COLUMN IF NOT EXISTS weight_kg DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS date_of_birth DATE,
    ADD COLUMN IF NOT EXISTS gender TEXT,
    ADD COLUMN IF NOT EXISTS fitness_level TEXT DEFAULT 'beginner',
    ADD COLUMN IF NOT EXISTS fitness_goals TEXT[],
    ADD COLUMN IF NOT EXISTS target_weight_kg DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS weekly_workout_goal INTEGER DEFAULT 3,
    ADD COLUMN IF NOT EXISTS preferred_workout_time TEXT,
    ADD COLUMN IF NOT EXISTS preferred_workout_duration INTEGER,
    ADD COLUMN IF NOT EXISTS theme_preference TEXT DEFAULT 'system',
    ADD COLUMN IF NOT EXISTS notification_enabled BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS xp_points INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS level INTEGER DEFAULT 1,
    ADD COLUMN IF NOT EXISTS current_streak INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS longest_streak INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_workout_date DATE,
    ADD COLUMN IF NOT EXISTS profile_visibility TEXT DEFAULT 'public',
    ADD COLUMN IF NOT EXISTS show_on_leaderboard BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);

-- 2. Reconcile workout_sessions columns (preserve minimal + extended fields)
ALTER TABLE IF EXISTS public.workout_sessions
    ADD COLUMN IF NOT EXISTS exercise_name TEXT,
    ADD COLUMN IF NOT EXISTS reps_completed INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS form_score DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS session_type TEXT,
    ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS paused_duration_seconds INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_exercises INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_reps INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_calories_burned DECIMAL(7,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS average_form_score DECIMAL(5,2),
    ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'completed',
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS mood_before TEXT,
    ADD COLUMN IF NOT EXISTS mood_after TEXT,
    ADD COLUMN IF NOT EXISTS perceived_difficulty INTEGER,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_workout_sessions_completed_at ON public.workout_sessions(completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_workout_sessions_started_at ON public.workout_sessions(started_at DESC);

-- 3. Harden handle_new_user() with SET search_path = '' and Auth.tsx metadata support
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    parsed_height DECIMAL(5,2);
    parsed_age INTEGER;
BEGIN
    parsed_height := CASE
        WHEN NULLIF(NEW.raw_user_meta_data->>'height', '') ~ '^\d+(\.\d+)?$'
            THEN (NEW.raw_user_meta_data->>'height')::DECIMAL(5,2)
        ELSE NULL
    END;

    parsed_age := CASE
        WHEN NULLIF(NEW.raw_user_meta_data->>'age', '') ~ '^\d+$'
            THEN (NEW.raw_user_meta_data->>'age')::INTEGER
        ELSE NULL
    END;

    INSERT INTO public.profiles (id, email, full_name, height_cm, age, created_at, updated_at)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NULLIF(NEW.raw_user_meta_data->>'full_name', ''), 'Fitness Champion'),
        parsed_height,
        parsed_age,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = COALESCE(public.profiles.email, EXCLUDED.email),
        full_name = COALESCE(NULLIF(public.profiles.full_name, ''), EXCLUDED.full_name),
        height_cm = COALESCE(public.profiles.height_cm, EXCLUDED.height_cm),
        age = COALESCE(public.profiles.age, EXCLUDED.age),
        updated_at = NOW();

    IF to_regclass('public.user_settings') IS NOT NULL THEN
        INSERT INTO public.user_settings (user_id)
        VALUES (NEW.id)
        ON CONFLICT (user_id) DO NOTHING;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 4. Drop overly permissive USING (true) / WITH CHECK (true) RLS write policies
DO $$
BEGIN
    IF to_regclass('public.daily_stats') IS NOT NULL THEN
        DROP POLICY IF EXISTS "System can insert daily stats" ON public.daily_stats;
        DROP POLICY IF EXISTS "System can update daily stats" ON public.daily_stats;
    END IF;

    IF to_regclass('public.personal_records') IS NOT NULL THEN
        DROP POLICY IF EXISTS "System can manage personal records" ON public.personal_records;
    END IF;

    IF to_regclass('public.user_achievements') IS NOT NULL THEN
        DROP POLICY IF EXISTS "System can insert user achievements" ON public.user_achievements;
    END IF;

    IF to_regclass('public.challenge_progress') IS NOT NULL THEN
        DROP POLICY IF EXISTS "System can manage challenge progress" ON public.challenge_progress;
        CREATE POLICY "Users can manage own challenge progress"
            ON public.challenge_progress FOR ALL
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;

    IF to_regclass('public.notifications') IS NOT NULL THEN
        DROP POLICY IF EXISTS "System can create notifications" ON public.notifications;
    END IF;
END $$;

-- 5. Tighten orders and order_items SELECT policies (no guest PII reads)
--    while allowing guest & signed-in order_items inserts via SECURITY DEFINER check
CREATE OR REPLACE FUNCTION public.can_insert_order_item(target_order_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.orders o
        WHERE o.id = target_order_id
          AND (o.user_id = auth.uid() OR o.user_id IS NULL)
    );
$$;

GRANT EXECUTE ON FUNCTION public.can_insert_order_item(uuid) TO anon, authenticated;

DO $$
BEGIN
    IF to_regclass('public.orders') IS NOT NULL THEN
        DROP POLICY IF EXISTS orders_select_own ON public.orders;
        CREATE POLICY orders_select_own ON public.orders
            FOR SELECT USING (auth.uid() = user_id);
    END IF;

    IF to_regclass('public.order_items') IS NOT NULL THEN
        DROP POLICY IF EXISTS order_items_select_by_order ON public.order_items;
        CREATE POLICY order_items_select_by_order ON public.order_items
            FOR SELECT USING (
                EXISTS (
                    SELECT 1 FROM public.orders o
                    WHERE o.id = order_id AND o.user_id = auth.uid()
                )
            );

        DROP POLICY IF EXISTS order_items_insert_by_order ON public.order_items;
        CREATE POLICY order_items_insert_by_order ON public.order_items
            FOR INSERT WITH CHECK (public.can_insert_order_item(order_id));
    END IF;
END $$;
