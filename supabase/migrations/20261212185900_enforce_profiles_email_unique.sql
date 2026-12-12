-- =====================================================================
-- Forward Migration (BUG-066):
--   Enforce consistent uniqueness on `public.profiles(email)` across both
--   fresh and upgraded databases (while permitting multiple NULL values).
--   Safely nullifies duplicate non-null emails on secondary rows before
--   creating `idx_profiles_email_unique`.
-- =====================================================================

DO $$
DECLARE
    dup_count INTEGER;
BEGIN
    IF to_regclass('public.profiles') IS NULL THEN
        RETURN;
    END IF;

    -- Keep the latest/lowest-id row per non-null email and clear duplicates
    -- without deleting user profile records.
    WITH ranked AS (
        SELECT
            id,
            ROW_NUMBER() OVER (
                PARTITION BY email
                ORDER BY
                    updated_at DESC NULLS LAST,
                    created_at DESC NULLS LAST,
                    id ASC
            ) AS rn
        FROM public.profiles
        WHERE email IS NOT NULL
    )
    UPDATE public.profiles p
    SET email = NULL,
        updated_at = NOW()
    FROM ranked r
    WHERE p.id = r.id
      AND r.rn > 1;

    GET DIAGNOSTICS dup_count = ROW_COUNT;
    IF dup_count > 0 THEN
        RAISE NOTICE 'Cleared % duplicate non-null email value(s) on public.profiles before creating idx_profiles_email_unique.', dup_count;
    END IF;

    EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique ON public.profiles (email) WHERE email IS NOT NULL';
END $$;
