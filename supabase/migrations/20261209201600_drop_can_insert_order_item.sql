-- BUG-133: Retire obsolete SECURITY DEFINER helper public.can_insert_order_item(uuid)
-- now that direct client INSERT policies on order_items have been removed.

DO $$
BEGIN
    IF to_regclass('public.order_items') IS NOT NULL THEN
        DROP POLICY IF EXISTS order_items_insert_by_order ON public.order_items;
    END IF;

    IF to_regprocedure('public.can_insert_order_item(uuid)') IS NOT NULL THEN
        REVOKE ALL ON FUNCTION public.can_insert_order_item(uuid) FROM PUBLIC, anon, authenticated;
    END IF;
END $$;

DROP FUNCTION IF EXISTS public.can_insert_order_item(uuid);
