-- BUG-132: Restrict public.update_system_stats() execution strictly to service_role
-- so anonymous and regular authenticated PostgREST callers cannot run full-table refreshes.

DO $$
BEGIN
    IF to_regprocedure('public.update_system_stats()') IS NOT NULL THEN
        REVOKE ALL ON FUNCTION public.update_system_stats() FROM PUBLIC, anon, authenticated;
        GRANT EXECUTE ON FUNCTION public.update_system_stats() TO service_role;
    END IF;
END $$;
