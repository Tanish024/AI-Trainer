-- =====================================================================
-- Forward Migration (BUG-065):
--   1. Remove legacy duplicate UPDATE trigger `handle_profiles_updated_at`
--      from `public.profiles` so only canonical `update_profiles_updated_at`
--      (calling `public.update_updated_at_column()` with `SET search_path = ''`)
--      executes on profile updates.
--   2. Drop unused `public.handle_updated_at()` (or harden `search_path` if
--      any external trigger still depends on it).
-- =====================================================================

DO $$
DECLARE
    fn_oid oid;
BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS handle_profiles_updated_at ON public.profiles;

        -- Preserve/ensure the canonical updated_at trigger on public.profiles
        IF NOT EXISTS (
            SELECT 1
            FROM pg_trigger
            WHERE tgrelid = 'public.profiles'::regclass
              AND tgname = 'update_profiles_updated_at'
              AND NOT tgisinternal
        ) AND to_regprocedure('public.update_updated_at_column()') IS NOT NULL THEN
            CREATE TRIGGER update_profiles_updated_at
                BEFORE UPDATE ON public.profiles
                FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
        END IF;
    END IF;

    fn_oid := to_regprocedure('public.handle_updated_at()');
    IF fn_oid IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_trigger
            WHERE tgfoid = fn_oid
        ) THEN
            DROP FUNCTION public.handle_updated_at();
        ELSE
            ALTER FUNCTION public.handle_updated_at() SET search_path = '';
        END IF;
    END IF;
END $$;
