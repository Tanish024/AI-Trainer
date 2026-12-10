-- BUG-131: Validate JSONB line item objects and quantity format strictly before
-- casting/summing to INTEGER in public.create_supplement_order so malformed inputs
-- raise deterministic ERRCODE = '22023' instead of raw 22P02/22003 SQL cast errors.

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
    v_raw_row RECORD;
    v_raw_qty TEXT;
    v_item RECORD;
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

    IF jsonb_array_length(p_items) > 100 THEN
        RAISE EXCEPTION 'Order cannot contain more than 100 items' USING ERRCODE = '22023';
    END IF;

    -- Validate every JSONB element and quantity string/number before casting to INTEGER
    FOR v_raw_row IN
        SELECT elem
        FROM jsonb_array_elements(p_items) AS elem
    LOOP
        IF jsonb_typeof(v_raw_row.elem) IS DISTINCT FROM 'object' THEN
            RAISE EXCEPTION 'Each order item must be a JSON object' USING ERRCODE = '22023';
        END IF;

        v_product_id := TRIM(COALESCE(v_raw_row.elem->>'product_id', ''));
        v_raw_qty := TRIM(COALESCE(v_raw_row.elem->>'quantity', ''));

        IF v_raw_qty !~ '^[1-9][0-9]{0,2}$' THEN
            RAISE EXCEPTION 'Invalid item quantity for product %', v_product_id USING ERRCODE = '22023';
        END IF;

        IF v_raw_qty::INTEGER < 1 OR v_raw_qty::INTEGER > 100 THEN
            RAISE EXCEPTION 'Invalid item quantity for product %', v_product_id USING ERRCODE = '22023';
        END IF;
    END LOOP;

    -- Aggregate and validate items against authoritative server-side catalog
    FOR v_item IN
        SELECT
            TRIM(COALESCE(elem->>'product_id', '')) AS product_id,
            SUM(TRIM(elem->>'quantity')::INTEGER)::INTEGER AS quantity
        FROM jsonb_array_elements(p_items) AS elem
        GROUP BY TRIM(COALESCE(elem->>'product_id', ''))
    LOOP
        v_product_id := v_item.product_id;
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
