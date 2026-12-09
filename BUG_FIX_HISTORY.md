# Bug Fix Execution History — AI-Trainer

## Execution Progress
- **Total Planned Bugs:** 133
- **Completed:** 1 (`BUG-001`)
- **Remaining:** 132
- **Failed / Blocked:** 0

---

## BUG-001 — Direct Client INSERT Policies Still Expose `orders` and `order_items`
- **Bug ID:** BUG-001
- **Status:** FIXED AND VERIFIED (code/migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261209201200_lock_down_orders_direct_insert.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261209201200_lock_down_orders_direct_insert.sql)
- **Changes Implemented:**
  - Dropped legacy `orders_insert_self` policy on `public.orders` and `order_items_insert_by_order` policy on `public.order_items` inside an idempotent `DO $$ ... END $$;` block guarded with `to_regclass(...) IS NOT NULL`.
  - Revoked direct `INSERT` table privileges on `public.orders` and `public.order_items` from `PUBLIC`, `anon`, and `authenticated`, preserving `SELECT` own-order RLS policies (`orders_select_own`, `order_items_select_by_order`), `service_role`, and `SECURITY DEFINER` RPC `public.create_supplement_order(...)` access.
  - Verified via codebase grep that `src/pages/Checkout.tsx` calls `supabase.rpc("create_supplement_order", ...)` exclusively and zero client code calls `.from("orders").insert` or `.from("order_items").insert`.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
  - Static check (`git` + codebase grep + SQL inspection): Verified migration ordering and no direct client `.from('orders'|'order_items').insert(...)` callers exist.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:**
  - Supabase CLI is not installed in the local workspace (`psql.exe` client exists without a linked local/remote DB execution), so this migration SQL has not yet been applied to the remote Supabase project (`supabase db push` requires explicit deployment approval).
  - Obsolete helper `public.can_insert_order_item(uuid)` remains intentionally queued under `BUG-133` (in Part 1) so each bug stays cleanly isolated.
