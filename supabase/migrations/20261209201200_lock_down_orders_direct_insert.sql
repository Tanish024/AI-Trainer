-- BUG-001: Close direct client INSERT access on orders and order_items.
-- All client orders (guest and authenticated) must be created atomically via
-- the server-validated SECURITY DEFINER RPC public.create_supplement_order().

DO $$
BEGIN
    IF to_regclass('public.orders') IS NOT NULL THEN
        DROP POLICY IF EXISTS orders_insert_self ON public.orders;
        REVOKE INSERT ON TABLE public.orders FROM PUBLIC, anon, authenticated;
    END IF;

    IF to_regclass('public.order_items') IS NOT NULL THEN
        DROP POLICY IF EXISTS order_items_insert_by_order ON public.order_items;
        REVOKE INSERT ON TABLE public.order_items FROM PUBLIC, anon, authenticated;
    END IF;
END $$;
