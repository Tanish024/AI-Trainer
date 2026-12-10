-- BUG-064: Add confirmation_sent_at timestamp column to public.orders
-- so send-order-confirmation can atomically enforce single-send idempotency.

DO $$
BEGIN
    IF to_regclass('public.orders') IS NOT NULL THEN
        ALTER TABLE public.orders
            ADD COLUMN IF NOT EXISTS confirmation_sent_at TIMESTAMPTZ;
    END IF;
END $$;
