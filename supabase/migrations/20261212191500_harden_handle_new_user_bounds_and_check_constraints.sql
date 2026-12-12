-- =====================================================================
-- Forward Migration (BUG-069):
--   1. Harden `public.handle_new_user()` (`SECURITY DEFINER SET search_path = ''`)
--      against DECIMAL(5,2) / INTEGER numeric overflows by parsing height & age
--      metadata into `NUMERIC` first and clamping to realistic bounds
--      (height between 50 and 300 cm, age between 10 and 120 years; else NULL).
--   2. Idempotently backfill missing domain CHECK constraints on upgraded
--      `public.profiles` and `public.workout_sessions` columns after safely
--      sanitizing any non-conforming legacy rows.
-- =====================================================================

-- 1. Harden handle_new_user() numeric parsing & bounds
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    raw_height TEXT;
    raw_age TEXT;
    numeric_height NUMERIC;
    numeric_age NUMERIC;
    parsed_height DECIMAL(5,2);
    parsed_age INTEGER;
BEGIN
    raw_height := NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'height', '')), '');
    raw_age := NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'age', '')), '');

    parsed_height := NULL;
    IF raw_height IS NOT NULL AND raw_height ~ '^\d+(\.\d+)?$' THEN
        BEGIN
            numeric_height := raw_height::NUMERIC;
            IF numeric_height >= 50 AND numeric_height <= 300 THEN
                parsed_height := ROUND(numeric_height, 2)::DECIMAL(5,2);
            END IF;
        EXCEPTION
            WHEN numeric_value_out_of_range OR invalid_text_representation THEN
                parsed_height := NULL;
        END;
    END IF;

    parsed_age := NULL;
    IF raw_age IS NOT NULL AND raw_age ~ '^\d+$' THEN
        BEGIN
            numeric_age := raw_age::NUMERIC;
            IF numeric_age >= 10 AND numeric_age <= 120 THEN
                parsed_age := numeric_age::INTEGER;
            END IF;
        EXCEPTION
            WHEN numeric_value_out_of_range OR invalid_text_representation THEN
                parsed_age := NULL;
        END;
    END IF;

    INSERT INTO public.profiles (id, email, full_name, height_cm, age, created_at, updated_at)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', '')), ''), 'Fitness Champion'),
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

-- 2. Backfill CHECK constraints on upgraded profiles & workout_sessions columns
DO $$
DECLARE
    v_attnum SMALLINT;
BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
        -- profiles.gender
        SELECT attnum INTO v_attnum
        FROM pg_attribute
        WHERE attrelid = 'public.profiles'::regclass AND attname = 'gender' AND NOT attisdropped;

        IF v_attnum IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.profiles'::regclass
              AND contype = 'c'
              AND v_attnum = ANY(conkey)
        ) THEN
            UPDATE public.profiles
            SET gender = NULL
            WHERE gender IS NOT NULL
              AND gender NOT IN ('male', 'female', 'other', 'prefer_not_to_say');

            ALTER TABLE public.profiles
                ADD CONSTRAINT profiles_gender_check
                CHECK (gender IN ('male', 'female', 'other', 'prefer_not_to_say'));
        END IF;

        -- profiles.fitness_level
        SELECT attnum INTO v_attnum
        FROM pg_attribute
        WHERE attrelid = 'public.profiles'::regclass AND attname = 'fitness_level' AND NOT attisdropped;

        IF v_attnum IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.profiles'::regclass
              AND contype = 'c'
              AND v_attnum = ANY(conkey)
        ) THEN
            UPDATE public.profiles
            SET fitness_level = 'beginner'
            WHERE fitness_level IS NOT NULL
              AND fitness_level NOT IN ('beginner', 'intermediate', 'advanced', 'expert');

            ALTER TABLE public.profiles
                ADD CONSTRAINT profiles_fitness_level_check
                CHECK (fitness_level IN ('beginner', 'intermediate', 'advanced', 'expert'));
        END IF;

        -- profiles.profile_visibility
        SELECT attnum INTO v_attnum
        FROM pg_attribute
        WHERE attrelid = 'public.profiles'::regclass AND attname = 'profile_visibility' AND NOT attisdropped;

        IF v_attnum IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.profiles'::regclass
              AND contype = 'c'
              AND v_attnum = ANY(conkey)
        ) THEN
            UPDATE public.profiles
            SET profile_visibility = 'public'
            WHERE profile_visibility IS NOT NULL
              AND profile_visibility NOT IN ('public', 'friends', 'private');

            ALTER TABLE public.profiles
                ADD CONSTRAINT profiles_profile_visibility_check
                CHECK (profile_visibility IN ('public', 'friends', 'private'));
        END IF;
    END IF;

    IF to_regclass('public.workout_sessions') IS NOT NULL THEN
        -- workout_sessions.session_type
        SELECT attnum INTO v_attnum
        FROM pg_attribute
        WHERE attrelid = 'public.workout_sessions'::regclass AND attname = 'session_type' AND NOT attisdropped;

        IF v_attnum IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.workout_sessions'::regclass
              AND contype = 'c'
              AND v_attnum = ANY(conkey)
        ) THEN
            UPDATE public.workout_sessions
            SET session_type = NULL
            WHERE session_type IS NOT NULL
              AND session_type NOT IN ('quick', 'custom', 'guided', 'challenge');

            ALTER TABLE public.workout_sessions
                ADD CONSTRAINT workout_sessions_session_type_check
                CHECK (session_type IN ('quick', 'custom', 'guided', 'challenge'));
        END IF;

        -- workout_sessions.status
        SELECT attnum INTO v_attnum
        FROM pg_attribute
        WHERE attrelid = 'public.workout_sessions'::regclass AND attname = 'status' AND NOT attisdropped;

        IF v_attnum IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.workout_sessions'::regclass
              AND contype = 'c'
              AND v_attnum = ANY(conkey)
        ) THEN
            UPDATE public.workout_sessions
            SET status = 'completed'
            WHERE status IS NOT NULL
              AND status NOT IN ('in_progress', 'paused', 'completed', 'abandoned');

            ALTER TABLE public.workout_sessions
                ADD CONSTRAINT workout_sessions_status_check
                CHECK (status IN ('in_progress', 'paused', 'completed', 'abandoned'));
        END IF;

        -- workout_sessions.perceived_difficulty
        SELECT attnum INTO v_attnum
        FROM pg_attribute
        WHERE attrelid = 'public.workout_sessions'::regclass AND attname = 'perceived_difficulty' AND NOT attisdropped;

        IF v_attnum IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'public.workout_sessions'::regclass
              AND contype = 'c'
              AND v_attnum = ANY(conkey)
        ) THEN
            UPDATE public.workout_sessions
            SET perceived_difficulty = NULL
            WHERE perceived_difficulty IS NOT NULL
              AND (perceived_difficulty < 1 OR perceived_difficulty > 10);

            ALTER TABLE public.workout_sessions
                ADD CONSTRAINT workout_sessions_perceived_difficulty_check
                CHECK (perceived_difficulty >= 1 AND perceived_difficulty <= 10);
        END IF;
    END IF;
END $$;
