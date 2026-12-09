# Complete Bug Fix Prompt Playbook (Ordered Execution Plan)

This document contains **133 individual, copy-paste-ready fix prompts** (`BUG-001` through `BUG-133`), organized into **7 execution parts** in strict dependency and risk order. Execute one prompt at a time (or one cohesive migration PR where noted) so every fix remains isolated, verifiable, and safe.

## Execution Roadmap Overview
- **Part 1 — Critical Security & Database Integrity (`BUG-001`, `BUG-002`, `BUG-133`):** Close direct PostgREST `orders` write bypasses and unscoped `SECURITY DEFINER` RPCs before touching edge functions or UI.
- **Part 2 — High-Priority Backend, Edge Function & RLS Hardening (`BUG-003`, `BUG-004`, `BUG-132`, `BUG-063`, `BUG-064`, `BUG-131`):** Fail closed on order verification, enforce friendship acceptance authorization, prevent anonymous stats DoS, and add email idempotency.
- **Part 3 — High-Priority Computer Vision & Runtime Bugs (`BUG-005`–`BUG-010`):** Fix camera error gating, trainer capture stream leaks, PoseMatch joint angle mapping, ChartTooltip zero-value rendering, dead `LiveAccuracyMatcher`, and core test gaps.
- **Part 4 — Migrations, API Layer & Backend Services (`BUG-019`, `BUG-025`–`BUG-034`, `BUG-065`–`BUG-070`, `BUG-086`–`BUG-088`):** Reconcile triggers, seed data, storage paths, URL encoding, and per-map Places instances.
- **Part 5 — CV Hooks, Biomechanics & Canvas Polish (`BUG-014`, `BUG-015`, `BUG-020`–`BUG-024`, `BUG-035`–`BUG-037`, `BUG-046`–`BUG-048`, `BUG-055`, `BUG-059`, `BUG-062`, `BUG-079`, `BUG-080`, `BUG-083`–`BUG-085`, `BUG-091`, `BUG-106`):** Eliminate `> 1` heuristics, normalize MoveNet outputs consistently, and refine PoseMatch/Workout overlays.
- **Part 6 — UI Primitives, Pages, Validation & Accessibility (`BUG-011`–`BUG-013`, `BUG-016`–`BUG-018`, `BUG-038`–`BUG-045`, `BUG-049`–`BUG-054`, `BUG-056`–`BUG-058`, `BUG-060`, `BUG-061`, `BUG-081`, `BUG-082`, `BUG-089`, `BUG-090`, `BUG-092`–`BUG-105`, `BUG-107`–`BUG-128`):** Fix dark-mode token alignment, status filtering, responsive nav, keyboard accessibility, React keys, and `type="button"` semantics.
- **Part 7 — Configs, CI/CD, Hygiene & Expanded Regression Tests (`BUG-071`–`BUG-078`, `BUG-129`, `BUG-130`):** Harden CI permissions, align configs/docs, and add remaining regression coverage.

---

# PART 1: Critical Security & Database Integrity

**Execution Order Rationale:** Database RLS and `SECURITY DEFINER` RPCs protect live user privacy and financial order integrity at the data layer. Fixing `BUG-001`, `BUG-002`, and `BUG-133` first ensures no later Edge Function or client changes rely on insecure table inserts or leaky RPCs.

## BUG-002: Unscoped `SECURITY DEFINER` RPCs Allow Cross-User Private Data Access

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-002

Problem:
Four `SECURITY DEFINER` RPC functions (`get_user_workout_stats`, `get_recommended_exercises`, `get_friends_leaderboard`, and `get_global_leaderboard`) bypass RLS without enforcing `auth.uid()` authorization checks or restricting `PUBLIC` execute grants, and `get_global_leaderboard` exposes users whose `profile_visibility` is `'private'` or `'friends'`.

Root Cause:
`supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L337-L398, L400-L440, L485-L519, L521-L556) recreated these RPCs as `SECURITY DEFINER` accepting any `user_uuid` without asserting `auth.uid() = user_uuid`, omitted `REVOKE ALL ... FROM PUBLIC`, and filtered `get_global_leaderboard` only on `show_on_leaderboard`.

Affected Files:
- `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql`
- New forward timestamped migration under `supabase/migrations/`

Affected Functions/Components:
- `public.get_user_workout_stats(UUID, INTEGER)`
- `public.get_recommended_exercises(UUID, INTEGER)`
- `public.get_friends_leaderboard(UUID)`
- `public.get_global_leaderboard(INTEGER)`

Expected Behavior:
User-scoped RPCs (`get_user_workout_stats`, `get_recommended_exercises`, `get_friends_leaderboard`) must only allow an authenticated caller to query their own `auth.uid()`. `get_global_leaderboard` must only include profiles where `COALESCE(p.profile_visibility, 'public') = 'public'` AND `COALESCE(p.show_on_leaderboard, true) = true`.

Required Changes:
1. Create a forward SQL migration redefining `get_user_workout_stats`, `get_recommended_exercises`, and `get_friends_leaderboard` with an explicit guard at the top: `IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM user_uuid THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501'; END IF;`.
2. Update `get_global_leaderboard` `WHERE` clause to require `COALESCE(p.show_on_leaderboard, true) = true AND COALESCE(p.profile_visibility, 'public') = 'public'`.
3. Issue `REVOKE ALL ON FUNCTION ... FROM PUBLIC` on all four functions, granting `EXECUTE` to `authenticated` on the user-scoped RPCs and to `anon, authenticated` (or `authenticated` only if leaderboard requires login) on `get_global_leaderboard`.

Important Considerations:
- Preserve existing functionality.
- Do not introduce unrelated changes.
- Follow the existing architecture and `src/integrations/supabase/types.ts` RPC parameter/return signatures.
- Handle edge cases (`auth.uid() IS NULL`, `user_uuid IS NULL`).
- Maintain compatibility with existing callers (`src/lib/api/index.ts`).
- Avoid temporary or hardcoded solutions.

Testing Requirements:
- Call `get_user_workout_stats`, `get_recommended_exercises`, and `get_friends_leaderboard` as User A with User B's UUID and as `anon`, asserting error `42501`.
- Call each as User A with User A's UUID and verify expected rows return.
- Insert a profile with `profile_visibility = 'private'` and `show_on_leaderboard = true`, then verify it is excluded from `get_global_leaderboard`.

Acceptance Criteria:
No client can read another user's private stats, recommendations, or friend graph via RPC, and private profiles never appear on the global leaderboard.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-133: Obsolete `can_insert_order_item(uuid)` Remains Exposed After Direct Order Inserts Are Removed

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-133

Problem:
`public.can_insert_order_item(uuid)` (`SECURITY DEFINER`) remains granted to `anon` and `authenticated`, creating an unnecessary RPC existence oracle for guest order UUIDs once client-side inserts on `order_items` are replaced by `create_supplement_order`.

Root Cause:
`202510090115_create_orders.sql` and `20261206000000_reconcile_schema_and_harden_rls.sql` created `can_insert_order_item(uuid)` for the `order_items_insert_by_order` policy, and PR 6 did not drop the function after introducing `create_supplement_order`.

Affected Files:
- `supabase/migrations/202510090115_create_orders.sql` (L49-L63)
- `supabase/migrations/20261206000000_reconcile_schema_and_harden_rls.sql` (L147-L161)
- New forward timestamped migration under `supabase/migrations/`

Affected Functions/Components:
- `public.can_insert_order_item(uuid)`

Expected Behavior:
Once `order_items_insert_by_order` is dropped (BUG-001), `public.can_insert_order_item(uuid)` should be cleanly dropped so no guest-order existence oracle remains callable via PostgREST.

Required Changes:
1. Ensure `order_items_insert_by_order` is dropped first (BUG-001 dependency).
2. Add `REVOKE ALL ON FUNCTION public.can_insert_order_item(uuid) FROM PUBLIC;` and `DROP FUNCTION IF EXISTS public.can_insert_order_item(uuid);` in the forward migration.

Important Considerations:
- Preserve existing functionality (`create_supplement_order` does not use `can_insert_order_item`).
- Do not introduce unrelated changes.
- Verify no RLS policy still depends on `can_insert_order_item(uuid)` before dropping it.
- Handle idempotency cleanly (`IF EXISTS`).

Testing Requirements:
- Apply migration locally (`supabase db reset` or migration up) and confirm zero dependency errors.
- Confirm `supabase.rpc('can_insert_order_item', ...)` is unavailable.

Acceptance Criteria:
`can_insert_order_item(uuid)` is cleanly removed with zero broken policies or checkout regressions.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

---

# PART 2: High-Priority Backend, Edge Function & RLS Security

**Execution Order Rationale:** After locking down direct table inserts and user-scoped RPCs (Part 1), harden the remaining backend boundaries: fail closed in `send-order-confirmation` (`BUG-003`, `BUG-063`, `BUG-064`), lock down friendship updates (`BUG-004`), restrict `update_system_stats` (`BUG-132`), and guard JSONB integer parsing (`BUG-131`).

## BUG-003: Order Confirmation Edge Function Fails Open When `SUPABASE_SERVICE_ROLE_KEY` Is Missing

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-003

Problem:
`supabase/functions/send-order-confirmation/index.ts` silently skips database verification of `orderId`, items, and totals whenever `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing, allowing unauthenticated callers to send arbitrary confirmation emails via Resend.

Root Cause:
Line 206 wraps `verifyOrderInDatabase(...)` inside `if (supabaseUrl && serviceRoleKey)` and falls through directly to `renderHtml(verifiedPayload)` if either variable is undefined.

Affected Files:
- `supabase/functions/send-order-confirmation/index.ts` (L203-L238)

Affected Functions/Components:
- `serve` handler, `verifyOrderInDatabase`

Expected Behavior:
Database order verification must be mandatory. If `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing, the Edge Function must fail closed with HTTP 500 without contacting Resend.

Required Changes:
1. Check `if (!supabaseUrl || !serviceRoleKey)` immediately alongside the `RESEND_API_KEY` check and return HTTP 500 `{ error: "Server configuration error" }`.
2. Unconditionally require a valid `orderId` UUID and run `verifyOrderInDatabase(...)` before rendering or sending any email.

Important Considerations:
- Preserve existing CORS headers on all error responses.
- Do not introduce unrelated changes.
- Handle missing/malformed env vars cleanly without leaking secret names to external callers if possible.
- Maintain compatibility with `src/pages/Checkout.tsx`.

Testing Requirements:
- Test Edge Function invocation with `SUPABASE_SERVICE_ROLE_KEY` unset and verify HTTP 500 and zero calls to `https://api.resend.com/emails`.
- Test valid `orderId` + matching `email` when configured and confirm email sends cleanly.

Acceptance Criteria:
The Edge Function never sends an email without first verifying the order record in Supabase.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-004: `friendships` UPDATE Policy Allows Senders to Self-Accept Pending Requests

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-004

Problem:
The `UPDATE` RLS policy on `public.friendships` (`\"Users can update own friendships\"`) uses symmetric `auth.uid() = user_id OR auth.uid() = friend_id`, allowing the requester (`user_id`) to self-accept their own outgoing `'pending'` friend request and immediately gain access to friends-only data.

Root Cause:
`supabase/migrations/20251005174800_row_level_security.sql` (L356-L359) does not distinguish requester (`user_id`) from recipient (`friend_id`) during `UPDATE` status transitions.

Affected Files:
- `supabase/migrations/20251005174800_row_level_security.sql` (L356-L359)
- New forward timestamped migration under `supabase/migrations/`

Affected Functions/Components:
- RLS policy `\"Users can update own friendships\"` on `public.friendships`

Expected Behavior:
Only the request recipient (`auth.uid() = friend_id`) may update a `'pending'` friendship to `'accepted'` (or `'blocked'`/`'declined'`). Neither party should be able to mutate `user_id` or `friend_id` after insert, and a requester cannot self-accept.

Required Changes:
1. Create a forward SQL migration dropping `\"Users can update own friendships\"` on `public.friendships`.
2. Create an updated policy (or recipient-acceptance policy + `BEFORE UPDATE` trigger if needed to lock `user_id`/`friend_id`) requiring `auth.uid() = friend_id` to transition `status` to `'accepted'` while allowing either participant only to `'blocked'` (or restrict `UPDATE` strictly to `auth.uid() = friend_id` since canceling/unfriending uses `DELETE` which already allows `user_id OR friend_id`).
3. Ensure `SocialAPI.acceptFriendRequest` in `src/lib/api/index.ts` continues working for `friend_id`.

Important Considerations:
- Preserve `DELETE` permissions for both `user_id` and `friend_id` (canceling outgoing requests or unfriending).
- Do not introduce unrelated changes.
- Prevent `user_id` / `friend_id` swapping during `UPDATE` via a `WITH CHECK` clause or trigger.

Testing Requirements:
- Authenticate as requester (`user_id`) and attempt `supabase.from('friendships').update({ status: 'accepted' }).eq('id', rowId)`; assert failure.
- Authenticate as recipient (`friend_id`) and confirm `.update({ status: 'accepted' })` succeeds.

Acceptance Criteria:
Requesters cannot self-accept friend requests via PostgREST, while recipients can still accept normally.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-132: `update_system_stats()` Is `SECURITY DEFINER` With Default `PUBLIC` Execute Privileges

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-132

Problem:
`public.update_system_stats()` is declared `SECURITY DEFINER` in `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L442-L483) without revoking default `PUBLIC` execute permissions, allowing anonymous PostgREST callers to trigger 5 full-table aggregate queries and writes repeatedly.

Root Cause:
PostgreSQL grants `EXECUTE` to `PUBLIC` automatically on newly created functions unless explicitly revoked, and PR 6 omitted `REVOKE ALL ON FUNCTION public.update_system_stats() FROM PUBLIC;`.

Affected Files:
- `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L442-L483)
- New forward timestamped migration under `supabase/migrations/`

Affected Functions/Components:
- `public.update_system_stats()`

Expected Behavior:
Only privileged backend/service roles (or internal database jobs) should execute `public.update_system_stats()`.

Required Changes:
1. Add `REVOKE ALL ON FUNCTION public.update_system_stats() FROM PUBLIC;` in a forward migration.
2. Grant `EXECUTE` strictly to `service_role` (verify whether any frontend code calls `rpc('update_system_stats')` — grep confirms none).

Important Considerations:
- Preserve existing functionality for backend maintenance jobs.
- Do not introduce unrelated changes.

Testing Requirements:
- Attempt `supabase.rpc('update_system_stats')` using `anon` and `authenticated` keys and verify permission denied.

Acceptance Criteria:
Anonymous and regular authenticated clients can no longer execute `update_system_stats()` via PostgREST.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-063: `supabase/config.toml` Omits Explicit `[functions.send-order-confirmation]` `verify_jwt` Setting

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-063

Problem:
`supabase/config.toml` only defines `project_id`, leaving `verify_jwt` for `send-order-confirmation` implicit (Supabase CLI defaults to `verify_jwt = true`, which blocks guest checkouts from invoking the order confirmation function when deployed via CLI).

Root Cause:
No `[functions.send-order-confirmation]` configuration section was declared in `supabase/config.toml`.

Affected Files:
- `supabase/config.toml` (L1)

Affected Functions/Components:
- Edge Function `send-order-confirmation` deployment config

Expected Behavior:
`supabase/config.toml` explicitly declares `verify_jwt = false` under `[functions.send-order-confirmation]`, aligning with guest + authenticated checkout protected by strict server-side order/email verification (BUG-003, BUG-064).

Required Changes:
1. Ensure BUG-003 and BUG-064 are applied so `send-order-confirmation` verifies orders fail-closed in DB.
2. Add `[functions.send-order-confirmation]` with `verify_jwt = false` in `supabase/config.toml`.

Important Considerations:
- Preserve existing `project_id` in `supabase/config.toml`.
- Do not introduce unrelated changes.
- Only use `verify_jwt = false` together with fail-closed DB `orderId` + `email` matching and idempotency.

Testing Requirements:
- Validate `supabase/config.toml` syntax cleanly (`supabase functions serve` or TOML parser).

Acceptance Criteria:
`supabase/config.toml` explicitly documents and configures `verify_jwt = false` for `send-order-confirmation`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-064: `send-order-confirmation` Falls Back to Payload Items, Lacks Idempotency & Leaks Error Details

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-064

Problem:
In `supabase/functions/send-order-confirmation/index.ts`, line 233 falls back to client-supplied `payload.items` if DB `items` are empty, there is no idempotency guard (`confirmation_sent_at`) preventing repeated email spam for an existing order, and line 262 leaks raw Resend API error JSON (`details: data`) in HTTP 500 responses.

Root Cause:
Missing `confirmation_sent_at` timestamp check/update on `public.orders`, permissive `verification.items.length > 0 ? ... : payload.items` fallback, and verbose error payload serialization.

Affected Files:
- `supabase/functions/send-order-confirmation/index.ts` (L229-L266)
- New forward migration adding `confirmation_sent_at TIMESTAMPTZ` to `public.orders`

Affected Functions/Components:
- `verifyOrderInDatabase`, `serve` handler in `send-order-confirmation`

Expected Behavior:
The Edge Function rejects orders with 0 verified DB items, prevents duplicate confirmation emails for the same `orderId` (atomic check/stamp on `confirmation_sent_at`), and returns generic error JSON without raw Resend `details`.

Required Changes:
1. Add `confirmation_sent_at TIMESTAMPTZ` column to `public.orders` via forward migration.
2. Reject empty `verification.items` (`verification.items.length === 0`) with HTTP 400/422 instead of using untrusted `payload.items`.
3. Atomically claim/check `confirmation_sent_at IS NULL` before sending via Resend (returning idempotent HTTP 200 `{ ok: true, alreadySent: true }` if already sent), and clear/leave unstamped if Resend fails so genuine retries still work.
4. Remove `details: data` from the HTTP 500 response on line 262 (keep server-side `console.error`).

Important Considerations:
- Preserve CORS headers on all responses.
- Handle concurrent double-clicks cleanly so only one Resend request fires.
- Maintain compatibility with `Checkout.tsx` expecting `fnData?.ok`.

Testing Requirements:
- Send two confirmation requests for the same `orderId` + `email` and verify Resend is only called once.
- Test Resend HTTP 4xx/5xx error mock and confirm response body hides raw `details`.

Acceptance Criteria:
No duplicate confirmation emails are dispatched per order, untrusted `payload.items` are never used, and raw third-party error payloads are hidden.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-131: `create_supplement_order` Raw `::INTEGER` Cast Throws SQL `22P02` Instead of Controlled Validation Error

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-131

Problem:
`public.create_supplement_order` in `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L604) casts `(elem->>'quantity')::INTEGER` directly inside the `GROUP BY` query before validating the text, throwing raw PostgreSQL cast/overflow errors (`22P02` or `22003`) instead of clean `22023` `'Invalid item quantity'`.

Root Cause:
Direct SQL `::INTEGER` cast on untrusted JSONB text values before checking numeric format and digit length.

Affected Files:
- `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L601-L613)
- New forward timestamped migration under `supabase/migrations/`

Affected Functions/Components:
- `public.create_supplement_order`

Expected Behavior:
Non-numeric, negative, float, or oversized quantity strings (`\"abc\"`, `\"1.5\"`, `\"99999999999\"`) raise a structured `ERRCODE = '22023'` validation exception rather than a raw SQL cast/overflow exception.

Required Changes:
1. Create a forward SQL migration updating `public.create_supplement_order` so before casting `elem->>'quantity'` to integer, each element is validated via regex (e.g., `elem->>'quantity' ~ '^[1-9][0-9]{0,2}$'` or checking raw elements first and raising `ERRCODE = '22023'`).
2. Keep `SUM(...)::INTEGER` bounded cleanly (`< 1` or `> 100` raises `22023`).

Important Considerations:
- Preserve exact RPC signature and return columns (`order_id`, `subtotal`, `shipping`, `total`, `items`).
- Do not introduce unrelated changes.
- Handle JSON numbers as well as numeric strings (`elem->>'quantity'` handles both `{"quantity": 2}` and `{"quantity": "2"}`).

Testing Requirements:
- Call `create_supplement_order` with `quantity: "abc"`, `quantity: 99999999999`, and `quantity: 0` and verify `ERRCODE = '22023'`.
- Call with valid `quantity: 2` and verify order creation succeeds.

Acceptance Criteria:
Malformed JSONB quantities produce deterministic `22023` validation errors instead of unhandled SQL cast/overflow errors.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

---

# PART 3: High-Priority Computer Vision & Runtime Fixes

**Execution Order Rationale:** These 6 `HIGH`-severity client defects directly impact live workout counting, stream cleanup, PoseMatch joint accuracy, Recharts tooltips, dead CV matcher code, and regression test coverage.

## BUG-005: `Workout.tsx` `startWorkout()` Continues Even When Camera Permission Fails

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-005

Problem:
In `src/pages/Workout.tsx`, `startCamera()` catches `getUserMedia` errors internally and returns `Promise<void>`, so `startWorkout()` continues executing even when camera access fails — activating the timer, starting the detection loop over an empty `<video>`, speaking `'Workout started'`, and showing a `'Workout started!'` toast alongside the camera error toast.

Root Cause:
`startCamera()` (L502-L535) has no boolean/error return signal to tell `startWorkout()` (L761-L793) that camera setup failed.

Affected Files:
- `src/pages/Workout.tsx` (L502-L535, L761-L793)

Affected Functions/Components:
- `startCamera`, `startWorkout` in `Workout`

Expected Behavior:
When camera access is denied, missing, or fails (or component unmounts mid-setup), `startCamera()` returns `false` and `startWorkout()` aborts immediately without setting `isActive`, starting the timer, or invoking `voiceCoach.speak('Workout started...')`.

Required Changes:
1. Update `startCamera()` to return `Promise<boolean>`: `true` once stream is attached cleanly, and `false` if `!isMountedRef.current || !videoRef.current` or `catch` runs.
2. In `startWorkout()`, check `if (!cameraReady) { const ok = await startCamera(); if (!ok) return; }`.

Important Considerations:
- Preserve existing functionality when camera starts cleanly or is already ready.
- Do not introduce unrelated changes.
- Handle concurrent double-clicks on Start Workout cleanly.

Testing Requirements:
- Test `startWorkout` with `navigator.mediaDevices.getUserMedia` rejecting (`NotAllowedError`) and verify `isActive` remains `false`, `voiceCoach.speak` is not called, and no `'Workout started!'` toast fires.
- Verify normal start still works when `getUserMedia` resolves.

Acceptance Criteria:
Denied/failed camera access aborts workout start cleanly with only the camera error message shown.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-006: `PoseMatch.tsx` `startTrainerCapture()` Leaks Stream on `vid.play()` Failure & Misses `ended` Handler

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-006

Problem:
In `src/pages/PoseMatch.tsx` (`startTrainerCapture`, L223-L256), if `await vid.play()` throws after `getDisplayMedia()` resolves, active screen-share stream tracks leak without `track.stop()`. Additionally, no `'ended'` event listener is attached to the captured video track, so clicking the browser's 'Stop sharing' button leaves `isTrainerCaptureActive` stuck `true`.

Root Cause:
`trainerStreamRef.current` is not stopped in `catch` when `vid.play()` fails, and `track.addEventListener('ended', ...)` is never registered or cleaned up.

Affected Files:
- `src/pages/PoseMatch.tsx` (L223-L271)

Affected Functions/Components:
- `startTrainerCapture`, `stopTrainerCapture` in `PoseMatch`

Expected Behavior:
If `vid.play()` fails, all `getDisplayMedia` stream tracks stop immediately and `trainerStreamRef.current` is cleared. When the user clicks the browser's 'Stop sharing' bar, `stopTrainerCapture` cleans up UI state and processing cleanly.

Required Changes:
1. Store `stream` in a local variable before attaching to `vid` and clean up `stream.getTracks().forEach(t => t.stop())` + `trainerStreamRef.current = null` in the `catch` block if `vid.play()` fails.
2. Register an `'ended'` listener on `stream.getVideoTracks()[0]` that triggers `stopTrainerCapture` cleanup, and remove the listener cleanly inside `stopTrainerCapture` / unmount cleanup.

Important Considerations:
- Avoid circular hook dependencies or stale closures between `startTrainerCapture` and `stopTrainerCapture` (store cleanup callback in a ref if needed).
- Preserve user webcam processing when trainer capture stops.
- Do not introduce unrelated changes.

Testing Requirements:
- Mock `getDisplayMedia` + failing `vid.play()` and assert every track's `stop()` method is called.
- Trigger `ended` on mocked screen-share track and verify `isTrainerCaptureActive` resets to `false`.

Acceptance Criteria:
Screen-share streams never leak on playback errors and browser 'Stop sharing' cleanly resets trainer capture state.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-007: `PoseMatch.tsx` `jointDetails` Drops Valid `0°` Angles, Hardcodes Confidence, and Emits Missing-Joint Rows

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-007

Problem:
In `src/pages/PoseMatch.tsx` (`jointDetails`, L281-L306), `calculateJointAngles` keys (`leftShoulder`, `rightElbow`, etc.) do not match `realTimeFeedback.jointAccuracies` group keys (`shoulders`, `elbows`, `hips`, `knees`, `ankles`), causing `userAngle` and `trainerAngle` to resolve to `0`, `userAngle && trainerAngle` drops valid `0°` angles, and `confidence` is hardcoded to `0.9`.

Root Cause:
`(u as Record<string, number | undefined>)[joint]` looks up plural group names (`'shoulders'`, `'hips'`, etc.) on an object keyed by bilateral joint names (`'leftShoulder'`, `'rightShoulder'`, etc.), combined with truthiness checks (`userAngle && trainerAngle`).

Affected Files:
- `src/pages/PoseMatch.tsx` (L281-L306)
- Related helper `src/utils/poseUtils.ts`

Affected Functions/Components:
- `jointDetails` `useMemo` in `PoseMatch`

Expected Behavior:
Each group row in `jointDetails` maps cleanly to its corresponding bilateral angles (e.g. mean of valid `left*`/`right*` angles, omitting angle diff when no valid angle exists for `ankles`), checks `Number.isFinite(userAngle) && Number.isFinite(trainerAngle)` without dropping `0°`, and computes real visibility confidence from pose keypoints.

Required Changes:
1. Create a small pure mapping helper (e.g. in `PoseMatch.tsx` or `poseUtils.ts`) mapping `shoulders`, `elbows`, `hips`, `knees` to corresponding bilateral joint angles and keypoint confidence scores.
2. Replace `userAngle && trainerAngle` truthiness checks with explicit finite numeric checks (`typeof userAngle === 'number' && Number.isFinite(userAngle)`).
3. Replace hardcoded `confidence: 0.9` with the mean visibility score of the underlying user/trainer keypoints for that joint group (clamped `[0, 1]`).

Important Considerations:
- Preserve `JointAccuracyDetails` interface shape expected by `EnhancedOutputSystem.tsx`.
- Coordinate cleanly with BUG-022 regarding ankle angle handling.
- Handle null `userPose` or `referencePose` safely.

Testing Requirements:
- Unit test the joint detail mapping helper with sample user/trainer poses (including a `0°` edge angle and varied confidences) and verify real `userAngle`, `trainerAngle`, `angleDifference`, and `confidence` values.

Acceptance Criteria:
`EnhancedOutputSystem` displays accurate real joint angles, angle differences, and real pose landmark confidences instead of `0°` placeholders and hardcoded `0.9`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-008: `ChartTooltipContent` Omits Legitimate `0` Values

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-008

Problem:
In `src/components/ui/chart.tsx` (L210), `ChartTooltipContent` uses `{item.value && (<span ...>{item.value.toLocaleString()}</span>)}`, causing legitimate numeric `0` values (such as zero-workout days in `Progress.tsx`) to fail the styled value check and render raw or omitted values instead of a formatted `'0'`.

Root Cause:
Using JavaScript truthiness (`item.value && ...`) on a numeric value where `0` is valid.

Affected Files:
- `src/components/ui/chart.tsx` (L210)

Affected Functions/Components:
- `ChartTooltipContent`

Expected Behavior:
Numeric `0` values render inside the styled `<span className="font-mono font-medium tabular-nums text-foreground">0</span>` element identically to non-zero values; only `undefined` or `null` values are omitted.

Required Changes:
1. Change line 210 in `src/components/ui/chart.tsx` from `{item.value && (` to `{item.value !== undefined && item.value !== null && (`.

Important Considerations:
- Preserve custom `formatter` branch (which already checks `item?.value !== undefined`).
- Do not introduce unrelated changes to other shadcn UI components.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.
- Optionally add a unit test rendering `ChartTooltipContent` with `value: 0` and asserting styled `'0'` output.

Acceptance Criteria:
Chart tooltips display `0` inside the formatted tabular numeric `<span>` consistently.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-009: Dead `LiveAccuracyMatcher` Code With Unsafe Property Dereferencing

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-009

Problem:
`src/utils/liveAccuracyMatcher.ts` (444 lines) is dead legacy code (`PoseMatch.tsx` only instantiates it and calls `.reset()`), and lines 146 and 264 dereference `trainerJoint.isValid` without verifying `trainerJoint` is defined (`trainerAngles[jointName]`).

Root Cause:
Replaced by `useConcurrentPoseProcessor` during earlier PoseMatch refactors without removing `liveAccuracyMatcher.ts`, plus missing null guards on `trainerAngles[jointName]` lookups.

Affected Files:
- `src/utils/liveAccuracyMatcher.ts` (L1-L444, L146, L264)
- `src/pages/PoseMatch.tsx` (L16, L46, L187)

Affected Functions/Components:
- `LiveAccuracyMatcher`, `calculateAngleBasedAccuracy`, `calculateJointDetails`

Expected Behavior:
Either remove the unused `LiveAccuracyMatcher` class cleanly (confirming zero active callers across `src/`), OR guard `if (!userJoint || !trainerJoint || !userJoint.isValid || !trainerJoint.isValid) continue` safely on L146 and L264.

Required Changes:
1. Grep the entire repository for `LiveAccuracyMatcher` and `liveAccuracyMatcher`.
2. Verify whether anything outside `PoseMatch.tsx`'s unused `.reset()` uses it; if nothing uses `calculateLiveAccuracy()`, delete `src/utils/liveAccuracyMatcher.ts` and remove the dead import/ref/reset call from `src/pages/PoseMatch.tsx` (also resolves BUG-091 and part of BUG-059). (If kept for library compatibility, guard `userJoint` and `trainerJoint` at L146 and L264 and normalize weights per BUG-091.)

Important Considerations:
- Preserve all active accuracy scoring in `src/pages/PoseMatch.tsx` (`useConcurrentPoseProcessor` + `computeAlignedPoseAccuracy`).
- Run full typecheck, lint, tests, and build after removal/cleanup.

Testing Requirements:
- Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` with zero errors.

Acceptance Criteria:
Zero dead `LiveAccuracyMatcher` references or unguarded `trainerJoint.isValid` dereferences remain in the repository.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-010: Missing Automated Test Coverage Across Core CV, Checkout, Maps & RLS Contracts

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-010

Problem:
Automated testing currently covers only 4 Vitest files (`poseAnalysis`, `cartStorage`, `useVoiceCoach`, `IdealPoseCanvas`). Core runtime modules — `usePoseDetection`, `useConcurrentPoseProcessor`, `poseAccuracy`, `poseUtils`, `Checkout`, `Progress`, `GymLocator`, `PlacesService`, `send-order-confirmation`, and Supabase RLS/RPC rules — have zero automated test coverage.

Root Cause:
Initial testing targeted core angle math, cart, voice, and ideal canvas without adding unit tests for pose hooks, distance/accuracy utilities, or UI/service integrations.

Affected Files:
- `src/utils/__tests__/` (new suites for `poseUtils.test.ts`, `poseAccuracy.test.ts`)
- `src/services/__tests__/PlacesService.test.ts` (new suite)
- `src/hooks/__tests__/usePoseDetection.test.ts` (new suite)
- `src/pages/__tests__/Progress.test.tsx` / `Checkout.test.tsx` (new suites)

Affected Functions/Components:
- `calculateJointAngles`, `mirrorPoseX`, `drawJudgedSkeleton`, `computeAlignedPoseAccuracy`, `PlacesService`, `usePoseDetection`, `Progress`, `Checkout`

Expected Behavior:
Core computer vision math, coordinate mirroring, Places error handling, local timezone date bucketing, and checkout RPC invocation/error handling have automated Vitest regression coverage running in CI.

Required Changes:
1. Add unit tests for `poseUtils.ts` (`calculateJointAngles` bilateral occlusion mirroring, `mirrorPoseX` in normalized and pixel modes) and `poseAccuracy.ts` (`computeAlignedPoseAccuracy` bounds and region symmetry).
2. Add mocked unit tests for `PlacesService.ts` validating `REQUEST_DENIED`/`OVER_QUERY_LIMIT` rejection vs `ZERO_RESULTS` empty-array handling and encoded review URLs.
3. Add Vitest component/hook tests for `Progress.tsx` (local timezone grouping and `'completed'` filtering) and `Checkout.tsx` (RPC failure keeps cart intact, success clears cart and calls Edge Function).

Important Considerations:
- Keep production source unmodified except where clean testability requires fixes in separate PRs.
- Mock `window.google`, `supabase`, and browser APIs cleanly without leaking globals across test files.
- Ensure every suite runs fast and reliably under `npm test` (`vitest run`).

Testing Requirements:
- Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` and verify 100% passing tests.

Acceptance Criteria:
Vitest suite covers core pose utils, accuracy calculation, PlacesService, Progress, and Checkout cleanly with 0 failures.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."


---

# PART 4: Migrations, API Layer & Backend Services

**Execution Order Rationale:** Now that critical RLS, RPC authorization, and CV blockers are resolved, Part 4 reconciles historical SQL trigger/constraint overlap (`BUG-065`–`BUG-070`), fixes `src/lib/api/index.ts` storage/data drift (`BUG-027`–`BUG-029`, `BUG-086`, `BUG-087`), removes client-side email fallback and noisy production logs (`BUG-032`–`BUG-034`), and isolates Maps/Places instances cleanly (`BUG-019`, `BUG-025`, `BUG-026`, `BUG-030`, `BUG-031`, `BUG-088`).

## BUG-065: `handle_updated_at()` Lacks `SET search_path = ''` & `profiles` Has Duplicate `UPDATE` Triggers

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-065

Problem:
`public.handle_updated_at()` created in `supabase/migrations/20251005161232_e7e77266-df06-4a4d-8f6f-00e89ac15074.sql` (L72-L84) lacks `SET search_path = ''`, and trigger `handle_profiles_updated_at` runs alongside `20251005174700`'s `update_profiles_updated_at` trigger on every `profiles` update.

Root Cause:
`20251005174700_triggers_and_functions.sql` added a second trigger/function name instead of dropping the legacy trigger/function from `161232`.

Affected Files:
- `supabase/migrations/20251005161232_e7e77266-df06-4a4d-8f6f-00e89ac15074.sql` (reference L72-L84)
- New forward SQL migration in `supabase/migrations/` (e.g., `20261209000000_fix_triggers_and_search_path.sql`)

Affected Functions/Components:
- `public.handle_updated_at()`, trigger `handle_profiles_updated_at`

Expected Behavior:
One canonical `updated_at` trigger executes on `public.profiles` updates, and `public.handle_updated_at()` has `SET search_path = ''` (or is dropped if unused).

Required Changes:
1. Inspect `supabase/migrations/20251005161232_e7e77266-df06-4a4d-8f6f-00e89ac15074.sql` and `20251005174700_triggers_and_functions.sql` to verify all triggers on `public.profiles`.
2. Add a forward migration that executes `DROP TRIGGER IF EXISTS handle_profiles_updated_at ON public.profiles;`.
3. Either alter/recreate `public.handle_updated_at()` with `SET search_path = ''` or `DROP FUNCTION IF EXISTS public.handle_updated_at();` if no other table uses it.

Important Considerations:
- Never edit already-applied historical migrations directly when a forward migration is safer; preserve `update_profiles_updated_at` on `public.profiles`.
- Keep changes minimal and strictly scoped.

Testing Requirements:
- Verify `pg_trigger` shows only one `updated_at` trigger on `public.profiles` and `pg_proc.proconfig` contains `search_path=` for all remaining trigger functions.

Acceptance Criteria:
No duplicate `updated_at` trigger exists on `public.profiles` and zero mutable-`search_path` warnings occur for `handle_updated_at`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-066: `20251005174600` Extension Privileges & Missing `UNIQUE` Constraint on Reconciled `profiles.email`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-066

Problem:
`supabase/migrations/20251005174600_complete_fitness_schema.sql` calls `CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";` (L7) unconditionally (which fails on non-superuser Postgres instances), and its upgrade branch `ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS email TEXT` (L60) lacks the `UNIQUE` index/constraint present in fresh `CREATE TABLE` installs (L16).

Root Cause:
Unprivileged extension requirement and omitted uniqueness enforcement in the `ALTER TABLE` schema reconciliation path.

Affected Files:
- `supabase/migrations/20251005174600_complete_fitness_schema.sql` (L7, L16, L60)
- Forward migration in `supabase/migrations/` for `profiles.email` uniqueness

Affected Functions/Components:
- `pg_stat_statements`, `public.profiles(email)`

Expected Behavior:
Extension creation degrades gracefully on restricted Postgres roles, and `public.profiles.email` maintains consistent uniqueness/indexing across both fresh and upgraded databases (while allowing `NULL` values).

Required Changes:
1. Wrap optional `pg_stat_statements` extension setup in a `DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS "pg_stat_statements"; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;` block if initializing restricted DBs.
2. In a forward migration, create a unique partial index `CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique ON public.profiles (email) WHERE email IS NOT NULL;` only after checking/handling any duplicate non-null emails cleanly.

Important Considerations:
- Multiple `NULL` `email` values must remain permitted (standard SQL `UNIQUE` semantics / partial index).
- Inspect existing data before adding uniqueness constraints so upgrades never fail unexpectedly.

Testing Requirements:
- Run `supabase db reset` (or apply migrations cleanly) and verify `profiles_email` uniqueness enforces duplicate rejection for non-null emails while allowing nulls.

Acceptance Criteria:
Fresh and upgraded schemas enforce identical `profiles.email` uniqueness without privilege errors on non-superuser environments.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-067: Duplicate Profile Trigger & Broken `'Exercise Explorer'` Achievement Counting (`exercise_performances`)

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-067

Problem:
In `supabase/migrations/20251005174700_triggers_and_functions.sql` (L259-L263), `check_user_achievements()` calculates `'total_exercises'` via `SELECT COUNT(*) FROM public.exercise_performances WHERE user_id = user_uuid` (counting repeated sets instead of distinct exercises), and `src/pages/Workout.tsx` inserts only into `workout_sessions` without recording `exercise_performances` rows, leaving `'Exercise Explorer'` achievements and PRs stuck at `0`.

Root Cause:
Using `COUNT(*)` instead of `COUNT(DISTINCT exercise_id)` in SQL plus missing integration between `Workout.tsx` completion and `exercise_performances`.

Affected Files:
- `supabase/migrations/20251005174700_triggers_and_functions.sql` (L259-L263)
- Forward migration in `supabase/migrations/` updating `check_user_achievements` / workout completion trigger
- `src/pages/Workout.tsx`

Affected Functions/Components:
- `check_user_achievements()`, `exercise_performances`, `Workout.tsx` `stopWorkout`

Expected Behavior:
`'total_exercises'` unlocks based on `COUNT(DISTINCT exercise_id)`, and completing a recognized exercise in `Workout.tsx` records/triggers exercise performance progression accurately.

Required Changes:
1. Add a forward migration updating `public.check_user_achievements(user_uuid UUID)` (keeping `SECURITY DEFINER SET search_path = ''`) so `'total_exercises'` uses `COUNT(DISTINCT exercise_id)`.
2. Record a matching `exercise_performances` row inside `handle_workout_completion` (by resolving `exercises.slug` or `exercise_id`) or from `Workout.tsx` when `exercise_id` is available, and check PR/achievement unlocks.

Important Considerations:
- Handle exercises not found in `public.exercises` gracefully without failing `workout_sessions` inserts.
- Preserve existing achievement unlock idempotency (`ON CONFLICT DO NOTHING`).

Testing Requirements:
- Simulate completing 5 sets of squats vs 5 distinct exercises and confirm `'Exercise Explorer'` unlocks only on 5 distinct exercises.

Acceptance Criteria:
`'total_exercises'` counts distinct exercises and `Workout.tsx` completions progress exercise achievements and personal records reliably.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-068: `20251005174900_seed_data.sql` Uses Rickroll YouTube ID & Broken `/api/placeholder/...` URLs

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-068

Problem:
`supabase/migrations/20251005174900_seed_data.sql` (L154-L173, L186-L199) populates `exercises` and `tutorials` rows with placeholder `youtube_video_id = 'dQw4w9WgXcQ'` (Rickroll) and broken `/api/placeholder/400/300` image URLs that 404 in Vite and GitHub Pages.

Root Cause:
Placeholder development seed literals were committed without updating to valid workout tutorials and existing local assets.

Affected Files:
- `supabase/migrations/20251005174900_seed_data.sql` (reference L154-L199)
- Forward SQL migration in `supabase/migrations/`

Affected Functions/Components:
- Seeded rows in `public.exercises` and `public.tutorials`

Expected Behavior:
Seeded tutorials and exercises reference legitimate fitness tutorial YouTube IDs and valid static thumbnail paths (or `NULL`/existing SVG placeholders).

Required Changes:
1. Create a forward SQL migration updating any `exercises` or `tutorials` rows where `youtube_video_id = 'dQw4w9WgXcQ'` or `thumbnail_url LIKE '/api/placeholder/%'`.
2. Replace `/api/placeholder/...` with valid existing static paths (or `NULL`) and replace `'dQw4w9WgXcQ'` with valid exercise instruction YouTube IDs (or `NULL` if unverified).

Important Considerations:
- Do not modify user-customized rows (`WHERE youtube_video_id = 'dQw4w9WgXcQ'`).
- Check `public/` assets before referencing any local image path.

Testing Requirements:
- Run migration against local/seeded DB and assert zero rows remain containing `dQw4w9WgXcQ` or `/api/placeholder/`.

Acceptance Criteria:
Zero `dQw4w9WgXcQ` Rickroll IDs or `/api/placeholder/` 404 paths remain in seeded `exercises` and `tutorials`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-069: Reconciled `workout_sessions`/`profiles` Columns Lack `CHECK` Constraints & `height` Overflow Protection

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-069

Problem:
In `supabase/migrations/20261206000000_reconcile_schema_and_harden_rls.sql` (L43, L51, L55, L74), `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` omits `CHECK` constraints (`status`, `session_type`, `perceived_difficulty`, `gender`, `fitness_level`, `profile_visibility`) on upgraded databases, and `handle_new_user()` casts `(NEW.raw_user_meta_data->>'height')::DECIMAL(5,2)`, which overflows on numeric strings `>= 1000`.

Root Cause:
`ALTER TABLE ADD COLUMN` skipped constraint clauses, and regex `'^\d+(\.\d+)?$'` checks syntax without enforcing `DECIMAL(5,2)` numeric bounds.

Affected Files:
- `supabase/migrations/20261206000000_reconcile_schema_and_harden_rls.sql` (reference L43-L74)
- New forward migration in `supabase/migrations/`

Affected Functions/Components:
- `public.handle_new_user()`, `public.profiles`, `public.workout_sessions`

Expected Behavior:
Upgraded databases enforce consistent domain `CHECK` constraints, and `handle_new_user()` gracefully turns out-of-range `height` (`< 50` or `> 300`) or `age` (`< 10` or `> 120`) metadata into `NULL` instead of throwing an auth signup SQL overflow error.

Required Changes:
1. Create a forward migration updating `public.handle_new_user()` (`SECURITY DEFINER SET search_path = ''`) to parse numeric strings safely (`::NUMERIC`) and only store `height` when between `50` and `300`, and `age` when between `10` and `120` (otherwise `NULL`).
2. Idempotently add missing `CHECK` constraints on `profiles` and `workout_sessions` via `DO $$ ... IF NOT EXISTS (SELECT 1 FROM pg_constraint ...) THEN ALTER TABLE ... END IF; END $$;`.

Important Considerations:
- Sanitize or inspect existing rows (`NOT VALID` or pre-cleanup if needed) so constraint creation never fails on existing data.

Testing Requirements:
- Test inserting/simulating `raw_user_meta_data` with `height: '12345'` and `'abc'` and confirm `handle_new_user()` succeeds with `height = NULL`.

Acceptance Criteria:
Out-of-range signup metadata never aborts account creation, and domain `CHECK` constraints match across fresh and upgraded schemas.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-070: `create_supplement_order` Hardcodes Product Catalog Prices Separately From Frontend

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-070

Problem:
`supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L615-L624) duplicates product IDs, names, and prices (`"1"`–`"6"`) inside a hardcoded SQL `CASE v_product_id` expression separately from `src/data/supplements.ts`, risking silent checkout price drift.

Root Cause:
Inline SQL `CASE` pricing table introduced instead of a shared database `supplements` catalog table (or automated parity test).

Affected Files:
- `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L615-L624)
- Forward migration in `supabase/migrations/`
- `src/data/supplements.ts` (for verification/sync)

Affected Functions/Components:
- `public.create_supplement_order`

Expected Behavior:
Server-side product pricing is backed by a single canonical `public.supplements` catalog table (read-only for clients, queried by `create_supplement_order`), and frontend tests verify price parity.

Required Changes:
1. Create `public.supplements` (`id TEXT PRIMARY KEY`, `name TEXT NOT NULL`, `price NUMERIC(10,2) NOT NULL`, `in_stock BOOLEAN NOT NULL DEFAULT true`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`) with RLS `SELECT USING (true)` and zero client write policies.
2. Seed `"1"` through `"6"` matching `src/data/supplements.ts` exactly (`49.99`, `29.99`, `39.99`, `34.99`, `24.99`, `27.99`).
3. Update `create_supplement_order` to look up `name` and `price` from `public.supplements` instead of hardcoded `CASE` literals.

Important Considerations:
- Keep `src/data/supplements.ts` synchronous as a fallback/offline catalog or validate parity in tests so SSR/Vite bundle still builds with zero loading delay.

Testing Requirements:
- Verify `create_supplement_order` rejects inactive/unknown product IDs and matches `src/data/supplements.ts` unit prices down to the cent.

Acceptance Criteria:
Product pricing has a database single source of truth queried by `create_supplement_order`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-027: `UserProfileAPI.uploadAvatar` Doubles `'avatars/avatars/...'` Storage Path

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-027

Problem:
In `src/lib/api/index.ts` (L82-L86), `UserProfileAPI.uploadAvatar` uploads to `supabase.storage.from('avatars').upload('avatars/${user.id}/${Date.now()}.${fileExt}', file)`, producing a doubled object path `avatars/avatars/<uid>/...` inside the `'avatars'` bucket.

Root Cause:
Bucket name `'avatars/'` was redundantly prepended to the object key path.

Affected Files:
- `src/lib/api/index.ts` (L82-L86)

Affected Functions/Components:
- `UserProfileAPI.uploadAvatar`

Expected Behavior:
Uploading to `supabase.storage.from('avatars')` writes to `${user.id}/${Date.now()}.${fileExt}` so standard Supabase Storage folder RLS (`(storage.foldername(name))[1] = auth.uid()::text`) succeeds cleanly.

Required Changes:
1. Inspect `UserProfileAPI.uploadAvatar` in `src/lib/api/index.ts` (L75-L105).
2. Remove the redundant `'avatars/'` prefix so `filePath` is `` `${user.id}/${Date.now()}.${fileExt}` ``.

Important Considerations:
- Verify `.getPublicUrl(filePath)` receives the same updated `filePath`.
- Sanitize `fileExt` to safe lowercase alphanumeric characters (`png`, `jpg`, `jpeg`, `webp`).

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm test`.

Acceptance Criteria:
`uploadAvatar` writes to `<user.id>/<timestamp>.<ext>` inside the `avatars` bucket without doubling the folder name.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-028: `WorkoutAPI.start` Spreads `...sessionData` After Default `exercise_name`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-028

Problem:
In `src/lib/api/index.ts` (L300-L306), `WorkoutAPI.start` places `...sessionData` after the computed fallback `exercise_name: sessionData.exercise_name ?? sessionData.title ?? 'Workout'`, `started_at`, and `status: 'in_progress'`, allowing `{ exercise_name: undefined }` to overwrite the fallback back to `undefined`.

Root Cause:
Object spread order puts caller overrides after required default fields.

Affected Files:
- `src/lib/api/index.ts` (L300-L306)

Affected Functions/Components:
- `WorkoutAPI.start`

Expected Behavior:
Computed defaults (`user_id`, `exercise_name`, `started_at`, `status`) cannot be wiped out by `undefined` keys passed in `sessionData`.

Required Changes:
1. Inspect `WorkoutAPI.start` in `src/lib/api/index.ts` (L292-L315).
2. Move `...sessionData` before `user_id`, `exercise_name`, `started_at`, and `status`, or strip `undefined` properties before spreading.

Important Considerations:
- Preserve intentional overrides when a caller supplies a valid non-empty `started_at` or `exercise_name`.

Testing Requirements:
- Add a unit test verifying `WorkoutAPI.start({ exercise_name: undefined })` emits `exercise_name: 'Workout'`.
- Run `npm run typecheck` and `npm test`.

Acceptance Criteria:
`WorkoutAPI.start` guarantees a defined non-empty `exercise_name` even if `sessionData.exercise_name` is `undefined`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-029: Centralized `src/lib/api/index.ts` Wrapper Largely Bypassed by Pages

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-029

Problem:
`Workout.tsx`, `Progress.tsx`, and `Dashboard.tsx` call `supabase` directly with inconsistent column expectations instead of using `src/lib/api/index.ts`, leaving two divergent data-access layers across 1,064 lines of API wrappers.

Root Cause:
Pages were written directly against `supabase` while `src/lib/api/index.ts` was scaffolded separately and partially diverged in field semantics.

Affected Files:
- `src/lib/api/index.ts` (L1-L1064)
- `src/pages/Workout.tsx`, `src/pages/Progress.tsx`, `src/pages/Dashboard.tsx`, `src/pages/Achievements.tsx`

Affected Functions/Components:
- `WorkoutAPI`, `UserProfileAPI`, `AnalyticsAPI`, `SocialAPI`

Expected Behavior:
Active pages and `src/lib/api/index.ts` share a single consistent Supabase query/mutation contract (with unused legacy API methods either adopted cleanly or clearly pruned).

Required Changes:
1. Audit every exported namespace in `src/lib/api/index.ts` (`grep` callers across `src/`).
2. Align `Workout.tsx`, `Progress.tsx`, and `Dashboard.tsx` to use canonical shared helpers (especially for `workout_sessions` queries with `status === 'completed'` and profile fetching), or remove unused/dead API namespaces to prevent future schema drift.

Important Considerations:
- Do not change UI behavior or break existing workout saving, dashboard stats, or achievements unlocking.
- Coordinate with `BUG-060`, `BUG-062`, and `BUG-086`.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

Acceptance Criteria:
One consistent data access pattern governs `workout_sessions` and `profiles` reads/writes across pages and API helpers.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-086: `src/integrations/supabase/types.ts` Leaves `workout_sessions.Insert.completed_at` Optional

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-086

Problem:
`workout_sessions.Insert.completed_at?: string` in `src/integrations/supabase/types.ts` mirrors Postgres `DEFAULT NOW()`, meaning `WorkoutAPI.start` (`status: 'in_progress'`) creates rows whose `completed_at` gets auto-populated at *start* time unless explicitly set to `null`.

Root Cause:
Database `DEFAULT NOW()` on `completed_at` combined with omitting `completed_at` in `WorkoutAPI.start`.

Affected Files:
- `src/integrations/supabase/types.ts` (`workout_sessions`)
- `src/lib/api/index.ts` (`WorkoutAPI.start`)

Affected Functions/Components:
- `WorkoutAPI.start`, `workout_sessions.Insert`

Expected Behavior:
Started `'in_progress'` sessions do not get a misleading `completed_at` timestamp until `WorkoutAPI.complete()` finishes them, and `Insert` typing accurately permits `completed_at?: string | null`.

Required Changes:
1. Inspect `workout_sessions` definition in `src/integrations/supabase/types.ts` and `WorkoutAPI.start` in `src/lib/api/index.ts`.
2. Ensure `WorkoutAPI.start` explicitly passes `completed_at: null` (if column is nullable in DB) and document timestamp semantics clearly.
3. Update `workout_sessions.Row` / `Insert` / `Update` nullability if needed to match actual SQL constraints.

Important Considerations:
- Verify `20251005161232` vs `20251005174600` column nullability (`completed_at` in `161232` is `timestamptz NOT NULL DEFAULT now()` — if `NOT NULL`, filter history by `status = 'completed'` or drop `NOT NULL` + `DEFAULT now()` in a migration first!).

Testing Requirements:
- Run `npm run typecheck` and `npm test`.

Acceptance Criteria:
`completed_at` semantics for `'in_progress'` vs `'completed'` sessions are unambiguous in both SQL and TypeScript.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-087: Redundant `as unknown as SupabaseClient<Database>` Cast in `src/lib/api/index.ts`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-087

Problem:
`src/lib/api/index.ts` (L9) re-casts the already-typed `supabase` client via `as unknown as SupabaseClient<Database>`.

Root Cause:
Legacy type assertion retained after consolidating `Database` types onto `@/integrations/supabase/types`.

Affected Files:
- `src/lib/api/index.ts` (L1-L15)

Affected Functions/Components:
- `supabase` client import/alias

Expected Behavior:
Import and use `supabase` directly from `@/integrations/supabase/client` with zero `as unknown as` bypass casts.

Required Changes:
1. Inspect lines 1–15 of `src/lib/api/index.ts` and `src/integrations/supabase/client.ts`.
2. Remove the `typedSupabase` / `as unknown as SupabaseClient<Database>` assertion and unused `SupabaseClient` type import if no longer needed.
3. Fix any surfaced type mismatch properly instead of masking it with a cast.

Important Considerations:
- Keep runtime behavior completely identical.

Testing Requirements:
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
Zero `as unknown as SupabaseClient` casts remain in `src/lib/api/index.ts` and `npm run typecheck` passes with 0 errors.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-033: `sendDelayedWelcomeEmail` Lacks Email Format Check & Logs in Production

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-033

Problem:
In `src/utils/emailService.ts` (L48-L77, L69), `sendDelayedWelcomeEmail` does not validate `params.to_email` syntax before scheduling `emailjs.send`, and logs `'Welcome email sent successfully!'` unconditionally in production builds (L69).

Root Cause:
Missing email syntax validation guard and unguarded `console.log`.

Affected Files:
- `src/utils/emailService.ts` (L48-L77)

Affected Functions/Components:
- `sendDelayedWelcomeEmail`

Expected Behavior:
Invalid or empty recipient addresses exit early before scheduling EmailJS dispatches, and debug logs appear only when `import.meta.env.DEV` is true.

Required Changes:
1. Inspect `src/utils/emailService.ts` (L1-L82).
2. Add a lightweight email validation check (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.to_email.trim())`) before scheduling the `setTimeout`.
3. Guard `console.log` at L69 (and any debug success logs) behind `if (import.meta.env.DEV)`.

Important Considerations:
- Also preserve the `setTimeout` return/cancellation handle if already present or keep signature backwards-compatible.

Testing Requirements:
- Add a unit test passing `'invalid-email'` to `sendDelayedWelcomeEmail` and asserting `emailjs.send` is not called.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Malformed email strings never trigger EmailJS requests and no success logs emit in production.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-034: `Checkout.tsx` Falls Back to Client-Side EmailJS If Server Order Email Fails

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-034

Problem:
In `src/pages/Checkout.tsx` (L159-L181) and `src/utils/emailService.ts` (L83-L118), when the verified Supabase Edge Function `send-order-confirmation` fails, `Checkout.tsx` falls back to sending order confirmation emails from the browser via EmailJS.

Root Cause:
Legacy client-side EmailJS fallback was kept alongside the server-side Resend Edge Function.

Affected Files:
- `src/utils/emailService.ts` (L83-L118)
- `src/pages/Checkout.tsx` (L159-L181)

Affected Functions/Components:
- `sendOrderConfirmationEmail`, `Checkout.tsx` `handleSubmit`

Expected Behavior:
Transactional order confirmations are dispatched exclusively server-side from verified DB orders; if server email dispatch fails, Checkout surfaces `emailWarning: true` cleanly on the receipt screen without client-side EmailJS fallback.

Required Changes:
1. Inspect `Checkout.tsx` (L145-L195) and `emailService.ts` (L80-L120).
2. Remove the client-side `sendOrderConfirmationEmail` fallback from `Checkout.tsx` (setting `emailWarning = true` whenever the Edge Function fails or returns non-2xx) and remove unused `sendOrderConfirmationEmail` / `VITE_EMAILJS_ORDER_TEMPLATE_ID` handling if no longer needed (ensure `.env.example` stays aligned).

Important Considerations:
- Verify Resend Edge Function secrets are documented clearly so deployment guides stay accurate.
- Keep `sendDelayedWelcomeEmail` working for signup flows if still desired.

Testing Requirements:
- Mock Edge Function failure in a Checkout test and verify `emailWarning` renders on the confirmation screen without invoking client-side EmailJS.
- Run `npm run typecheck`, `npm test`, and `npm run build`.

Acceptance Criteria:
Order confirmation emails originate strictly from the authenticated/verified server Edge Function.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-025: `mapConfig.ts` Reads `google.maps.MapTypeId.ROADMAP` Synchronously

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-025

Problem:
In `src/config/mapConfig.ts` (L209), `DEFAULT_MAP_OPTIONS` / `getMapOptions` evaluates `google.maps.MapTypeId.ROADMAP` synchronously, throwing `ReferenceError: google is not defined` if called before the Google Maps JavaScript SDK finishes loading.

Root Cause:
Unconditional global `google.maps` namespace access without an existence guard or string literal `'roadmap'`.

Affected Files:
- `src/config/mapConfig.ts` (L200-L220)

Affected Functions/Components:
- `getMapOptions` / `DEFAULT_MAP_OPTIONS`

Expected Behavior:
Calling map config helpers before `window.google` loads never throws `ReferenceError`.

Required Changes:
1. Inspect `src/config/mapConfig.ts` around line 209.
2. Replace `google.maps.MapTypeId.ROADMAP` with `typeof google !== 'undefined' ? google.maps?.MapTypeId?.ROADMAP ?? 'roadmap' : 'roadmap'` (or `'roadmap' as google.maps.MapTypeId`).

Important Considerations:
- Ensure compatibility with `@types/google.maps` strict typing (`tsc -b --noEmit`).

Testing Requirements:
- Import and call the map options helper in a Vitest Node environment where `google` is undefined and assert zero exceptions.
- Run `npm run typecheck` and `npm test`.

Acceptance Criteria:
`src/config/mapConfig.ts` imports and executes safely regardless of whether the Google Maps script has loaded.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-026: Dead `GYM_SEARCH_CONFIG.fields` Configuration in `mapConfig.ts`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-026

Problem:
`GYM_SEARCH_CONFIG.fields` in `src/config/mapConfig.ts` (L159-L171) defines Place Details API fields, yet `PlacesService.getGymDetails` uses its own hardcoded array instead, making `GYM_SEARCH_CONFIG.fields` dead configuration.

Root Cause:
Config constant defined in `mapConfig.ts` was never wired into `PlacesService.ts`.

Affected Files:
- `src/config/mapConfig.ts` (L159-L171)
- `src/services/PlacesService.ts` (`getGymDetails`)

Affected Functions/Components:
- `GYM_SEARCH_CONFIG.fields`, `PlacesService.getGymDetails`

Expected Behavior:
Either `PlacesService.getGymDetails` reads `GYM_SEARCH_CONFIG.fields` as the single source of truth, or the unused property is removed cleanly from `mapConfig.ts`.

Required Changes:
1. Inspect `src/config/mapConfig.ts` (L150-L180) and `PlacesService.getGymDetails` in `src/services/PlacesService.ts`.
2. Pass `GYM_SEARCH_CONFIG.fields` into `PlacesService.getGymDetails` (adding any missing required fields cleanly) so config controls Place Details billing fields directly.

Important Considerations:
- Preserve exact required fields used by `GymCard` and `GymLocator` review modal (`name`, `rating`, `reviews`, `formatted_phone_number`, `website`, `opening_hours`, `formatted_address`, `geometry`).

Testing Requirements:
- Grep for `GYM_SEARCH_CONFIG.fields` and confirm single source of truth.
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
No orphaned `GYM_SEARCH_CONFIG.fields` config exists; Place Details requests use one canonical field list.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-019: `usePlaces.ts` Mutates Shared `PlacesService` Singleton Across Maps

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-019

Problem:
In `src/hooks/usePlaces.ts` (L35-L43), `usePlaces` calls `PlacesService.getInstance().initialize(map)` whenever `map` mounts or changes, overwriting the global singleton's internal `google.maps.places.PlacesService` reference if multiple map instances mount simultaneously.

Root Cause:
Hook delegates to a single global mutable singleton rather than a per-hook `PlacesService` instance.

Affected Files:
- `src/hooks/usePlaces.ts` (L30-L50)
- `src/services/PlacesService.ts` (coordinated with `BUG-088`)

Affected Functions/Components:
- `usePlaces`

Expected Behavior:
Each `usePlaces` hook instance owns an isolated `PlacesService` instance bound to its own `map` reference.

Required Changes:
1. Once `PlacesService` constructor allows per-instance creation (`BUG-088`), instantiate `const placesServiceRef = useRef<PlacesService | null>(null)` inside `usePlaces` (`if (!placesServiceRef.current) placesServiceRef.current = new PlacesService()`).
2. Call `placesServiceRef.current.initialize(map)` inside the `useEffect` whenever `map` changes, and use `placesServiceRef.current` across `searchNearbyGyms`, `searchGymsByText`, and `searchInBounds`.

Important Considerations:
- Preserve `PlacesService.getInstance()` for backwards compatibility if any non-hook consumer uses it.

Testing Requirements:
- Add a Vitest test mounting two `usePlaces` hooks with different mock `map` objects and verifying searches on the first do not target the second map.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Concurrent map components never overwrite each other's `PlacesService` target.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-088: `PlacesService.ts` Singleton Pattern Constrains Concurrent Maps

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-088

Problem:
`src/services/PlacesService.ts` (L11) enforces a private constructor singleton pattern (`PlacesService.getInstance()`), preventing concurrent `GoogleMap` instances from maintaining separate `google.maps.places.PlacesService` bindings.

Root Cause:
Singleton design assumption in `PlacesService`.

Affected Files:
- `src/services/PlacesService.ts` (L1-L30)

Affected Functions/Components:
- `PlacesService` constructor and `getInstance`

Expected Behavior:
`PlacesService` supports instantiating independent instances via `new PlacesService()` while retaining `PlacesService.getInstance()` for existing static callers.

Required Changes:
1. Inspect lines 1–45 of `src/services/PlacesService.ts`.
2. Change `private constructor()` to `public constructor()` (keep `public static getInstance()` returning the shared fallback instance).

Important Considerations:
- Coordinate with `BUG-019` (`usePlaces.ts`) so hook consumers instantiate `new PlacesService()`.

Testing Requirements:
- Verify two `new PlacesService()` instances store independent `placesService` references.
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
`new PlacesService()` can be instantiated cleanly per map instance without breaking `getInstance()`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-030: `LocationService.watchPosition` Swallows Geolocation Errors Silently

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-030

Problem:
In `src/services/LocationService.ts` (L112-L115), `watchPosition` logs geolocation errors via `console.error(...)` without forwarding errors to `useGeolocation` or callers.

Root Cause:
`watchPosition` accepts only a success callback and omits an `onError` callback parameter.

Affected Files:
- `src/services/LocationService.ts` (L100-L126)
- `src/hooks/useGeolocation.ts` (consumer)

Affected Functions/Components:
- `LocationService.watchPosition`

Expected Behavior:
Permission revocation or GPS timeout errors during active watching are surfaced cleanly to callers via `onError`.

Required Changes:
1. Inspect `LocationService.watchPosition` in `src/services/LocationService.ts` (L95-L135).
2. Add optional `onError?: (error: Error) => void` and `options?: PositionOptions` parameters to `watchPosition`.
3. Map the `GeolocationPositionError` into a human-friendly `Error` (matching `getCurrentLocation` error formatting) and invoke `onError?.(mappedError)`.

Important Considerations:
- Keep existing two-argument callers compatible (`options` / `onError` optional).
- Gate `console.error` cleanly or avoid duplicate spam when `onError` is supplied.

Testing Requirements:
- Unit test `LocationService.watchPosition` triggering the mocked browser error callback and assert `onError` receives the formatted error.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Geolocation watch failures propagate to subscribers instead of failing silently.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-031: `PlacesService.getReviewsUrl` Lacks `encodeURIComponent`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-031

Problem:
In `src/services/PlacesService.ts` (L260-L262), `getReviewsUrl(placeId)` interpolates `placeId` directly into `https://www.google.com/maps/place/?q=place_id:${placeId}` without calling `encodeURIComponent(placeId)`.

Root Cause:
Missing URI component encoding on query parameter value.

Affected Files:
- `src/services/PlacesService.ts` (L260-L262)

Affected Functions/Components:
- `PlacesService.getReviewsUrl`

Expected Behavior:
All query parameter inputs (`placeId`) are encoded with `encodeURIComponent(placeId)` consistently with `GymLocator.tsx` and `MembershipDetails.tsx`.

Required Changes:
1. Inspect lines 255–268 of `src/services/PlacesService.ts`.
2. Return `` `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}` ``.

Important Considerations:
- Trim or validate non-empty `placeId` cleanly if appropriate.

Testing Requirements:
- Unit test `getReviewsUrl('abc&foo=bar')` and verify output contains `place_id:abc%26foo%3Dbar`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`PlacesService.getReviewsUrl` properly URL-encodes `placeId`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-032: `PlacesService.ts` Emits Unconditional Production `console.log` Calls

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-032

Problem:
`src/services/PlacesService.ts` (L36, L47, L51, L88, L251) contains five unconditional `console.log` statements that execute in production browser sessions on every map search.

Root Cause:
Development debug logs left without an `import.meta.env.DEV` guard.

Affected Files:
- `src/services/PlacesService.ts` (L36, L47, L51, L88, L251)

Affected Functions/Components:
- `PlacesService` (`nearbySearch`, `searchFitnessKeywords`, `getGymDetails`)

Expected Behavior:
Zero debug `console.log` chatter emits in production builds; diagnostics only appear in `import.meta.env.DEV` (or are removed).

Required Changes:
1. Inspect lines 30–95 and 245–260 of `src/services/PlacesService.ts`.
2. Remove noisy `console.log` calls or wrap them with `if (import.meta.env.DEV)`.

Important Considerations:
- Preserve actionable error propagation (`reject` / `throw`) while stripping console noise.

Testing Requirements:
- Search `PlacesService.ts` for unguarded `console.log` calls.
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
No unguarded `console.log` statements remain in `src/services/PlacesService.ts`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."


---

# PART 5: CV Hooks, Biomechanics & Canvas Polish

**Execution Order Rationale:** Part 5 standardizes normalized `[0,1]` landmark coordinates across MoveNet, MediaPipe, `Workout.tsx`, `ExerciseFormAccuracy.tsx`, and `poseUtils.ts` (`BUG-020`, `BUG-036`, `BUG-037`, `BUG-055`, `BUG-062`), hardens angle/engine edge cases (`BUG-014`, `BUG-015`, `BUG-022`, `BUG-035`, `BUG-079`, `BUG-080`, `BUG-091`), fixes CV hook lifecycle/cleanup issues (`BUG-021`, `BUG-023`, `BUG-024`, `BUG-083`–`BUG-085`), and cleans up canvas/overlay rendering (`BUG-046`–`BUG-048`, `BUG-059`, `BUG-106`).

## BUG-014: Dead `prev === undefined` Check in `poseEngine.ts` `ema()`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-014

Problem:
In `src/analysis/poseEngine.ts` (L37-L39), `ema(prev: number, next: number, alpha: number)` checks `prev === undefined`, which is unreachable because `prev` is typed as non-nullable `number`.

Root Cause:
Legacy undefined fallback left behind after typing `prev` strictly as `number`.

Affected Files:
- `src/analysis/poseEngine.ts` (L35-L42)

Affected Functions/Components:
- `ema`

Expected Behavior:
`ema` signature and implementation match: either type `prev: number | undefined` cleanly or remove the unreachable ternary if `prev` is always `number`.

Required Changes:
1. Inspect `ema` and all call sites in `src/analysis/poseEngine.ts`.
2. Update `prev` to `number | undefined` with `!Number.isFinite(prev)` fallback, or simplify to `return prev + alpha * (next - prev)` if guaranteed finite numbers at every call site.

Important Considerations:
- Preserve exact floating-point EMA behavior across `poseAnalysis.test.ts`.

Testing Requirements:
- Run `npm test` (`src/analysis/__tests__/poseAnalysis.test.ts`) and `npm run typecheck`.

Acceptance Criteria:
No dead `prev === undefined` check on a non-nullable parameter remains in `poseEngine.ts`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-015: `poseEngine.ts` Plank & Jumping-Jack Timestamp Checks Skip `0` and Omit Negative-Delta Clamp

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-015

Problem:
In `src/analysis/poseEngine.ts` (L230-L231, L240), the plank and jumping-jack branches check `if (st.lastTimestamp)` (skipping `nowMs === 0`) and subtract `now - st.lastTimestamp` without `Math.max(0, ...)` (unlike L265).

Root Cause:
Truthy check on `st.lastTimestamp` and inconsistent negative-delta clamping across exercise branches.

Affected Files:
- `src/analysis/poseEngine.ts` (L225-L275)

Affected Functions/Components:
- `createPoseEngine` (`update`)

Expected Behavior:
All exercises compute elapsed frame delta uniformly using `st.lastTimestamp !== undefined ? Math.max(0, now - st.lastTimestamp) : 0`.

Required Changes:
1. Inspect lines 220–275 of `src/analysis/poseEngine.ts`.
2. Compute `const dt = st.lastTimestamp !== undefined && st.lastTimestamp !== null ? Math.max(0, now - st.lastTimestamp) : 0;` once before the exercise branches and reuse `dt` in plank, jumping-jack, and dynamic flexion tracking.

Important Considerations:
- Preserve rep completion and hold-time behavior when `lastTimestamp` starts at `undefined`.

Testing Requirements:
- Add unit tests in `src/analysis/__tests__/poseAnalysis.test.ts` starting a plank simulation at `nowMs = 0` -> `nowMs = 500` and testing backwards `nowMs` clock jitter.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`nowMs = 0` and backwards timestamp deltas work identically across all 5 exercises.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-020: `usePoseDetection.ts` `normalizeMoveNetPose` Uses `kp.x > 1` Scale Heuristic

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-020

Problem:
In `src/hooks/usePoseDetection.ts` (L141-L155), `normalizeMoveNetPose` uses `kp.x > 1 ? kp.x / safeW : kp.x`, causing legitimate MoveNet pixel coordinates `<= 1.0` (e.g. `0.8px` near top-left) to skip division by `safeW`/`safeH`.

Root Cause:
Ambiguous `> 1` threshold trying to distinguish pixels from normalized coordinates instead of normalizing MoveNet pixel coordinates unconditionally.

Affected Files:
- `src/hooks/usePoseDetection.ts` (L140-L165)

Affected Functions/Components:
- `normalizeMoveNetPose`

Expected Behavior:
MoveNet pixel outputs are unconditionally divided by `safeW` and `safeH` (`kp.x / safeW`, `kp.y / safeH`).

Required Changes:
1. Inspect `normalizeMoveNetPose` and MoveNet call sites in `src/hooks/usePoseDetection.ts`.
2. Verify MoveNet (`@tensorflow-models/pose-detection`) returns pixel coordinates relative to `videoWidth`/`videoHeight` (or image width/height) and divide `kp.x / safeW`, `kp.y / safeH` unconditionally (guarding `safeW > 0` and `safeH > 0`).

Important Considerations:
- Coordinate with `BUG-037`, `BUG-055`, and `BUG-062` so the entire pipeline uses strictly normalized `[0..1]` landmarks.

Testing Requirements:
- Add a unit test passing MoveNet keypoint `{ x: 0.5, y: 0.5 }` on `640x480` dimensions and verifying `(0.5 / 640, 0.5 / 480)`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
MoveNet fallback keypoints near `(0..1px)` never jump/teleport across the normalized canvas.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-021: `useYouTubePoseTracking.ts` `captureTrainerPose` Hangs Forever If Capture Stalls or Aborts

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-021

Problem:
In `src/hooks/useYouTubePoseTracking.ts` (L30-L37), `captureTrainerPose` awaits `video.onloadedmetadata` and `video.onplaying` via raw `new Promise((resolve) => ...)` without `onerror`, `track.onended`, or timeout rejection, hanging `isCapturing === true` indefinitely if capture aborts or stalls.

Root Cause:
Promises only handle happy-path media events with no error, ended, or timeout handlers.

Affected Files:
- `src/hooks/useYouTubePoseTracking.ts` (L15-L60)

Affected Functions/Components:
- `captureTrainerPose`

Expected Behavior:
If `video` errors, a `MediaStreamTrack` ends early, or readiness exceeds ~5 seconds, Promises reject cleanly, `finally` stops all stream tracks, and `isCapturing` resets to `false`.

Required Changes:
1. Inspect lines 15–65 of `src/hooks/useYouTubePoseTracking.ts`.
2. Extract a small helper `waitForVideoEvent(video, stream, eventName, timeoutMs)` that listens for `eventName`, `error`, track `ended`, and a `setTimeout` rejection, cleaning up listeners and timers in `finally`.

Important Considerations:
- Ensure `stream.getTracks().forEach((t) => t.stop())` executes in every code path (including early reject/abort).

Testing Requirements:
- Mock `getDisplayMedia` triggering `ended` before `playing` and verify `captureTrainerPose` resolves `null`, stops tracks, and resets `isCapturing` to `false`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Aborted or stalled screen-capture sessions never leave `isCapturing` stuck `true` or leak tracks.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-022: `useConcurrentPoseProcessor.ts` Compares Synthetic Cross-Ankle Geometry as Bilateral Ankle Flexion

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-022

Problem:
`src/hooks/useConcurrentPoseProcessor.ts` (L310) compares `uAngles.leftAnkle` and `tAngles.leftAnkle` under an `"ankles"` feedback region, while `src/utils/poseUtils.ts` (L130-L131) computes `leftAnkle` from `[knee, leftAnkle, rightAnkle]` (cross-body ankle separation rather than true ankle dorsiflexion).

Root Cause:
The 17-keypoint MoveNet/COCO schema lacks heel/toe keypoints, so `poseUtils.ts` substituted opposite-ankle geometry, conflating stance width/camera yaw with bilateral ankle flexion.

Affected Files:
- `src/hooks/useConcurrentPoseProcessor.ts` (L300-L335)
- `src/utils/poseUtils.ts` (L128-L135)

Affected Functions/Components:
- `generateRealTimeFeedback`, `calculateJointAngles`

Expected Behavior:
`useConcurrentPoseProcessor.ts` scores true bilateral joints (`shoulders`, `elbows`, `hips`, `knees`, plus positional ankle alignment via normalized landmark distance) without presenting cross-ankle yaw geometry as ankle flexion.

Required Changes:
1. Inspect `poseUtils.ts` (L125-L140) and `useConcurrentPoseProcessor.ts` (L300-L335).
2. Remove the misleading `leftAnkle`/`rightAnkle` angle comparison from `generateRealTimeFeedback` (or replace it with normalized ankle keypoint alignment comparison) while preserving existing callers of `calculateJointAngles` unless safe to document/deprecate.

Important Considerations:
- Do not break `poseAnalysis.test.ts` or any consumer relying on `JointAngles` keys unless updated consistently.

Testing Requirements:
- Compare poses with changing camera yaw in unit tests and confirm `ankles` coaching doesn't generate false angle errors.
- Run `npm test`, `npm run typecheck`, and `npm run lint`.

Acceptance Criteria:
Ankle comparison no longer fluctuates erratically due to cross-ankle yaw geometry.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-023: `useConcurrentPoseProcessor.ts` `smoothPose` Truthiness Check Skips Confidence `0`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-023

Problem:
In `src/hooks/useConcurrentPoseProcessor.ts` (L377), `smoothPose` evaluates `prevKp.score && kp.score ? ... : kp.score`, skipping EMA score smoothing whenever `kp.score === 0` or `prevKp.score === 0`.

Root Cause:
Truthy check on `score` instead of explicit numeric/undefined check.

Affected Files:
- `src/hooks/useConcurrentPoseProcessor.ts` (L365-L390)

Affected Functions/Components:
- `smoothPose`

Expected Behavior:
EMA smoothing runs symmetrically whenever both `prevKp.score` and `kp.score` are numbers (`>= 0`).

Required Changes:
1. Inspect `smoothPose` in `src/hooks/useConcurrentPoseProcessor.ts` (L360-L395).
2. Replace `prevKp.score && kp.score` with `typeof prevKp.score === 'number' && typeof kp.score === 'number'`.

Important Considerations:
- Keep fallback to `kp.score` when either score is `undefined`.

Testing Requirements:
- Unit test `smoothPose` where `prevKp.score = 1` and `kp.score = 0` and verify EMA smoothing produces `1 * (1 - alpha)`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Confidence `0` is EMA-smoothed consistently with non-zero confidence scores.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-024: `useConcurrentPoseProcessor.ts` `reset()` Fails to Reset Tick/Warmup/Timestamp Refs

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-024

Problem:
In `src/hooks/useConcurrentPoseProcessor.ts` (L148-L157, L604-L631), `reset()` resets pose histories and UI state but leaves `lastTrainerTick`, `lastUserTick`, `lastCompareTick`, `trainerWarmFrames`, `userWarmFrames`, `lastTrainerDetectTs`, and `lastUserDetectTs` stale.

Root Cause:
Incomplete ref reset logic inside `reset()`.

Affected Files:
- `src/hooks/useConcurrentPoseProcessor.ts` (L140-L165, L600-L635)

Affected Functions/Components:
- `reset`

Expected Behavior:
Calling `reset()` restores all frame-rate throttling ticks, warmup frame counters, and monotonic timestamps to `0` so restarted sessions begin cleanly.

Required Changes:
1. Inspect lines 140–165 and 600–635 of `src/hooks/useConcurrentPoseProcessor.ts`.
2. In `reset()`, reset `lastTrainerTick.current = 0`, `lastUserTick.current = 0`, `lastCompareTick.current = 0`, `trainerWarmFrames.current = 0`, `userWarmFrames.current = 0`, `lastTrainerDetectTs.current = 0`, and `lastUserDetectTs.current = 0`.

Important Considerations:
- Verify no other internal timing refs exist in `useConcurrentPoseProcessor.ts` that would remain stale across sessions.

Testing Requirements:
- Unit test calling `reset()` after simulated frames and assert all timing/warmup refs reset cleanly.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Restarting a PoseMatch comparison via `reset()` triggers full warmup detection immediately without stale timestamps.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-035: `poseUtils.ts` `torsoLean` Always Uses Left Hip When Both Hips Are Visible

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-035

Problem:
In `src/utils/poseUtils.ts` (L134), `calculateJointAngles` assigns `torsoLean: hip.left`, completely ignoring `hip.right` even when the user's right side faces the camera with higher confidence (`0.98` vs left `0.46`).

Root Cause:
Hardcoded `.left` selection after computing bilateral hip angles (`resolveBilateralAngles`).

Affected Files:
- `src/utils/poseUtils.ts` (L125-L145)

Affected Functions/Components:
- `calculateJointAngles`

Expected Behavior:
`torsoLean` uses the higher-confidence visible hip (or confidence-weighted average when both sides are cleanly visible) rather than always preferring left.

Required Changes:
1. Inspect `calculateJointAngles` in `src/utils/poseUtils.ts` (L70-L145).
2. Compare left and right hip triplet confidences (or blend via valid bilateral confidences) so `torsoLean` uses the cleaner/higher-confidence side on side-profile views and balanced average in front views.

Important Considerations:
- Preserve existing synthetic `poseAnalysis.test.ts` expectations cleanly.

Testing Requirements:
- Add a unit test in `src/utils/__tests__/poseUtils.test.ts` (or `poseAnalysis.test.ts`) with noisy left hip (`score: 0.46`) and clean right hip (`score: 0.99`) and verify `torsoLean` uses the accurate right-side geometry.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Right-side profile camera setups no longer produce noisy `torsoLean` readings from occluded left-hip landmarks.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-036: Inconsistent Missing-Score Defaults Across `poseUtils.ts` Angle Helpers

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-036

Problem:
In `src/utils/poseUtils.ts`, `tripletConfidence` (L77) defaults undefined `kp.score` to `1` (`?? 1`), while `calculateKeyExerciseAngles` (L162) defaults undefined `kp.score` to `0` (`|| 0`).

Root Cause:
Inconsistent nullish fallback values between two keypoint confidence helpers in the same module.

Affected Files:
- `src/utils/poseUtils.ts` (L74-L82, L158-L170)

Affected Functions/Components:
- `tripletConfidence`, `calculateKeyExerciseAngles`

Expected Behavior:
Both angle helpers apply one shared `getKeypointConfidence(kp)` policy consistently (treating undefined confidence cleanly without treating missing scores as 100% confident in one helper and 0% in the other).

Required Changes:
1. Inspect all confidence checks across `src/utils/poseUtils.ts`, `src/analysis/__tests__/poseAnalysis.test.ts`, and `IdealPoseCanvas.tsx`.
2. Extract a shared `keypointConfidence(kp?: Keypoint): number` helper (`kp?.score ?? 0`), check that synthetic test fixtures and `IdealPoseCanvas` keypoints specify `score: 1` where expected, and use the single helper across both `tripletConfidence` and `calculateKeyExerciseAngles`.

Important Considerations:
- Check whether any caller intentionally passes keypoints without `.score` expecting evaluation (update synthetic fixtures if needed).

Testing Requirements:
- Run `npm test`, `npm run typecheck`, and add a unit test verifying consistent missing-score handling across both helpers.

Acceptance Criteria:
`tripletConfidence` and `calculateKeyExerciseAngles` share one uniform keypoint confidence default.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-037: `mirrorPoseX` Produces Negative Coordinates When `normalized = false` Without `width`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-037

Problem:
In `src/utils/poseUtils.ts` (L477-L485), `mirrorPoseX(pose, width, normalized = true)` evaluates `!normalized && width ? width - kp.x : 1 - kp.x`. Calling `mirrorPoseX(pixelPose, undefined, false)` silently computes `1 - 640 = -639`.

Root Cause:
Ternary fallback assumes `1 - kp.x` even when `normalized === false` and `width` is missing or `<= 0`.

Affected Files:
- `src/utils/poseUtils.ts` (L475-L492)

Affected Functions/Components:
- `mirrorPoseX`

Expected Behavior:
Calling `mirrorPoseX` in pixel mode (`normalized = false`) without a positive `width` safely throws an informative Error (or returns unmodified pose cleanly) instead of generating negative off-canvas coordinates.

Required Changes:
1. Inspect `mirrorPoseX` and its callers across `src/`.
2. Add an explicit guard: if `!normalized && (!width || width <= 0)`, throw `new Error('mirrorPoseX requires a positive width when normalized is false')` (or fail safely if non-throwing contract preferred—check callers first).

Important Considerations:
- Update TypeScript signature/overloads if helpful so TS catches invalid pixel-mode calls at compile time (`mirrorPoseX(pose: Pose, width: number, normalized: false)`).

Testing Requirements:
- Unit test `mirrorPoseX` in normalized mode (`width` omitted -> `1 - x`) and pixel mode (`width = 640` -> `640 - x`; missing width -> guarded error/safe return).
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Pixel-mode mirroring can never silently produce `1 - pixelX` negative coordinates.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-046: `ConcurrentWebcamFeed.tsx` Clips `drawJointStatusIndicators` & Overlaps Preview Controls

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-046

Problem:
In `src/components/poseMatch/ConcurrentWebcamFeed.tsx` (L165-L196, L402-L408, L466), `drawJointStatusIndicators` hardcodes a `190x200` rectangle at `width - 200` that overflows/clips on narrow canvases (`width < 200`) or when `entries.length > 8`, and the PiP preview (`top-14 right-3`) crowds the top-right controls (`top-4 right-4`).

Root Cause:
Hardcoded pixel overlay box sizing and overlapping absolute badge offsets.

Affected Files:
- `src/components/poseMatch/ConcurrentWebcamFeed.tsx` (L160-L202, L398-L472)

Affected Functions/Components:
- `drawJointStatusIndicators`, PiP `previewRef` container

Expected Behavior:
Canvas diagnostics panel scales height dynamically to visible entries, clamps origin inside `[8, width - boxWidth - 8]`, and PiP preview avoids colliding with top-right overlay buttons.

Required Changes:
1. Inspect `drawJointStatusIndicators` and JSX overlay blocks in `src/components/poseMatch/ConcurrentWebcamFeed.tsx`.
2. Compute `boxWidth = Math.min(190, Math.max(120, width - 16))`, clamp `boxX = Math.max(8, width - boxWidth - 10)`, and compute `boxHeight = 32 + visibleEntries.length * 20` cleanly.
3. Adjust PiP preview top offset (`top-16` / `bottom-4 right-3`) so it never touches top-right toggle controls.

Important Considerations:
- Preserve readable contrast and HiDPI crispness inside the canvas overlay.

Testing Requirements:
- Test rendering `ConcurrentWebcamFeed` at `320px` mobile width with `showAdvancedMetrics` enabled.
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Diagnostics box never clips vertically/horizontally and preview controls remain unobstructed across mobile and desktop widths.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-047: `TrainerImageUpload.tsx` Doesn't Reset File Input After Selection

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-047

Problem:
In `src/components/poseMatch/TrainerImageUpload.tsx` (L82-L85), the hidden `<input type="file">` does not clear `e.currentTarget.value = ''` after selecting a file, so re-selecting the same filename twice in a row silently ignores `onChange`.

Root Cause:
Native browser `<input type="file">` suppresses `change` events when the file path value matches the previous selection.

Affected Files:
- `src/components/poseMatch/TrainerImageUpload.tsx` (L75-L95)

Affected Functions/Components:
- `handleFileChange` / `<input type="file">`

Expected Behavior:
Users can upload, clear, and re-upload the exact same local image filename seamlessly.

Required Changes:
1. Inspect `handleFileChange` / file `<input>` handler in `src/components/poseMatch/TrainerImageUpload.tsx`.
2. Capture `const file = e.currentTarget.files?.[0];`, reset `e.currentTarget.value = '';`, and proceed with `if (file)` processing.

Important Considerations:
- Capture `file` into a local variable *before* resetting `.value = ''` so `files[0]` isn't lost in older browsers.

Testing Requirements:
- Add a small test dispatching two consecutive `change` events with the same filename and verifying both trigger image loading.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Re-selecting the identical file path consistently triggers `onChange` processing.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-048: `YouTubePlayer.tsx` (`poseMatch`) Draws Trainer Skeleton Without Aspect-Ratio Crop Compensation

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-048

Problem:
In `src/components/poseMatch/YouTubePlayer.tsx` (L203-L208), the captured `trainerPose` skeleton from screen-sharing (`useYouTubePoseTracking`) is rendered directly onto the iframe box (`dims.w` × `dims.h`) without adjusting for aspect-ratio mismatch between the captured screen/tab and the 16:9 YouTube player box.

Root Cause:
Normalized pose landmarks assume source video frame bounds, whereas `dims.w`/`dims.h` reflects the rendered YouTube container box regardless of capture aspect ratio.

Affected Files:
- `src/components/poseMatch/YouTubePlayer.tsx` (L190-L220)
- `src/hooks/useYouTubePoseTracking.ts` (capture frame dimensions)

Affected Functions/Components:
- `YouTubePlayer` skeleton overlay canvas, `captureTrainerPose`

Expected Behavior:
Captured trainer poses include (or align to) source frame aspect ratio so `YouTubePlayer` letterboxes/scales the skeleton onto the player frame without distortion.

Required Changes:
1. Inspect `YouTubePlayer.tsx` (L190-L220) and `useYouTubePoseTracking.ts`.
2. Return capture aspect ratio (`videoWidth / videoHeight`) alongside the captured `Pose` (or enforce 16:9 letterboxed projection math using `drawSkeleton` inside the video sub-rect).

Important Considerations:
- Maintain backwards compatibility with callers expecting `trainerPose: Pose` on `onPoseDetected`.

Testing Requirements:
- Test aspect-ratio projection math with a 4:3 capture overlaid onto a 16:9 box and verify landmarks map inside the centered video viewport.
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Overlay skeleton aligns proportionally without horizontal or vertical stretching when capture aspect differs from 16:9.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-055: `ExerciseFormAccuracy.tsx` Scale-Guessing Heuristic, Silent Camera Error & A11y Gaps

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-055

Problem:
In `src/pages/ExerciseFormAccuracy.tsx` (L80, L122-L123, L287-L291, L443, L453, L469, L480, L484), `validateExerciseFrame` and `angFromHoriz` use `k.y > 1 ? k.y : k.y * vh` even though `detectPose` outputs normalized `[0,1]` coordinates; camera setup swallows `getUserMedia` errors without showing UI feedback; and 4 buttons + `<select>` lack `type="button"` / `aria-label`.

Root Cause:
Legacy pixel-vs-normalized `> 1` threshold heuristic, console-only camera error catch, and missing HTML attributes.

Affected Files:
- `src/pages/ExerciseFormAccuracy.tsx` (L75-L135, L280-L300, L440-L490)

Affected Functions/Components:
- `validateExerciseFrame`, `angFromHoriz`, camera initialization, toolbar controls

Expected Behavior:
Normalized landmarks scale uniformly by `vw`/`vh`, camera errors display a clear user-facing error alert/toast, and controls include proper `type="button"` and `aria-label` attributes.

Required Changes:
1. Inspect `ExerciseFormAccuracy.tsx` around the listed lines.
2. Replace `k.y > 1` / `k.x > 1` checks with direct `k.y * vh` and `k.x * vw` scaling (since `usePoseDetection` returns normalized landmarks).
3. Add a `cameraError` alert banner and/or `toast.error(...)` when `navigator.mediaDevices.getUserMedia` fails.
4. Add `type="button"` to non-submit buttons and `aria-label` to icon-only Back button and exercise `<select>`.

Important Considerations:
- Ensure coordinates slightly outside `[0, 1]` (e.g., `1.02` near frame edge) map naturally to `1.02 * vh` rather than `1.02px`.

Testing Requirements:
- Verify edge coordinates (`y = 1.02`) scale accurately and denied camera permission shows a visible error message.
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

Acceptance Criteria:
No `> 1` coordinate heuristic, silent camera failure, or un-typed/unlabeled toolbar controls remain in `ExerciseFormAccuracy.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-059: `PoseMatch.tsx` Calls Dead `LiveAccuracyMatcher.reset()` & Has Minor A11y Gaps

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-059

Problem:
`src/pages/PoseMatch.tsx` (L46, L187, L325, L341, L383, L391, L495-L496) instantiates `liveAccuracyMatcherRef` only to call `.reset()` (dead code), omits `type="button"` on interactive buttons, omits `aria-label` on the Back button, and leaves `<label>` on L495 unlinked from its `<select>`.

Root Cause:
Incomplete cleanup after replacing `LiveAccuracyMatcher` with `useConcurrentPoseProcessor`, plus omitted accessibility attributes.

Affected Files:
- `src/pages/PoseMatch.tsx` (L40-L55, L180-L195, L320-L400, L490-L510)

Affected Functions/Components:
- `PoseMatch`

Expected Behavior:
Dead `liveAccuracyMatcherRef` is removed, all non-submit buttons declare `type="button"`, Back button has `aria-label`, and `<label htmlFor="...">` connects to `<select id="...">`.

Required Changes:
1. Inspect all occurrences of `liveAccuracyMatcher` and button/label markup in `src/pages/PoseMatch.tsx`.
2. Remove `liveAccuracyMatcherRef` and its `.reset()` call cleanly (coordinated with `BUG-009`).
3. Add `type="button"` to all non-form buttons, `aria-label="Back to dashboard"` on the Back button, and matching `htmlFor="posematch-exercise"` / `id="posematch-exercise"` on the exercise selector label and `<select>`.

Important Considerations:
- Verify zero styling or layout regressions on desktop and mobile headers.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Dead matcher references are removed and all controls in `PoseMatch.tsx` have semantic button types and accessible labels.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-062: `Workout.tsx` Uses `> 1` Scale Heuristic, Effect Lint Suppressions & Redundant Voice Mute Buttons

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-062

Problem:
In `src/pages/Workout.tsx` (L306, L375-L378, L487-L488, L499-L500, L817, L937, L1005), `validateExerciseFrame` and `angFromHoriz` still apply `k.y > 1` pixel-guessing heuristics; two `eslint-disable-next-line react-hooks/exhaustive-deps` suppressions mask unmount/exercise cleanup dependencies; DB completion bypasses `WorkoutAPI`; and two redundant Mute/Unmute buttons sit near each other.

Root Cause:
Incremental additions during Parts 1–5 left legacy coordinate heuristics, eslint suppressions, and duplicate voice controls.

Affected Files:
- `src/pages/Workout.tsx` (L300-L390, L480-L505, L810-L1020)

Affected Functions/Components:
- `validateExerciseFrame`, `angFromHoriz`, exercise-switch & unmount effects, header/coach Mute buttons

Expected Behavior:
`Workout.tsx` multiplies normalized landmarks directly by `vw`/`vh`, resolves hook cleanup dependencies cleanly without `eslint-disable`, and consolidates/clarifies Mute controls.

Required Changes:
1. Inspect lines 300–510 and 810–1025 of `src/pages/Workout.tsx`.
2. Replace `k.y > 1` / `k.x > 1` scaling with direct `k.y * vh` and `k.x * vw`.
3. Stabilize unmount/exercise-switch cleanup callbacks (`useEffectEvent` or `useRef` wrapping `stopAll`/`reset`) and remove both `eslint-disable-next-line react-hooks/exhaustive-deps` comments.
4. Keep one clear, well-placed Voice Coach Mute/Unmute toggle (or synchronize header + inline controls cleanly without clutter).

Important Considerations:
- Guarantee camera stream tracks and voice speech stop reliably both on exercise change and on page unmount!

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

Acceptance Criteria:
Zero `> 1` heuristics or `exhaustive-deps` lint suppressions remain in `Workout.tsx`, and cleanup works reliably on exercise switch and unmount.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-079: `exerciseAngles.ts` Silently Falls Back to `'plank'` on Unknown `exerciseKey`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-079

Problem:
In `src/analysis/exerciseAngles.ts` (L148), `const cfg = EXERCISE_ANGLES[exerciseKey] || EXERCISE_ANGLES['plank'];` silently grades unrecognized exercise keys against plank angles with zero diagnostic warning.

Root Cause:
Silent fallback lookup without dev warning.

Affected Files:
- `src/analysis/exerciseAngles.ts` (L140-L155)

Affected Functions/Components:
- `computeSegmentAccuracy`

Expected Behavior:
Unknown `exerciseKey` strings emit a single `import.meta.env.DEV` `console.warn` while retaining the safe plank fallback.

Required Changes:
1. Inspect `computeSegmentAccuracy` in `src/analysis/exerciseAngles.ts` (L140-L160).
2. Add a `warnedUnknownKeys` `Set<string>` and warn once in `import.meta.env.DEV` when `!(exerciseKey in EXERCISE_ANGLES)`.

Important Considerations:
- Warn only once per unknown key (not every frame at 30fps!).

Testing Requirements:
- Add a unit test verifying fallback still computes safely without crashing for unknown keys.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Typos/unknown exercise keys warn once in dev mode instead of silently failing open as `'plank'` without notice.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-080: `poseEngine.ts` Computes `shoulderAngleMean` Unconditionally on All Exercises

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-080

Problem:
In `src/analysis/poseEngine.ts` (L123), `update` computes `shoulderAngleMean(kp)` on every single frame even when `exercise` is `'squat'`, `'pushup'`, `'lunge'`, or `'plank'`.

Root Cause:
Eager local calculation outside the `exercise === "jumping-jack"` branch.

Affected Files:
- `src/analysis/poseEngine.ts` (L115-L160, L235-L250)

Affected Functions/Components:
- `createPoseEngine` (`update`)

Expected Behavior:
`shoulderAngleMean(kp)` executes only when `exercise === "jumping-jack"`.

Required Changes:
1. Inspect lines 115–255 of `src/analysis/poseEngine.ts`.
2. Move `shoulderAngleMean(kp)` computation lazily inside `if (exercise === "jumping-jack")` (or only compute when needed).

Important Considerations:
- Keep state and rep outputs identical for all 5 exercises.

Testing Requirements:
- Run `npm test` (`poseAnalysis.test.ts`) and `npm run typecheck`.

Acceptance Criteria:
Non-jumping-jack exercises avoid wasted per-frame shoulder angle trigonometry.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-083: `usePoseDetection.ts` Logs Delegate Warnings Unconditionally in Production

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-083

Problem:
`src/hooks/usePoseDetection.ts` (L249, L282) logs MediaPipe GPU->CPU fallback warnings directly via `console.warn` in production builds.

Root Cause:
Missing `if (import.meta.env.DEV)` check around fallback diagnostic warnings.

Affected Files:
- `src/hooks/usePoseDetection.ts` (L245-L290)

Affected Functions/Components:
- `loadLandmarker`

Expected Behavior:
Delegate fallback diagnostics emit only in development (`import.meta.env.DEV`) so production users on software-GL devices don't see noisy console warnings.

Required Changes:
1. Inspect lines 240–290 of `src/hooks/usePoseDetection.ts`.
2. Wrap diagnostic `console.warn` statements in `if (import.meta.env.DEV) { ... }`.

Important Considerations:
- Keep actual fatal load errors surfacing cleanly through `error` state / UI alerts.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
No unguarded `console.warn` delegate logs execute in production mode.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-084: `usePoseEngine.ts` Duplicates `createPoseEngine` Options Object Three Times

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-084

Problem:
`src/hooks/usePoseEngine.ts` (L11, L26, L40) repeats the literal configuration `{ smoothingAlpha: 0.2, minAccuracyToCount: 0.8 }` three separate times across `useEffect`, `update`, and `reset`.

Root Cause:
Copy-pasted inline object literal instead of a single shared constant.

Affected Files:
- `src/hooks/usePoseEngine.ts` (L1-L49)

Affected Functions/Components:
- `usePoseEngine`

Expected Behavior:
A single `DEFAULT_POSE_ENGINE_OPTIONS` constant supplies the config across all three sites consistently.

Required Changes:
1. Inspect `src/hooks/usePoseEngine.ts` (L1-L49).
2. Extract `const DEFAULT_ENGINE_OPTIONS = { smoothingAlpha: 0.2, minAccuracyToCount: 0.8 } as const;` at module scope and reuse it in `useEffect`, `update`, and `reset` (or extract `getOrCreateEngine()`).

Important Considerations:
- Preserve identical runtime behavior and React hook dependencies.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm test`.

Acceptance Criteria:
Only one canonical `DEFAULT_ENGINE_OPTIONS` definition exists in `src/hooks/usePoseEngine.ts`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-085: `useVoiceCoach.ts` `perCueLastSpokenRef` Map Grows Without Bound

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-085

Problem:
In `src/hooks/useVoiceCoach.ts` (L92, L217), every distinct spoken cue inserts a timestamp entry into `perCueLastSpokenRef.current` without ever pruning expired entries or clearing on `stopAll()`.

Root Cause:
Map accumulates strings indefinitely for the component's mounted lifetime.

Affected Files:
- `src/hooks/useVoiceCoach.ts` (L90-L120, L210-L230)

Affected Functions/Components:
- `perCueLastSpokenRef`, `resetTrackingRefs` / `stopAll`

Expected Behavior:
`perCueLastSpokenRef` resets cleanly when stopping/resetting a session and prunes stale timestamps (`now - ts >= perCueCooldownMs`) when growing large.

Required Changes:
1. Inspect `src/hooks/useVoiceCoach.ts` lines 85–130 and 205–240.
2. Clear `perCueLastSpokenRef.current.clear()` inside `stopAll()` (or `resetTrackingRefs()` if safe for immediate restarts) and prune expired entries whenever `perCueLastSpokenRef.current.size > 50`.

Important Considerations:
- Verify `src/hooks/__tests__/useVoiceCoach.test.ts` cooldown assertions remain passing when `stopAll()` runs cleanly between tests.

Testing Requirements:
- Add a unit test verifying stale cue entries are pruned or cleared cleanly on `stopAll()`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`perCueLastSpokenRef` stays bounded in size and cleans up properly on workout stop.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-091: `LiveAccuracyMatcher` Weights Don't Renormalize When `useCosineSimilarity` Is `false`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-091

Problem:
In `src/utils/liveAccuracyMatcher.ts` (L116-L117), disabling `useCosineSimilarity` evaluates `overall = angleAccuracy * 0.6 + distanceAccuracy * 0.3`, capping the maximum possible score at `90` instead of `100`.

Root Cause:
Missing division by total active weight (`0.6 + 0.3 = 0.9`) when cosine similarity is disabled.

Affected Files:
- `src/utils/liveAccuracyMatcher.ts` (L110-L125)

Affected Functions/Components:
- `calculateRawAccuracy`

Expected Behavior:
If `LiveAccuracyMatcher` is retained, scores renormalize across active weights (`[0..100]`); if deleted per `BUG-009`, remove cleanly alongside its references.

Required Changes:
1. Check resolution of `BUG-009`: if `liveAccuracyMatcher.ts` is kept, compute `activeWeightSum` from enabled terms and divide weighted sum by `activeWeightSum`; if `liveAccuracyMatcher.ts` is deleted per `BUG-009`, confirm zero references remain.

Important Considerations:
- Keep coordinate resolution aligned with `BUG-009` to avoid duplicate work.

Testing Requirements:
- Run `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Maximum accuracy is never capped at `90` when `useCosineSimilarity` is `false` (or dead matcher is cleanly removed).

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-106: `IdealPoseCanvas.tsx` Treats Speed `0` as `1` via `curSpeed || 1`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-106

Problem:
In `src/components/poseMatch/IdealPoseCanvas.tsx` (L542), `curSpeed || 1` converts an explicit `speed={0}` prop into `1`, preventing callers from freezing animation progression via `speed={0}`.

Root Cause:
Logical OR fallback (`||`) treats numeric `0` as falsy instead of nullish coalescing (`??`).

Affected Files:
- `src/components/poseMatch/IdealPoseCanvas.tsx` (L535-L550)

Affected Functions/Components:
- `IdealPoseCanvas` animation step

Expected Behavior:
`speed={0}` results in zero phase advance; `speed === undefined` defaults cleanly to `1`.

Required Changes:
1. Inspect lines 530–555 of `src/components/poseMatch/IdealPoseCanvas.tsx`.
2. Replace `curSpeed || 1` with `curSpeed ?? 1` (and guard negative speeds via `Math.max(0, curSpeed ?? 1)`).

Important Considerations:
- Preserve existing `speed` default prop (`1`) and `isPlaying` handling.

Testing Requirements:
- Add a test assertion in `src/components/poseMatch/__tests__/IdealPoseCanvas.test.tsx` passing `speed={0}`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`speed={0}` freezes animation step without falling back to `1x`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."


---

# PART 6: UI Primitives, Pages, Validation & Accessibility

**Execution Order Rationale:** With backend security and CV coordinate normalization settled, Part 6 fixes dark-mode styling tokens (`BUG-011`–`BUG-013`, `BUG-039`, `BUG-049`, `BUG-114`), responsive/mobile navigation (`BUG-053`, `BUG-054`, `BUG-057`, `BUG-081`), workout session status filtering (`BUG-051`, `BUG-060`), input validation (`BUG-052`), hook/component cleanups (`BUG-016`–`BUG-018`, `BUG-040`–`BUG-045`, `BUG-050`, `BUG-056`, `BUG-058`, `BUG-061`), and UI/a11y/key hygiene (`BUG-038`, `BUG-082`, `BUG-089`, `BUG-090`, `BUG-092`–`BUG-105`, `BUG-107`–`BUG-128`).

## BUG-011: Root `<html>` Missing `class="dark"` Disables Tailwind `dark:` Utilities & `.dark` Theme Tokens

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-011

Problem:
`tailwind.config.ts` uses `darkMode: ["class"]` and `src/index.css` / `FitnessChatbot.tsx` / `chart.tsx` depend on `.dark`, yet `<html lang="en">` in `index.html` (L2) omits `class="dark"`, preventing all `.dark` CSS selectors and `dark:*` utilities from matching.

Root Cause:
Dark styling was placed in `:root` page tokens while forgetting to attach `class="dark"` onto the root `<html>` element.

Affected Files:
- `index.html` (L2)

Affected Functions/Components:
- Root `<html>` element

Expected Behavior:
`<html lang="en" class="dark">` enables `.dark` CSS variables and Tailwind `dark:*` classes uniformly across the app.

Required Changes:
1. Inspect `index.html` lines 1–15 and `src/index.css` `.dark` tokens.
2. Update `<html lang="en">` on L2 to `<html lang="en" class="dark">`.

Important Considerations:
- Coordinate with `BUG-013` (`src/index.css` `:root` sidebar tokens) and `BUG-114` (`sonner.tsx`) so all primitives match the dark theme cleanly.

Testing Requirements:
- Run `npm run build` and verify computed `.dark` CSS tokens apply cleanly in browser DevTools.

Acceptance Criteria:
Root `<html>` carries `class="dark"` and all `dark:` utilities / `.dark` tokens resolve accurately.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-012: Relative `./favicon.ico` Breaks on Nested SPA Routes

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-012

Problem:
`index.html` (L11) sets `<link rel="icon" href="./favicon.ico">`, which resolves relative to `location.pathname` (e.g. `/workout/favicon.ico` or `/supplements/product/favicon.ico`) and 404s on nested SPA routes.

Root Cause:
Relative `./` path instead of Vite's base-aware `%BASE_URL%favicon.ico`.

Affected Files:
- `index.html` (L11)

Affected Functions/Components:
- Favicon `<link>` tag

Expected Behavior:
Browser favicon loads cleanly on `/` as well as `/workout/plank`, `/supplements/product/1`, and GitHub Pages `/AI-Trainer/` subpaths.

Required Changes:
1. Inspect lines 1–20 of `index.html` and confirm `public/favicon.ico` exists.
2. Change `href="./favicon.ico"` on L11 to `href="%BASE_URL%favicon.ico"`.

Important Considerations:
- Vite replaces `%BASE_URL%` dynamically with `vite.config.ts`'s `base` (`/` locally or `/AI-Trainer/` in CI Pages builds).

Testing Requirements:
- Run `npm run build` and inspect `dist/index.html` to verify resolved `href="/favicon.ico"` (or base-prefixed path).

Acceptance Criteria:
No 404 favicon requests occur when reloading or navigating to nested SPA routes.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-013: `src/index.css` `:root` Mixes Dark Page Tokens With Light `--sidebar-*` Tokens

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-013

Problem:
`src/index.css` (L12-L85, L91-L98) places dark page CSS tokens (`240 10% 3.9%`) in `:root` alongside light shadcn default `--sidebar-*` variables (`0 0% 98%`), leaving dark `--sidebar-*` values isolated inside `.dark`.

Root Cause:
Incomplete customization of stock shadcn CSS variables in `:root`.

Affected Files:
- `src/index.css` (L70-L98)

Affected Functions/Components:
- `:root` and `.dark` sidebar custom properties

Expected Behavior:
`:root` defines consistent dark `--sidebar-*` defaults matching `.dark` so sidebar primitives never flash light backgrounds.

Required Changes:
1. Inspect `src/index.css` lines 12–105.
2. Align `--sidebar-background`, `--sidebar-foreground`, `--sidebar-primary`, `--sidebar-primary-foreground`, `--sidebar-accent`, `--sidebar-accent-foreground`, `--sidebar-border`, and `--sidebar-ring` inside `:root` with the dark palette.

Important Considerations:
- Coordinate with `BUG-011` (`<html class="dark">`).

Testing Requirements:
- Run `npm run build` and verify computed `--sidebar-background` uses the dark value.

Acceptance Criteria:
`:root` and `.dark` define coherent dark-theme `--sidebar-*` variables without light-mode mismatches.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-016: `use-toast.ts` Excessively Long Remove Delay & Un-cleared Timeout Queue

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-016

Problem:
In `src/hooks/use-toast.ts` (L6, L54-L66), `TOAST_REMOVE_DELAY = 1000000` retains dismissed toast objects in memory for 16.7 minutes, and `addToRemoveQueue` skips resetting/clearing timers when dismissed or explicitly removed.

Root Cause:
Stock shadcn 1,000,000ms placeholder constant and missing timeout map cleanup on `REMOVE_TOAST`.

Affected Files:
- `src/hooks/use-toast.ts` (L1-L75)

Affected Functions/Components:
- `TOAST_REMOVE_DELAY`, `addToRemoveQueue`, `reducer` (`REMOVE_TOAST`)

Expected Behavior:
Dismissed toasts exit memory after a practical animation delay (~`5000ms`), and explicit `REMOVE_TOAST` actions clear active timeout handles from `toastTimeouts`.

Required Changes:
1. Inspect `src/hooks/use-toast.ts` lines 1–120.
2. Lower `TOAST_REMOVE_DELAY` from `1000000` to `5000`.
3. When handling `REMOVE_TOAST` in `reducer`, clear any pending `toastTimeouts` entry for `action.toastId` (or all entries if `undefined`).

Important Considerations:
- Preserve smooth toast close animation duration before unmounting (`>= 300ms`).

Testing Requirements:
- Add a unit test under fake timers checking toast removal occurs after 5 seconds and clears cleanly on `dismiss`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Dismissed toasts do not linger in memory for 16 minutes and pending removal timers clear cleanly.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-017: `useGeolocation.ts` Ignores `enableHighAccuracy`, `timeout`, and `maximumAge` Options

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-017

Problem:
In `src/hooks/useGeolocation.ts` (L5-L11, L23, L46, L96), `UseGeolocationOptions` accepts `enableHighAccuracy`, `timeout`, and `maximumAge`, yet none of these options are forwarded to `LocationService.getLocationWithFallback()` or `watchPosition()`.

Root Cause:
Hook options interface exposed `PositionOptions` properties without forwarding them to `LocationService` methods.

Affected Files:
- `src/hooks/useGeolocation.ts` (L5-L105)
- `src/services/LocationService.ts` (`getCurrentLocation`, `getLocationWithFallback`, `watchPosition`)

Affected Functions/Components:
- `useGeolocation`, `LocationService`

Expected Behavior:
Custom `enableHighAccuracy`, `timeout`, and `maximumAge` options passed to `useGeolocation(options)` propagate cleanly to browser `navigator.geolocation` calls.

Required Changes:
1. Inspect `src/hooks/useGeolocation.ts` and `src/services/LocationService.ts`.
2. Add optional `options?: PositionOptions` parameter to `LocationService.getCurrentLocation`, `getLocationWithFallback`, and `watchPosition` (merging with sensible defaults).
3. Pass `{ enableHighAccuracy, timeout, maximumAge }` from `useGeolocation` into `getCurrentLocation` / `getLocationWithFallback` / `watchPosition`.

Important Considerations:
- Preserve default behavior when callers omit `options` (including `BUG-030` `onError` forwarding in `watchPosition`).

Testing Requirements:
- Unit test `useGeolocation({ timeout: 2500, enableHighAccuracy: false })` asserting mocked `navigator.geolocation` receives those options.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`UseGeolocationOptions` controls actual `navigator.geolocation` `PositionOptions` rather than being ignored.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-018: `usePlaces.ts` `searchRadius || radius` Treats `0` as Falsy

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-018

Problem:
In `src/hooks/usePlaces.ts` (L59), `searchRadius || radius` treats an explicit `searchRadius = 0` as falsy and silently falls back to `radius` (`10000`).

Root Cause:
Logical OR fallback (`||`) instead of nullish coalescing (`??`).

Affected Files:
- `src/hooks/usePlaces.ts` (L50-L70)

Affected Functions/Components:
- `searchGyms` / `searchNearbyGyms`

Expected Behavior:
Only `undefined`/`null` falls back to `radius` (`searchRadius ?? radius`), with explicit positive radius handling/clamping if `0` isn't valid.

Required Changes:
1. Inspect lines 50–80 of `src/hooks/usePlaces.ts`.
2. Replace `searchRadius || radius` with `searchRadius ?? radius`.

Important Considerations:
- Check if Google Places `nearbySearch` enforces `radius >= 1` and validate cleanly if needed without silently substituting `10000`.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm test`.

Acceptance Criteria:
`usePlaces.ts` uses nullish coalescing (`??`) rather than `||` on numeric radius overrides.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-038: `BMICalculatorCard.tsx` Missing `htmlFor` Labels and `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-038

Problem:
In `src/components/BMICalculatorCard.tsx` (L145, L151, L196, L220), `<label>` elements omit `htmlFor` linking them to numeric inputs, and unit-toggle / action `<button>` elements omit `type="button"`.

Root Cause:
Missing accessibility (`htmlFor`/`id`) and HTML button `type` attributes.

Affected Files:
- `src/components/BMICalculatorCard.tsx` (L140-L230)

Affected Functions/Components:
- `BMICalculatorCard`

Expected Behavior:
All form labels associate explicitly with their `<input>` via `htmlFor`/`id`, and all non-submit buttons specify `type="button"`.

Required Changes:
1. Inspect lines 140–235 of `src/components/BMICalculatorCard.tsx`.
2. Add unique `id` props on weight/height inputs and matching `htmlFor` on their `<label>` elements.
3. Add `type="button"` to unit toggle and action buttons.

Important Considerations:
- Ensure IDs don't collide if `BMICalculatorCard` renders alongside other inputs cleanly (can use `useId()`).

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Every input label and non-submit button in `BMICalculatorCard.tsx` meets semantic HTML accessibility standards.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-039: `FitnessChatbot.tsx` Text Contrast Relies on `.dark` Class Missing From `index.html`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-039

Problem:
In `src/components/FitnessChatbot.tsx` (L231), the message input uses `text-gray-700 dark:text-gray-300` without `bg-background` or `html.dark`, producing low-contrast input text.

Root Cause:
Hardcoded Tailwind gray shades plus reliance on `.dark` class while `index.html` lacked `class="dark"`.

Affected Files:
- `src/components/FitnessChatbot.tsx` (L220-L240)

Affected Functions/Components:
- `FitnessChatbot` message input

Expected Behavior:
Input uses semantic dark-theme tokens (`bg-background text-foreground placeholder:text-muted-foreground`) for crisp contrast regardless of parent surface.

Required Changes:
1. Inspect lines 215–250 of `src/components/FitnessChatbot.tsx`.
2. Replace `text-gray-700 dark:text-gray-300` on L231 with `bg-background text-foreground placeholder:text-muted-foreground`.

Important Considerations:
- Also check nearby buttons in `FitnessChatbot.tsx` for semantic `type="button"` cleanly.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`, and visually check chatbot input legibility.

Acceptance Criteria:
Chatbot input text is clearly legible against the card background.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-040: `GymCard.tsx` Uses Light-Theme Colors and Unsanitized `tel:` Links

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-040

Problem:
In `src/components/gym/GymCard.tsx` (L101, L130, L131, L145), dark cards render low-contrast `text-gray-700` / `text-blue-600` classes, and L130 passes raw `gym.phoneNumber` directly into `href={`tel:${gym.phoneNumber}`}` without stripping invalid URI characters.

Root Cause:
Light-theme color utilities and unsanitized `tel:` URI construction.

Affected Files:
- `src/components/gym/GymCard.tsx` (L95-L155)

Affected Functions/Components:
- `GymCard`

Expected Behavior:
Uses `text-muted-foreground` / `text-primary` for dark-mode readability and strips unsafe characters (`replace(/[^+\d()-]/g, '')` or returns non-clickable text if no digits exist) from `tel:` links.

Required Changes:
1. Inspect lines 95–155 of `src/components/gym/GymCard.tsx`.
2. Replace `text-gray-700` with `text-muted-foreground` and `text-blue-600` with `text-primary hover:underline` (or accent primary).
3. Sanitize `gym.phoneNumber` via a small helper before building `tel:` `href` (only linking if sanitized phone has digits).

Important Considerations:
- Preserve existing layout spacing and existing `getSafeExternalHttpUrl` check for website links.

Testing Requirements:
- Verify phone formatting edge cases (`"+1 (555) 123-4567"`, malformed strings) and run `npm run typecheck` + `npm run build`.

Acceptance Criteria:
`GymCard` maintains high contrast in dark mode and produces strictly sanitized `tel:` links.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-041: `GymList.tsx` Duplicates Distance Utilities & Uses Light-Theme Text

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-041

Problem:
`src/components/gym/GymList.tsx` (L35-L47, L78-L83, L147) re-implements Haversine `calculateDistance` and `formatDistance` already exported by `src/utils/locationUtils.ts`, and uses light-mode `text-gray-500` on L147.

Root Cause:
Local helper duplication and hardcoded gray utility class.

Affected Files:
- `src/components/gym/GymList.tsx` (L30-L90, L140-L155)
- `src/utils/locationUtils.ts` (verify distance units & formatting compatibility)

Affected Functions/Components:
- `GymList`, `calculateDistance`, `formatDistance`

Expected Behavior:
`GymList.tsx` imports `calculateDistance` and `formatDistance` from `@/utils/locationUtils` and uses `text-muted-foreground`.

Required Changes:
1. Inspect `src/components/gym/GymList.tsx` (L1-L155) and `src/utils/locationUtils.ts` (`calculateDistance` / `formatDistance` units: km vs meters).
2. Remove the duplicate local functions in `GymList.tsx` and import shared utilities from `@/utils/locationUtils` (converting units if needed so display stays identical).
3. Replace `text-gray-500` on L147 with `text-muted-foreground`.

Important Considerations:
- Verify whether `GymList.tsx` local `calculateDistance` returned meters or km vs `locationUtils.ts` (`km`) before swapping cleanly!

Testing Requirements:
- Run `npm run typecheck`, `npm test`, and verify gym distance sorting/labels match expected km/m units.

Acceptance Criteria:
No duplicate distance math exists in `GymList.tsx` and text uses semantic dark-theme tokens.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-042: `GymInfoWindow.tsx` Renders Unvalidated `gym.website` Link

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-042

Problem:
In `src/components/maps/GymInfoWindow.tsx` (L75), `gym.website` is rendered straight into `<a href={gym.website}>` without validating `http:` / `https:` URL protocol, creating a `javascript:` XSS vector if untrusted data enters `Gym.website`.

Root Cause:
Missing URL scheme sanitization (present in `GymCard.tsx` but omitted in `GymInfoWindow.tsx`).

Affected Files:
- `src/components/maps/GymInfoWindow.tsx` (L70-L85)
- `src/utils/locationUtils.ts` (shared helper home)
- `src/components/gym/GymCard.tsx` (reuse shared helper)

Affected Functions/Components:
- `InfoWindowContent`, `getSafeExternalHttpUrl`

Expected Behavior:
Only URLs parsed with `https:` or `http:` scheme render as external links in both `GymInfoWindow.tsx` and `GymCard.tsx`.

Required Changes:
1. Move/export `getSafeExternalHttpUrl(rawUrl?: string): string | null` from `src/utils/locationUtils.ts`.
2. Reuse it in `GymCard.tsx` and apply it in `GymInfoWindow.tsx` before rendering `<a href={safeWebsite}>`.

Important Considerations:
- Keep `target="_blank" rel="noopener noreferrer"` on external website links.

Testing Requirements:
- Add unit tests for `getSafeExternalHttpUrl` (`javascript:alert(1)` -> `null`, `https://gym.example` -> valid URL).
- Run `npm test`, `npm run typecheck`, and `npm run build`.

Acceptance Criteria:
`GymInfoWindow.tsx` blocks `javascript:`/`data:` URI injection via `gym.website`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-043: `MapContainer.tsx` Production Console Logs & Stale Bounds Retry Closure

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-043

Problem:
`src/components/maps/MapContainer.tsx` (L40, L54, L62) emits production `console.log` statements on L40 and L62, and L54 passes `() => onMapMove(bounds)` to `setRetryAction`, capturing stale bounds instead of reading `map?.getBounds()` when retrying.

Root Cause:
Ungated debug logs and closure capture over error-time `bounds`.

Affected Files:
- `src/components/maps/MapContainer.tsx` (L35-L70)

Affected Functions/Components:
- `handleMapLoad`, `handleMapMove`, `handleMapClick`

Expected Behavior:
Diagnostic logs run only in `import.meta.env.DEV`, and retry actions query live map bounds (`map?.getBounds() ?? bounds`).

Required Changes:
1. Inspect lines 25–75 of `src/components/maps/MapContainer.tsx`.
2. Wrap `console.log` statements at L40 and L62 behind `if (import.meta.env.DEV)` (or remove them).
3. Update the retry action at L54 to read `const latestBounds = mapRef.current?.getBounds() ?? bounds; if (latestBounds) onMapMove(latestBounds);` (storing `map` in a ref on `handleMapLoad`).

Important Considerations:
- Verify `onMapMove` isn't invoked with `null`/`undefined` bounds.

Testing Requirements:
- Mock a failed `handleMapMove`, update `map.getBounds()`, trigger retry, and verify the latest bounds are queried.
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
Retries always search the current map viewport and zero debug logs emit in production.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-044: `MarkerClusterer.tsx` Misnamed & Couples Markers to Gyms by Array Index

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-044

Problem:
`src/components/maps/MarkerClusterer.tsx` (L101-L103) creates individual unclustered `google.maps.Marker` pins (no clustering) and pairs `markersRef.current[index]` to `gyms[index]` across separate `useEffect` hooks by numeric array position rather than `gym.id`/`gym.placeId`.

Root Cause:
Array-indexed ref synchronization instead of a `Map<string, google.maps.Marker>` keyed by gym ID.

Affected Files:
- `src/components/maps/MarkerClusterer.tsx` (L1-L130)

Affected Functions/Components:
- `MarkerClusterer`

Expected Behavior:
Markers are tracked by unique `gym.id` / `gym.placeId` inside a `Map<string, google.maps.Marker>`, and component behavior/naming accurately reflects non-clustered markers (or adds viewport clustering cleanly if desired).

Required Changes:
1. Inspect `src/components/maps/MarkerClusterer.tsx` and its imports/exports (`src/components/maps/index.ts`, `MapContainer.tsx`).
2. Replace `markersRef: MutableRefObject<google.maps.Marker[]>` with `Map<string, google.maps.Marker>` keyed by `gym.id || gym.placeId`, updating/removing markers cleanly without array-index drift.
3. Document or clarify non-clustered behavior cleanly (or add `@googlemaps/markerclusterer` if approved, otherwise keep dependencies minimal).

Important Considerations:
- Preserve exported symbol name `MarkerClusterer` if external barrel files/tests expect it (or update all imports consistently).

Testing Requirements:
- Re-order/filter `gyms` and toggle `selectedGymId` in tests/build and verify correct marker icon highlight updates.
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Markers correlate deterministically by `gym.id` rather than fragile array index alignment.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-045: `ProductCard.tsx` Card `onKeyDown` Doesn't Check `e.target !== e.currentTarget`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-045

Problem:
In `src/components/supplements/ProductCard.tsx` (L39-L44), `handleCardKeyDown` triggers card navigation whenever Enter or Space bubbles up from nested interactive descendants such as the `"Add"` `<Button>`.

Root Cause:
Missing `if (e.target !== e.currentTarget) return;` guard in `onKeyDown`.

Affected Files:
- `src/components/supplements/ProductCard.tsx` (L35-L50)

Affected Functions/Components:
- `handleCardKeyDown`

Expected Behavior:
Pressing Enter/Space while focused on `"Add"` executes only the button's `Add to Cart` action without navigating to `/supplements/product/:id`.

Required Changes:
1. Inspect lines 30–55 of `src/components/supplements/ProductCard.tsx`.
2. Add `if (e.target !== e.currentTarget) return;` as the first line inside `handleCardKeyDown`.

Important Considerations:
- Keep Enter/Space activation working cleanly when focus is directly on the outer `<Card>` element itself (`e.target === e.currentTarget`).

Testing Requirements:
- Add a component test dispatching Enter keydown on the inner `"Add"` button and asserting `navigate` is NOT called.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Keyboard activation of child buttons inside `ProductCard` never accidentally triggers card navigation.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-049: `chart.tsx` Injects Unescaped Style Strings & Relies on Inactive `.dark`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-049

Problem:
In `src/components/ui/chart.tsx` (L7, L70-L86, L170, L278-L301), `ChartStyle` interpolates raw `id`, `key`, and `color` values inside `dangerouslySetInnerHTML`, `.dark` chart styles fail unless `<html class="dark">` is active, and `ChartLegendContent` uses `key={item.dataKey}` which collides when `dataKey` repeats or is undefined.

Root Cause:
Unvalidated CSS string interpolation in shadcn `chart.tsx` plus non-unique legend key.

Affected Files:
- `src/components/ui/chart.tsx` (L65-L95, L270-L303)

Affected Functions/Components:
- `ChartStyle`, `ChartLegendContent`

Expected Behavior:
Only safe CSS identifier/color values (`#hex`, `rgb(...)`, `hsl(...)`, `var(...)`, safe names) are emitted into `<style>`, and legend items use composite unique keys (`${item.value}-${String(item.dataKey ?? index)}`).

Required Changes:
1. Inspect lines 65–95 and 270–303 of `src/components/ui/chart.tsx`.
2. Validate `id`, CSS custom property keys (`sanitizeCssIdent`), and color values (`sanitizeCssColor`) inside `ChartStyle`, skipping invalid tokens rather than injecting raw characters like `;` or `<`.
3. Update `ChartLegendContent` item `key` to a collision-safe string (`${item.value}-${key}`).

Important Considerations:
- Preserve support for standard hex (`#22c55e`), `hsl(var(--chart-1))`, and Tailwind/CSS colors used by `Progress.tsx`.

Testing Requirements:
- Verify `<ChartContainer>` renders valid custom colors while rejecting injected strings like `'red; } body { display: none'` in unit tests.
- Run `npm test`, `npm run typecheck`, and `npm run build`.

Acceptance Criteria:
`ChartStyle` safely sanitizes CSS identifiers/colors and `ChartLegendContent` uses collision-free keys.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-050: `Carousel` Leaks `reInit` Event Listener on Cleanup

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-050

Problem:
In `src/components/ui/carousel.tsx` (L97, L101), the `useEffect` subscribes to both `api.on("reInit", onSelect)` and `api.on("select", onSelect)`, yet its cleanup function only unsubscribes `api?.off("select", onSelect)` and leaves `"reInit"` attached.

Root Cause:
Missing `api?.off("reInit", onSelect)` call in `useEffect` cleanup.

Affected Files:
- `src/components/ui/carousel.tsx` (L90-L106)

Affected Functions/Components:
- `Carousel`

Expected Behavior:
Cleanup unsubscribes both `"select"` and `"reInit"` listeners symmetrically whenever `api` or `onSelect` changes or on unmount.

Required Changes:
1. Inspect lines 88–108 of `src/components/ui/carousel.tsx`.
2. Add `api?.off("reInit", onSelect)` alongside `api?.off("select", onSelect)` in the effect return cleanup.

Important Considerations:
- Keep Embla Carousel integration identical otherwise.

Testing Requirements:
- Test with a mock Embla API asserting `off("reInit", onSelect)` is invoked on unmount.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Zero leaked `"reInit"` listeners remain on Embla API cleanup.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-051: `Achievements.tsx` Counts `in_progress` / `abandoned` Sessions in Totals and Streaks

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-051

Problem:
In `src/pages/Achievements.tsx` (L88-L90, L97, L203), `WorkoutAPI.getHistory(365)` returns all `workout_sessions` rows without filtering `status`, so `'in_progress'` or `'abandoned'` sessions inflate completed workout counts, durations, and streaks.

Root Cause:
Missing `status` filter when fetching/computing workout metrics in `Achievements.tsx`.

Affected Files:
- `src/pages/Achievements.tsx` (L80-L120, L195-L210)
- `src/lib/api/index.ts` (`WorkoutAPI.getHistory` optional `status` filter if shared)

Affected Functions/Components:
- `Achievements` stats calculation

Expected Behavior:
Only sessions with `status === 'completed'` (or `status == null` for legacy rows without explicit status) contribute to achievement totals, durations, and streaks — matching `Progress.tsx` and SQL triggers.

Required Changes:
1. Inspect lines 75–125 of `src/pages/Achievements.tsx` and `WorkoutAPI.getHistory` in `src/lib/api/index.ts`.
2. Filter retrieved sessions cleanly (`const completedSessions = history.filter((s) => !s.status || s.status === 'completed');` and/or filter in SQL `.or('status.is.null,status.eq.completed')`).
3. Use `completedSessions` for workout counts, active days/streaks, and minutes trained.

Important Considerations:
- Ensure legacy sessions saved by `Workout.tsx` with `status === 'completed'` or `null` continue counting accurately.

Testing Requirements:
- Add a test with `completed`, `null`, `in_progress`, and `abandoned` rows confirming incomplete sessions are excluded.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`Achievements.tsx` counts only completed (and legacy null-status) workout sessions in stats and streaks.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-052: `Auth.tsx` Height/Age Inputs Lack JS Bounds Guard Against `DECIMAL(5,2)` Overflow

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-052

Problem:
In `src/pages/Auth.tsx` (L58-L60, L146-L157), signup relies solely on HTML `min`/`max` input attributes; submitting `height >= 1000` (via paste, browser quirk, or state manipulation) triggers Postgres `DECIMAL(5,2)` numeric overflow `22003` inside `handle_new_user()`, crashing signup.

Root Cause:
Missing JavaScript numeric validation on optional `height` and `age` fields before `supabase.auth.signUp()`.

Affected Files:
- `src/pages/Auth.tsx` (L50-L95, L140-L165)

Affected Functions/Components:
- `handleAuth` / signup handler

Expected Behavior:
Before calling `supabase.auth.signUp`, `Auth.tsx` validates any non-empty `height` is finite within `[50, 300]` cm and any non-empty `age` is an integer within `[10, 120]`, showing a clear inline/toast error otherwise.

Required Changes:
1. Inspect lines 45–100 and 140–165 of `src/pages/Auth.tsx`.
2. Parse and validate `height` (`50 <= n && n <= 300`) and `age` (`Number.isInteger(a) && 10 <= a && a <= 120`) when provided; if invalid, show a toast error and return early before `signUp`.

Important Considerations:
- Keep both `height` and `age` optional (blank strings should remain allowed cleanly).
- Coordinate with `BUG-069` (server-side defensive range handling in `handle_new_user()`).

Testing Requirements:
- Submit `height = "1500"` or `age = "5"` in a component test and verify toast error displays without calling `signUp`.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Invalid `height` or `age` values are caught gracefully in JS prior to contacting Supabase Auth.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-053: `BMI.tsx` Hides Navigation Links on Mobile Screens (`< 768px`)

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-053

Problem:
In `src/pages/BMI.tsx` (L31-L34), header navigation wraps Progress and Achievements links in `hidden md:flex items-center gap-2`, hiding those navigation actions completely on mobile viewports (`< 768px`) with no hamburger menu fallback.

Root Cause:
Desktop-only `hidden md:flex` visibility class without a mobile nav alternative.

Affected Files:
- `src/pages/BMI.tsx` (L20-L42)

Affected Functions/Components:
- `BMI` page header

Expected Behavior:
Mobile users can navigate cleanly from `/bmi` to Progress and Achievements without horizontal overflow.

Required Changes:
1. Inspect lines 15–45 of `src/pages/BMI.tsx` (and compare against `Dashboard.tsx` responsive header).
2. Replace `hidden md:flex` with responsive layout such as `flex flex-wrap items-center gap-2` (or compact icon+short-label mobile buttons).

Important Considerations:
- Keep header layout crisp on `375px` mobile viewports without clipping title/back button.

Testing Requirements:
- Inspect `/bmi` at `375px` and `1280px` widths and run `npm run build`.

Acceptance Criteria:
Progress and Achievements navigation remain accessible on mobile screens in `BMI.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-054: `Dashboard.tsx` Misleading `cursor-pointer` Card & Missing `/gym-locator` Link

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-054

Problem:
In `src/pages/Dashboard.tsx` (L228, L252), exercise `<Card>` containers carry `cursor-pointer` even though clicking anywhere outside the nested `Start` button does nothing, and the Dashboard header omits any navigation link to `/gym-locator`.

Root Cause:
Leftover pointer cursor styling without card-level click handler and unlinked Gym Locator route.

Affected Files:
- `src/pages/Dashboard.tsx` (L175-L260)

Affected Functions/Components:
- `Dashboard` header navigation and exercise cards

Expected Behavior:
Exercise cards either navigate on accessible activation or remove `cursor-pointer` so affordance matches behavior, and Dashboard header provides direct navigation to `/gym-locator`.

Required Changes:
1. Inspect lines 175–265 of `src/pages/Dashboard.tsx`.
2. Remove `cursor-pointer` from the non-clickable `<Card>` (L228) so the `Start` button is clearly the interactive CTA.
3. Add a `"Gyms"` / `"Gym Locator"` navigation button (with `type="button"`) in the Dashboard header linking to `/gym-locator`.

Important Considerations:
- Ensure mobile header wrapping (`flex-wrap`) remains clean with the additional button.

Testing Requirements:
- Verify `"Gym Locator"` navigates to `/gym-locator` and run `npm run typecheck` + `npm run build`.

Acceptance Criteria:
Card cursor matches actual interactivity and `/gym-locator` is discoverable from Dashboard.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-056: `GymLocator.tsx` `handleMapMove` No-Op Ignores Panning & Lacks Top Navigation

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-056

Problem:
In `src/pages/GymLocator.tsx` (L81-L83, L97-L102), `handleMapMove` is an empty no-op, so panning the map to another city and clicking `"Search Again"` re-queries `location` (initial GPS coordinates) instead of the panned map center; the page also lacks a top Back/Home header bar.

Root Cause:
`handleMapMove` discards incoming `bounds` and `handleSearchNearby` ignores the current map viewport center.

Affected Files:
- `src/pages/GymLocator.tsx` (L75-L195)

Affected Functions/Components:
- `handleMapMove`, `handleSearchNearby`, header bar

Expected Behavior:
Panning updates a `mapCenterRef`, clicking `"Search Again"` searches around the current panned center (falling back to `location`), and a consistent top header lets users navigate back easily.

Required Changes:
1. Inspect lines 70–200 of `src/pages/GymLocator.tsx`.
2. Store `bounds.getCenter()` coordinates (`{ lat: center.lat(), lng: center.lng() }`) inside a ref inside `handleMapMove` (without auto-spamming Places requests on `bounds_changed`).
3. Update `handleSearchNearby` to pass `mapCenterRef.current ?? location`.
4. Add a concise Back / Home header button cleanly matching other feature pages.

Important Considerations:
- Guard against missing/undefined `bounds.getCenter()` cleanly.

Testing Requirements:
- Mock panning to `{ lat: 19.07, lng: 72.87 }`, click `"Search Again"`, and verify search uses panned coordinates.
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Users can pan the map to explore gyms anywhere and navigate back cleanly from `/gym-locator`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-057: `Index.tsx` Does Not Surface `/gym-locator` in Navigation or Feature Cards

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-057

Problem:
`src/pages/Index.tsx` (L1-L291) links to workouts, supplements, progress, achievements, BMI, and membership, yet completely omits `/gym-locator` from navigation and feature cards.

Root Cause:
`/gym-locator` route was wired in `App.tsx` without adding a visible discovery entry point on the home page.

Affected Files:
- `src/pages/Index.tsx` (L1-L291)

Affected Functions/Components:
- `Index` header nav / feature cards

Expected Behavior:
Visitors on `/` can discover and navigate directly to `/gym-locator`.

Required Changes:
1. Inspect `src/pages/Index.tsx` header links and feature grid.
2. Add a `"Gym Locator"` link or feature card pointing to `/gym-locator` cleanly aligned with the existing card/nav design.

Important Considerations:
- Include `type="button"` on navigation buttons added/touched and maintain mobile header responsiveness.

Testing Requirements:
- Verify `/gym-locator` link renders and navigates cleanly on `/` and run `npm run build`.

Acceptance Criteria:
Home page directly exposes `/gym-locator` alongside other core app features.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."


## BUG-058: `MembershipDetails.tsx` Geolocation Has No Timeout & Trainers Are Static Placeholder Data

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-058

Problem:
In `src/pages/MembershipDetails.tsx` (L9-L28, L184-L196), geolocation calls `navigator.geolocation.getCurrentPosition` without a `{ timeout }` option (hanging `"Determining your location..."` forever if the prompt hangs), and displays hardcoded static trainer directory entries.

Root Cause:
Raw `getCurrentPosition` bypasses `LocationService` / `useGeolocation` timeout handling, plus prototype mock trainer array left inline.

Affected Files:
- `src/pages/MembershipDetails.tsx` (L9-L35, L175-L210)

Affected Functions/Components:
- `MembershipDetails` geolocation effect, `trainers` list

Expected Behavior:
Geolocation passes `{ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }` (or reuses `useGeolocation`) so timeouts gracefully fall back, and static trainer entries are clearly labeled as sample trainers (or loaded dynamically).

Required Changes:
1. Inspect lines 1–40 and 170–215 of `src/pages/MembershipDetails.tsx`.
2. Reuse `useGeolocation()` or pass `{ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }` to `getCurrentPosition` (with a `mounted` cleanup flag so unmounted state isn't updated).
3. Clearly label the static trainer cards (e.g., `"Sample Certified Trainers"`) so expectations match content.

Important Considerations:
- Fall back cleanly to the default center if permission is denied or times out.

Testing Requirements:
- Mock `getCurrentPosition` timeout error and confirm map still renders with fallback coordinates.
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Location lookup never hangs indefinitely on ignored browser prompts and trainer cards are accurately represented.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-060: `Progress.tsx` Counts `in_progress` and `abandoned` Workout Sessions

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-060

Problem:
`src/pages/Progress.tsx` (L68-L74) queries `workout_sessions` without filtering `status`, so `'in_progress'` or `'abandoned'` sessions created via `WorkoutAPI.start()` are included in daily trends and exercise pie charts.

Root Cause:
Supabase query omits `.or('status.is.null,status.eq.completed')` (and doesn't select `status`).

Affected Files:
- `src/pages/Progress.tsx` (L60-L105)

Affected Functions/Components:
- `Progress` data fetching & aggregation

Expected Behavior:
`Progress.tsx` includes `'completed'` sessions (plus legacy rows where `status` is `null`), matching `get_user_workout_stats` SQL semantics.

Required Changes:
1. Inspect lines 55–115 of `src/pages/Progress.tsx`.
2. Include `status` in `.select(...)`, add `.or('status.is.null,status.eq.completed')` to the Supabase query, and guard client-side aggregation with `if (s.status && s.status !== 'completed') continue`.

Important Considerations:
- Coordinate with `BUG-051` (`Achievements.tsx`) so both analytics pages aggregate identical completed-session sets.

Testing Requirements:
- Add a component test verifying `'in_progress'` and `'abandoned'` sessions are excluded from totals while `'completed'` and `null` sessions render accurately.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Incomplete or abandoned sessions never inflate Progress charts or KPI totals.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-061: `SupplementsProductDetail.tsx` Renders Identical Hardcoded Placeholder Reviews

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-061

Problem:
`src/pages/SupplementsProductDetail.tsx` (L344-L368) maps `[1, 2, 3]` to render three identical `"John D."` placeholder reviews claiming `"Great product for muscle growth and recovery. Mixes well..."` on every product — including Daily Multivitamin capsules!

Root Cause:
Static template loop left inside Customer Reviews section instead of product-specific data.

Affected Files:
- `src/pages/SupplementsProductDetail.tsx` (L340-L372)
- `src/data/supplements.ts` (optional product-specific review summaries)

Affected Functions/Components:
- `SupplementsProductDetail` Customer Reviews section

Expected Behavior:
Customer reviews reflect authentic product-specific attributes (e.g., capsule convenience on Multivitamins, mixability on Whey Protein) with unique names/IDs rather than cloned `"John D."` copy.

Required Changes:
1. Inspect lines 340–375 of `src/pages/SupplementsProductDetail.tsx` and `src/data/supplements.ts`.
2. Add tailored, realistic review arrays per product in `src/data/supplements.ts` (keyed by unique `id`), or render a verified customer rating summary banner without fake cloned reviews.

Important Considerations:
- Keep unique React keys (`key={review.id}`), not index keys (`BUG-127`).

Testing Requirements:
- Check `/supplements/product/1` and `/supplements/product/5` in build/test to verify distinct product-appropriate reviews.
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
No duplicated `"John D."` placeholder testimonials remain on supplement product pages.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-081: `use-mobile.tsx` Initializes State to `undefined`, Causing First-Render Desktop Flash on Mobile

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-081

Problem:
`src/hooks/use-mobile.tsx` (L6) initializes `useState<boolean | undefined>(undefined)` and returns `!!isMobile`, producing `false` on the initial mount frame even when viewport width `< 768px` before `useEffect` fires.

Root Cause:
Deferring initial window width evaluation solely to `useEffect` in a purely client-side SPA.

Affected Files:
- `src/hooks/use-mobile.tsx` (L1-L22)

Affected Functions/Components:
- `useIsMobile`

Expected Behavior:
When `typeof window !== 'undefined'`, `useIsMobile()` initializes synchronously to `window.innerWidth < MOBILE_BREAKPOINT`, eliminating mobile initial-frame layout flicker.

Required Changes:
1. Inspect `src/hooks/use-mobile.tsx` (L1-L25).
2. Change `useState` initializer to:
   `const [isMobile, setIsMobile] = React.useState<boolean>(() => typeof window !== "undefined" ? window.innerWidth < MOBILE_BREAKPOINT : false);`
3. Return `isMobile` cleanly while retaining the `matchMedia` resize listener in `useEffect`.

Important Considerations:
- Guard `typeof window !== "undefined"` safely for Node/Vitest SSR-like imports.

Testing Requirements:
- Unit test `useIsMobile()` in jsdom with `window.innerWidth = 375` asserting `true` on initial render pass.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Mobile viewports return `true` immediately on frame 1 without flashing desktop state.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-082: `useErrorHandler.ts` Uses Array `.includes()` for Single Value Comparison

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-082

Problem:
`src/hooks/useErrorHandler.ts` (L49) evaluates `!['permission'].includes(errorType)` instead of simple strict inequality `errorType !== 'permission'`.

Root Cause:
Redundant single-element array allocation on every error check.

Affected Files:
- `src/hooks/useErrorHandler.ts` (L45-L55)

Affected Functions/Components:
- `handleError`

Expected Behavior:
Uses clean, direct comparison `errorType !== 'permission'`.

Required Changes:
1. Inspect lines 40–60 of `src/hooks/useErrorHandler.ts`.
2. Replace `!['permission'].includes(errorType)` with `errorType !== 'permission'`.

Important Considerations:
- Preserve exact toast/retry behavior.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm test`.

Acceptance Criteria:
No single-element `.includes()` literal check remains in `useErrorHandler.ts`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-089: `cartStorage.ts` `getCart` Filters Invalid Items in Memory Without Persisting Cleanup

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-089

Problem:
In `src/utils/cartStorage.ts` (L62-L73), `getCart()` removes malformed/unknown entries when building the returned cart array, yet never persists the cleaned array back to `localStorage`, leaving corrupted JSON in `"supp_cart"` until the next write.

Root Cause:
Read path sanitizes without triggering cleanup writeback when corrupted items were dropped.

Affected Files:
- `src/utils/cartStorage.ts` (L40-L80)

Affected Functions/Components:
- `getCart`, `sanitizeStoredItems`

Expected Behavior:
When `getCart()` encounters corrupted entries, obsolete product IDs, or merges duplicate IDs, it persists the sanitized array back to `localStorage` automatically.

Required Changes:
1. Inspect `sanitizeStoredItems` and `getCart` in `src/utils/cartStorage.ts`.
2. Track whether any entry was dropped, clamped, or merged during `sanitizeStoredItems`; if mutated, call `saveCart(sanitized)` inside `getCart()`.

Important Considerations:
- Avoid extra storage writes when stored items are already completely valid (`mutated === false`).

Testing Requirements:
- Add a test in `src/utils/__tests__/cartStorage.test.ts` seeding `"supp_cart"` with an invalid ID + valid ID, calling `getCart()`, and asserting `localStorage.getItem('supp_cart')` now holds only the valid item.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
Corrupted `"supp_cart"` entries are self-healed in `localStorage` on first read.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-090: `feedbackUtils.ts` Production Logs & Zero-Rating Truthiness Check

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-090

Problem:
In `src/utils/feedbackUtils.ts` (L38, L67, L104, L112, L119), `getFeedbackStats` filters ratings using truthiness (`f.rating`), excluding valid numeric `0` ratings, and helper commands log unconditionally to console in production builds.

Root Cause:
JS truthiness check on numeric `rating` and unguarded `console.log`/`console.table` calls.

Affected Files:
- `src/utils/feedbackUtils.ts` (L35-L125)

Affected Functions/Components:
- `clearLocalFeedback`, `getFeedbackStats`, `feedbackConsoleCommands`

Expected Behavior:
Rating checks accept any finite number (`typeof f.rating === 'number' && Number.isFinite(f.rating)`), and console diagnostic output runs only in `import.meta.env.DEV`.

Required Changes:
1. Inspect `src/utils/feedbackUtils.ts` lines 30–130.
2. Replace `f.rating` truthiness check on L67 with `typeof f.rating === 'number' && Number.isFinite(f.rating)`.
3. Guard `console.log`/`console.table` calls behind `if (import.meta.env.DEV)`.

Important Considerations:
- Keep global console helpers gated cleanly behind `import.meta.env.DEV`.

Testing Requirements:
- Add a unit test passing a feedback entry with `rating: 0` to `getFeedbackStats` and verifying it's included in average calculation.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`0` ratings calculate accurately and no debug console chatter emits in production.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-092: `performanceUtils.ts` Production Logs & Un-cancellable `debounce`/`throttle`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-092

Problem:
In `src/utils/performanceUtils.ts` (L88-L120, L274-L283), `debounce` and `throttle` wrappers do not expose a `.cancel()` method for unmount cleanup, and `MemoryMonitor` logs unconditionally via `console.log` in production.

Root Cause:
Simple closure helpers without cancellation handle and unguarded console debug logging.

Affected Files:
- `src/utils/performanceUtils.ts` (L85-L125, L270-L290)

Affected Functions/Components:
- `debounce`, `throttle`, `MemoryMonitor`

Expected Behavior:
Returned `debounce`/`throttle` functions attach a `.cancel()` method to clear pending timers safely on React unmount, and `MemoryMonitor` only logs in `import.meta.env.DEV`.

Required Changes:
1. Inspect lines 85–125 and 265–290 of `src/utils/performanceUtils.ts`.
2. Return typed cancellable wrappers (`CancellableFn<T> = ((...args: Parameters<T>) => void) & { cancel: () => void }`) from `debounce` and `throttle` that clear `timeoutId` in `.cancel()`.
3. Wrap `MemoryMonitor` logging in `if (import.meta.env.DEV)`.

Important Considerations:
- Avoid introducing `any` casts when typing generic `debounce`/`throttle`.

Testing Requirements:
- Unit test `debounce(fn, 100)` + `.cancel()` confirming callback never fires after cancellation.
- Run `npm test` and `npm run typecheck`.

Acceptance Criteria:
`debounce` and `throttle` support `.cancel()` cleanly and `MemoryMonitor` stays quiet in production.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-093: `ErrorBoundary.tsx` Fallback Buttons Omit `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-093

Problem:
In `src/components/ErrorBoundary.tsx` (L49, L52), the `"Try Again"` and `"Reload Page"` `<Button>` elements omit `type="button"`.

Root Cause:
Default HTML button type omission.

Affected Files:
- `src/components/ErrorBoundary.tsx` (L45-L60)

Affected Functions/Components:
- `ErrorBoundary.render`

Expected Behavior:
Both recovery buttons explicitly set `type="button"`.

Required Changes:
1. Inspect lines 40–65 of `src/components/ErrorBoundary.tsx`.
2. Add `type="button"` to both `<Button>` elements.

Important Considerations:
- Keep error fallback layout unchanged.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Both `<Button>` elements inside `ErrorBoundary.tsx` explicitly declare `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-094: `FeedbackModal.tsx` Uses Raw `<textarea>` & Lacks Focus Trap / Escape Dismissal

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-094

Problem:
`src/components/FeedbackModal.tsx` (L177) uses a custom un-trapped fixed overlay `<div>` instead of shadcn `<Dialog>` (lacking `Escape` dismissal and keyboard focus trapping) and renders a raw `<textarea>` instead of `@/components/ui/textarea`.

Root Cause:
Hand-rolled modal overlay markup rather than reusing existing accessible Radix UI primitives.

Affected Files:
- `src/components/FeedbackModal.tsx` (L1-L240)

Affected Functions/Components:
- `FeedbackModal`

Expected Behavior:
`FeedbackModal` uses `<Dialog>` / `<DialogContent>` and `<Textarea>` so `Escape` closes the modal, Tab focus stays trapped cleanly inside the dialog, and form inputs share design tokens.

Required Changes:
1. Inspect `src/components/FeedbackModal.tsx` and `@/components/ui/dialog`, `@/components/ui/textarea`.
2. Replace the outer fixed backdrop/card wrapper with `<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>` and `<DialogContent>`.
3. Replace raw `<textarea>` on L177 with `<Textarea>` and add `type="button"` on non-submit action buttons (Keep `type="submit"` on Submit).

Important Considerations:
- Preserve category selection, star rating interactions, Supabase/localStorage submission logic, and `FeedbackButton` trigger props cleanly.

Testing Requirements:
- Test opening FeedbackModal and pressing `Escape` closes cleanly.
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
FeedbackModal provides accessible focus trapping, `Escape` key closing, and consistent `<Textarea>` styling.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-095: `StarRating.tsx` Uses Light-Theme `text-gray-500` Class

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-095

Problem:
`src/components/gym/StarRating.tsx` (L80, L98) applies hardcoded `text-gray-500` classes rather than semantic `text-muted-foreground`.

Root Cause:
Non-semantic light-theme Tailwind utility class.

Affected Files:
- `src/components/gym/StarRating.tsx` (L75-L105)

Affected Functions/Components:
- `StarRating`

Expected Behavior:
Star rating secondary text and empty-star styling use theme-consistent `text-muted-foreground`.

Required Changes:
1. Inspect lines 70–105 of `src/components/gym/StarRating.tsx`.
2. Replace `text-gray-500` on L80 and L98 with `text-muted-foreground`.

Important Considerations:
- Preserve active gold star fill colors (`text-yellow-400` / `fill-yellow-400`).

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
No hardcoded `text-gray-500` remains in `StarRating.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-096: `GymInfoWindow.tsx` Uses Array Index Key & Un-typed Buttons

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-096

Problem:
In `src/components/maps/GymInfoWindow.tsx` (L92, L104, L111), photo items use array index key `key={index}`, and `"See Reviews"` / `"Directions"` `<button>` elements omit `type="button"`.

Root Cause:
Array index key and omitted button `type` attributes.

Affected Files:
- `src/components/maps/GymInfoWindow.tsx` (L88-L120)

Affected Functions/Components:
- `InfoWindowContent`

Expected Behavior:
Photo list uses unique photo URL keys (`key={photo}`) and buttons explicitly specify `type="button"`.

Required Changes:
1. Inspect lines 85–125 of `src/components/maps/GymInfoWindow.tsx`.
2. Replace `key={index}` with `key={photo}` (or `${photo}-${index}` if duplicate URLs are ever possible) and add `type="button"` on L104 and L111.

Important Considerations:
- Keep InfoWindow React 18 root mounting/unmounting untouched.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Photos use non-index keys and InfoWindow buttons specify `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-097: `GymMarker.tsx` Effect Depends on `gym.location` Object Reference

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-097

Problem:
In `src/components/maps/GymMarker.tsx` (L82-L86), `useEffect` lists `[marker, gym.location]` in its dependency array, causing unnecessary `marker.setPosition(...)` calls whenever parent state passes a new `{ lat, lng }` object literal with unchanged coordinates.

Root Cause:
Non-primitive object reference in `useEffect` dependencies.

Affected Files:
- `src/components/maps/GymMarker.tsx` (L75-L92)

Affected Functions/Components:
- `GymMarker`

Expected Behavior:
Position sync effect tracks primitive numeric coordinates `[marker, gym.location.lat, gym.location.lng]`.

Required Changes:
1. Inspect lines 75–95 of `src/components/maps/GymMarker.tsx`.
2. Destructure or read `const { lat, lng } = gym.location;` and depend on `[marker, lat, lng]` in `useEffect`.

Important Considerations:
- Verify zero ESLint `react-hooks/exhaustive-deps` warnings.

Testing Requirements:
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
`marker.setPosition` runs only when `lat` or `lng` coordinates actually change.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-098: `MapErrorBoundary.tsx` Calls Redundant `setState` in `componentDidCatch` & Omits `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-098

Problem:
`src/components/maps/MapErrorBoundary.tsx` (L36-L39, L64) triggers a redundant second render by calling `this.setState(...)` inside `componentDidCatch` after `getDerivedStateFromError` already transitioned state, and its reset `<Button>` omits `type="button"`.

Root Cause:
Legacy React pattern mixing `getDerivedStateFromError` + `setState` in `componentDidCatch` and omitted `type="button"`.

Affected Files:
- `src/components/maps/MapErrorBoundary.tsx` (L25-L70)

Affected Functions/Components:
- `MapErrorBoundary` (`componentDidCatch`, `render`)

Expected Behavior:
`componentDidCatch` logs errors cleanly without calling `this.setState` redundantly (unless actually displaying `errorInfo`!), and reset `<Button>` specifies `type="button"`.

Required Changes:
1. Inspect `src/components/maps/MapErrorBoundary.tsx` (L20-L75).
2. Remove the redundant `this.setState` call on L36-39 if `errorInfo` isn't rendered differently (or render only once), and add `type="button"` on L64.

Important Considerations:
- Guard console error logs cleanly and keep reset handler intact.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
No redundant `setState` occurs inside `componentDidCatch` and fallback button declares `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-099: `MapErrorHandler.tsx` Uses Index Key & Missing `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-099

Problem:
In `src/components/maps/MapErrorHandler.tsx` (L101, L102), the `"Try Again"` button omits `type="button"` and recovery suggestions render with `key={index}`.

Root Cause:
Omitted button `type` and array index key.

Affected Files:
- `src/components/maps/MapErrorHandler.tsx` (L95-L115)

Affected Functions/Components:
- `MapErrorHandler`

Expected Behavior:
Add `type="button"` and key suggestions stably via `key={suggestion}`.

Required Changes:
1. Inspect lines 90–120 of `src/components/maps/MapErrorHandler.tsx`.
2. Add `type="button"` on `"Try Again"` and use `key={suggestion}` in the `<li>` list.

Important Considerations:
- Ensure all suggestion strings are distinct; prefix if needed.

Testing Requirements:
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
Explicit `type="button"` and non-index key used in `MapErrorHandler.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-100: `MapWrapper.tsx` Reload Button Omits `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-100

Problem:
In `src/components/maps/MapWrapper.tsx` (L38), the `"Reload Page"` `<Button>` inside failure state rendering omits `type="button"`.

Root Cause:
Default HTML button `type` omission.

Affected Files:
- `src/components/maps/MapWrapper.tsx` (L30-L45)

Affected Functions/Components:
- `MapWrapper` failure fallback

Expected Behavior:
`<Button type="button" ...>` explicitly marks non-submit behavior.

Required Changes:
1. Inspect lines 25–50 of `src/components/maps/MapWrapper.tsx`.
2. Add `type="button"` to the `"Reload Page"` button on L38.

Important Considerations:
- Keep reload action identical.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Reload `<Button>` explicitly declares `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-101: `CategoryFilter.tsx` Filter Buttons Omit `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-101

Problem:
In `src/components/supplements/CategoryFilter.tsx` (L24), category selection `<Button>` items omit `type="button"`.

Root Cause:
Omitted `type="button"` attribute.

Affected Files:
- `src/components/supplements/CategoryFilter.tsx` (L15-L35)

Affected Functions/Components:
- `CategoryFilter`

Expected Behavior:
Every category filter `<Button>` explicitly specifies `type="button"`.

Required Changes:
1. Inspect `src/components/supplements/CategoryFilter.tsx`.
2. Add `type="button"` to the mapped `<Button>` element on L24.

Important Considerations:
- Check any sibling buttons in `CategoryFilter.tsx` for consistency.

Testing Requirements:
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
Filter buttons explicitly use `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-102: `ProductCard.tsx` Uses Array Index Key on Star List

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-102

Problem:
In `src/components/supplements/ProductCard.tsx` (L78), the 5-star rating loop uses a bare index key (`key={i}`).

Root Cause:
Index key shorthand on mapped star array.

Affected Files:
- `src/components/supplements/ProductCard.tsx` (L70-L88)

Affected Functions/Components:
- `ProductCard`

Expected Behavior:
Uses a descriptive scoped key such as `key={`${product.id}-star-${i}`}`.

Required Changes:
1. Inspect lines 70–90 of `src/components/supplements/ProductCard.tsx`.
2. Replace `key={i}` with `key={`${product.id}-star-${i}`}`.

Important Considerations:
- Check any benefit/tag maps in `ProductCard.tsx` for semantic keys too.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
No bare array index key remains on `ProductCard.tsx` star rating rendering.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-103: `SupplementsShoppingCart.tsx` Checkout Button Omits `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-103

Problem:
In `src/components/supplements/SupplementsShoppingCart.tsx` (L152), the `"Checkout"` `<Button>` (and any adjacent action buttons without `type`) omits `type="button"`.

Root Cause:
Omitted button `type` prop.

Affected Files:
- `src/components/supplements/SupplementsShoppingCart.tsx` (L100-L165)

Affected Functions/Components:
- `SupplementsShoppingCart`

Expected Behavior:
All non-submit `<Button>` controls inside the cart sheet explicitly declare `type="button"`.

Required Changes:
1. Inspect `src/components/supplements/SupplementsShoppingCart.tsx`.
2. Add `type="button"` to `"Checkout"` on L152 and any sibling trigger/quantity/remove buttons lacking explicit `type`.

Important Considerations:
- Keep Sheet trigger and quantity controls working identically.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
All action buttons in `SupplementsShoppingCart.tsx` declare `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-104: `ConcurrentWebcamFeed.tsx` Production Logs & Missing `type="button"` / `aria-label`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-104

Problem:
`src/components/poseMatch/ConcurrentWebcamFeed.tsx` (L45, L328, L372, L467, L479) emits production `console.log` statements on L45 and L328, omits `type="button"` on interactive overlay `<button>` elements (L372, L467, L479), and leaves the icon-only metrics toggle button on L467 without an `aria-label`.

Root Cause:
Unconditional debug logs and omitted HTML accessibility attributes on native `<button>` controls.

Affected Files:
- `src/components/poseMatch/ConcurrentWebcamFeed.tsx` (L40-L55, L320-L380, L460-L488)

Affected Functions/Components:
- `ConcurrentWebcamFeed`

Expected Behavior:
Debug logs only run in `import.meta.env.DEV`, every `<button>` specifies `type="button"`, and icon-only controls expose clear `aria-label` text.

Required Changes:
1. Inspect lines 40–55 and 320–490 of `src/components/poseMatch/ConcurrentWebcamFeed.tsx`.
2. Guard `console.log` calls at L45 and L328 with `if (import.meta.env.DEV)` (or remove).
3. Add `type="button"` on L372, L467, and L479, and add `aria-label="Toggle advanced pose metrics"` on L467.

Important Considerations:
- Preserve webcam setup/cleanup and canvas drawing hooks intact.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
No unguarded `console.log` calls remain and overlay buttons have accessible names and explicit `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-105: `EnhancedOutputSystem.tsx` Missing `type="button"`, `aria-label` & Index Key

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-105

Problem:
In `src/components/poseMatch/EnhancedOutputSystem.tsx` (L225, L237, L249, L376, L398), action/toggle buttons omit `type="button"` and descriptive `aria-label` props, and L398 maps feedback items using `key={index}`.

Root Cause:
Omitted button semantics/labels and positional array index key.

Affected Files:
- `src/components/poseMatch/EnhancedOutputSystem.tsx` (L220-L260, L370-L410)

Affected Functions/Components:
- `EnhancedOutputSystem`

Expected Behavior:
Buttons specify `type="button"` and clear `aria-label` text where icon-only, and mapped lists key by stable identifiers (`jointName` / feedback string).

Required Changes:
1. Inspect lines 215–265 and 365–410 of `src/components/poseMatch/EnhancedOutputSystem.tsx`.
2. Add `type="button"` and appropriate `aria-label` on buttons at L225, L237, L249, and L376.
3. Replace `key={index}` on L398 with a unique string key.

Important Considerations:
- Check for duplicate string items in L398 and prefix if necessary (`${item}-${i}` only when items can repeat; prefer domain ID).

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
`EnhancedOutputSystem.tsx` uses explicit `type="button"`, accessible labels, and non-bare-index keys.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-107: `MetricsPanel.tsx` Uses Array Index Key on Feedback List

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-107

Problem:
In `src/components/poseMatch/MetricsPanel.tsx` (L61), mapped region metric/feedback rows use positional array index `key={i}`.

Root Cause:
Positional index key in `.map()`.

Affected Files:
- `src/components/poseMatch/MetricsPanel.tsx` (L50-L75)

Affected Functions/Components:
- `MetricsPanel`

Expected Behavior:
Mapped elements use a domain-unique key such as `key={metric.label}` or `key={region}`.

Required Changes:
1. Inspect lines 45–80 of `src/components/poseMatch/MetricsPanel.tsx`.
2. Replace `key={i}` at L61 with a unique key derived from the item (`item.label` / `region`).

Important Considerations:
- Keep rendered layout and progress bar styles identical.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
No positional `key={i}` remains in `MetricsPanel.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."


## BUG-108: `TrainerImageUpload.tsx` Upload Button Omits `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-108

Problem:
In `src/components/poseMatch/TrainerImageUpload.tsx` (L74), the `"Choose Image"` `<button>` omits `type="button"`.

Root Cause:
Default HTML button type omission.

Affected Files:
- `src/components/poseMatch/TrainerImageUpload.tsx` (L68-L85)

Affected Functions/Components:
- `TrainerImageUpload`

Expected Behavior:
Upload trigger button explicitly sets `type="button"` so it can never accidentally submit a parent form.

Required Changes:
1. Inspect lines 65–88 of `src/components/poseMatch/TrainerImageUpload.tsx`.
2. Add `type="button"` on L74 (and verify any Clear/Remove button also specifies `type="button"`).

Important Considerations:
- Keep hidden `<input type="file">` click forwarding unchanged.

Testing Requirements:
- Run `npm run typecheck` and `npm run lint`.

Acceptance Criteria:
Interactive buttons in `TrainerImageUpload.tsx` declare `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-109: `VideoSkeletonOverlay.tsx` Uses Array Index Keys on Bones & Keypoints

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-109

Problem:
In `src/components/poseMatch/VideoSkeletonOverlay.tsx` (L42, L61), mapped SVG bones and keypoints use `key={`connection-${idx}`}` and `key={`keypoint-${idx}`}` instead of bone endpoint pairs and keypoint names/indices.

Root Cause:
Positional index keys instead of structural bone pair / landmark identity keys.

Affected Files:
- `src/components/poseMatch/VideoSkeletonOverlay.tsx` (L30-L70)

Affected Functions/Components:
- `VideoSkeletonOverlay`

Expected Behavior:
Bones key by `${startIdx}-${endIdx}` and keypoints key by `kp.name ?? `kp-${idx}`` cleanly.

Required Changes:
1. Inspect lines 25–75 of `src/components/poseMatch/VideoSkeletonOverlay.tsx`.
2. Replace `connection-${idx}` with `${startIdx}-${endIdx}` and `keypoint-${idx}` with `kp.name ?? `landmark-${idx}``.

Important Considerations:
- Verify all SVG bone/circle rendering geometry remains completely identical.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
SVG overlay elements use domain-meaningful bone/landmark keys.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-110: `YouTubePlayer.tsx` (`poseMatch`) Unlabeled URL Input & Un-typed Buttons

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-110

Problem:
In `src/components/poseMatch/YouTubePlayer.tsx` (L139, L191, L210), the YouTube URL `<input>` omits `aria-label` (or linked `<label>`), and the capture/example buttons omit `type="button"`.

Root Cause:
Missing HTML accessibility and button type attributes.

Affected Files:
- `src/components/poseMatch/YouTubePlayer.tsx` (L130-L220)

Affected Functions/Components:
- `YouTubePlayer`

Expected Behavior:
URL input has `aria-label="YouTube video URL"` and all non-submit buttons explicitly set `type="button"`.

Required Changes:
1. Inspect lines 125–225 of `src/components/poseMatch/YouTubePlayer.tsx`.
2. Add `aria-label="YouTube video URL"` on the text `<input>` (keep Load button `type="submit"` if inside `<form>`, and add `type="button"` on non-submit capture/preset buttons on L191/L210).

Important Considerations:
- Verify Enter-to-load form submission continues working seamlessly if wrapped in `<form>`.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
All inputs have accessible names and non-submit buttons declare `type="button"` in `YouTubePlayer.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-111: Seven `react-refresh/only-export-components` Warnings in `src/components/ui/*`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-111

Problem:
`eslint .` produces 7 remaining warnings (`react-refresh/only-export-components`), all inside `src/components/ui/{badge,button,form,navigation-menu,sidebar,sonner,toggle}.tsx`, because each co-exports variant/hook helpers alongside React components.

Root Cause:
Stock shadcn/ui file organization mixes CVA variant factories / custom hooks with UI components under Vite's `react-refresh` ESLint rule.

Affected Files:
- `src/components/ui/badge.tsx` (L29)
- `src/components/ui/button.tsx` (L47)
- `src/components/ui/form.tsx` (L129)
- `src/components/ui/navigation-menu.tsx` (L111)
- `src/components/ui/sidebar.tsx` (L636)
- `src/components/ui/sonner.tsx` (L27)
- `src/components/ui/toggle.tsx` (L37)
- Or `eslint.config.js` scoped override for `src/components/ui/**`

Affected Functions/Components:
- `badgeVariants`, `buttonVariants`, `useFormField`, `navigationMenuTriggerStyle`, `useSidebar`, `toast`, `toggleVariants`

Expected Behavior:
`npm run lint` exits `0` with `0 errors` and `0 warnings`.

Required Changes:
1. Either extract non-component exports (`buttonVariants`, `badgeVariants`, `toggleVariants`, `useSidebar`, `useFormField`, `navigationMenuTriggerStyle`, `toast`) into companion `.ts` modules while re-exporting cleanly (note: re-exporting from `.tsx` still triggers `react-refresh`), OR add a targeted ESLint config override disabling `react-refresh/only-export-components` solely on `src/components/ui/**`.
2. Update any broken internal imports if extracting helpers.

Important Considerations:
- Moving `buttonVariants` or `useSidebar` to separate files requires updating imports across `src/` if callers import from `@/components/ui/button`. A scoped `src/components/ui/**` ESLint rule override or `vite` HMR-safe split must leave all imports working cleanly.

Testing Requirements:
- Run `npm run lint`, `npm run typecheck`, and `npm run build` and verify 0 errors and 0 warnings.

Acceptance Criteria:
`npm run lint` finishes cleanly with 0 errors and 0 warnings across the repository.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-112: `InputOTPSlot` Reads `inputOTPContext.slots[index]` Without Undefined Guard

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-112

Problem:
In `src/components/ui/input-otp.tsx` (L29), `InputOTPSlot` destructures `{ char, hasFakeCaret, isActive } = inputOTPContext.slots[index]` directly without guarding out-of-bounds `index`, throwing `TypeError: Cannot destructure property 'char' of 'undefined'`.

Root Cause:
Unchecked index lookup into `inputOTPContext.slots`.

Affected Files:
- `src/components/ui/input-otp.tsx` (L20-L42)

Affected Functions/Components:
- `InputOTPSlot`

Expected Behavior:
If `index` exceeds available slots or `inputOTPContext.slots[index]` is undefined, `InputOTPSlot` degrades gracefully (`const slot = inputOTPContext.slots[index]; if (!slot) return null;` or safe defaults) without throwing.

Required Changes:
1. Inspect lines 20–45 of `src/components/ui/input-otp.tsx`.
2. Read `const slot = inputOTPContext?.slots?.[index];` and destructure with safe defaults (`const { char = "", hasFakeCaret = false, isActive = false } = slot ?? {};` or return `null`).

Important Considerations:
- Keep `strictNullChecks: true` cleanly satisfied.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
`InputOTPSlot` never throws `TypeError` on missing context or out-of-bounds `index`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-113: `SidebarProvider` Sets Persistence Cookie Without `SameSite=Lax`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-113

Problem:
In `src/components/ui/sidebar.tsx` (L68), `SidebarProvider` persists state via `document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`` without appending `; SameSite=Lax`.

Root Cause:
Stock shadcn cookie writer omitted `SameSite` attribute.

Affected Files:
- `src/components/ui/sidebar.tsx` (L60-L78)

Affected Functions/Components:
- `SidebarProvider` (`setOpen`)

Expected Behavior:
UI persistence cookie explicitly declares `; SameSite=Lax` (plus `; Secure` when `location.protocol === 'https:'` if appropriate).

Required Changes:
1. Inspect lines 60–80 of `src/components/ui/sidebar.tsx`.
2. Append `; SameSite=Lax` to the cookie string written on L68.

Important Considerations:
- Preserve exact `SIDEBAR_COOKIE_NAME` and `max-age` semantics.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
`SidebarProvider` writes cookie strings with explicit `; SameSite=Lax`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-114: `sonner.tsx` Calls `useTheme()` Without `ThemeProvider`, Defaulting to `'system'`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-114

Problem:
In `src/components/ui/sonner.tsx` (L7), `Toaster` reads `const { theme = "system" } = useTheme()` from `next-themes`, yet no `<ThemeProvider>` wraps `App.tsx`, causing OS light-theme users to see bright white `"system"` toasts over a dark UI!

Root Cause:
Calling `next-themes`'s `useTheme()` without an ancestor `<ThemeProvider>` inside a fixed-dark SPA.

Affected Files:
- `src/components/ui/sonner.tsx` (L1-L27)

Affected Functions/Components:
- `Toaster`

Expected Behavior:
Sonner toasts consistently match the app's dark theme (`theme="dark"`), regardless of host OS color preference.

Required Changes:
1. Inspect `src/components/ui/sonner.tsx` (L1-L27) and `src/App.tsx`.
2. Set `theme="dark"` cleanly on `<Sonner>` (and remove unused `useTheme` import from `next-themes` if no `ThemeProvider` is used, or mount `<ThemeProvider defaultTheme="dark" forcedTheme="dark">` in `App.tsx`).

Important Considerations:
- Coordinate with `BUG-011` (`<html class="dark">`).

Testing Requirements:
- Inspect rendered `<Sonner>` props / DOM `data-theme="dark"` and run `npm run build`.

Acceptance Criteria:
Sonner toast notifications render consistently in dark mode across all OS theme settings.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-115: `Achievements.tsx` Un-typed Button & Array Index Keys

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-115

Problem:
In `src/pages/Achievements.tsx` (L160, L215, L236), an interactive `<Button>` omits `type="button"` (L160), and mapped achievement/list items use positional index keys (`key={i}` / `idx`) on L215 and L236.

Root Cause:
Omitted `type="button"` and array index keys.

Affected Files:
- `src/pages/Achievements.tsx` (L155-L245)

Affected Functions/Components:
- `Achievements`

Expected Behavior:
Every non-submit button specifies `type="button"` and lists use stable entity IDs (`key={badge.id}` / `key={workout.id}`).

Required Changes:
1. Inspect lines 150–250 of `src/pages/Achievements.tsx`.
2. Add `type="button"` to `<Button>` on L160 (and any adjacent non-submit buttons).
3. Replace index keys on L215 and L236 with domain-unique keys.

Important Considerations:
- Verify no duplicate keys appear if workout exercises repeat cleanly (use `session.id` or unique day key).

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
No implicit-submit buttons or positional index keys remain in `Achievements.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-116: `BMI.tsx` Header Navigation Buttons Omit `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-116

Problem:
In `src/pages/BMI.tsx` (L32-L33), the Progress and Achievements `<Button>` header navigation controls omit `type="button"`.

Root Cause:
Default button type omission.

Affected Files:
- `src/pages/BMI.tsx` (L25-L42)

Affected Functions/Components:
- `BMI`

Expected Behavior:
All navigation `<Button>` elements explicitly set `type="button"`.

Required Changes:
1. Inspect lines 20–45 of `src/pages/BMI.tsx`.
2. Add `type="button"` to all header navigation `<Button>` instances (including Back button).

Important Considerations:
- Combine cleanly with `BUG-053` mobile header layout fix if touching `BMI.tsx`.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Header buttons in `BMI.tsx` explicitly set `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-117: `Checkout.tsx` Misleading `"Payment failed"` Error Copy & Un-typed Buttons

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-117

Problem:
In `src/pages/Checkout.tsx` (L198, L210, L223), the catch block displays `"Payment failed. Please try again."` even though `create_supplement_order` places the order directly without a payment processor, and `"Back to Store"` / `"Browse Supplements"` `<Button>` controls omit `type="button"`.

Root Cause:
Misleading prototype error copy and omitted button type props.

Affected Files:
- `src/pages/Checkout.tsx` (L190-L235)

Affected Functions/Components:
- `Checkout`

Expected Behavior:
Error toast accurately says `"Failed to place order. Please try again."` (or surfaces specific order validation errors cleanly) and navigation buttons declare `type="button"`.

Required Changes:
1. Inspect lines 185–240 of `src/pages/Checkout.tsx`.
2. Update catch toast text on L198 to `"Failed to place order. Please try again."` (keeping server message suffix if useful).
3. Add `type="button"` to navigation `<Button>` elements on L210 and L223 (while keeping the checkout submit button `type="submit"`).

Important Considerations:
- Ensure failed RPC calls preserve user's cart (`clearCart` runs only after RPC success).

Testing Requirements:
- Verify updated copy and `npm run typecheck` / `npm test` / `npm run build`.

Acceptance Criteria:
Checkout displays accurate order-placement error wording and explicit `type="button"` on non-submit buttons.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-118: `Dashboard.tsx` Header & Card Action Buttons Omit `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-118

Problem:
In `src/pages/Dashboard.tsx` (L183-L189, L252), the Progress, Achievements, Sign Out, and exercise Start `<Button>` elements omit `type="button"`.

Root Cause:
Omitted `type="button"` attribute on interactive buttons.

Affected Files:
- `src/pages/Dashboard.tsx` (L175-L265)

Affected Functions/Components:
- `Dashboard`

Expected Behavior:
All non-form `<Button>` controls explicitly declare `type="button"`.

Required Changes:
1. Inspect lines 175–270 of `src/pages/Dashboard.tsx`.
2. Add `type="button"` to header navigation buttons (L183–189) and mapped exercise `"Start"` buttons (L252).

Important Considerations:
- Combine cleanly with `BUG-054` if adding Gym Locator navigation in the same header.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Every `<Button>` in `Dashboard.tsx` has an explicit `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-119: `ExerciseFormAccuracy.tsx` Feedback List Uses Array Index Key

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-119

Problem:
In `src/pages/ExerciseFormAccuracy.tsx` (L524), the form issues/tips feedback list renders with positional `key={idx}`.

Root Cause:
Array index used as React key.

Affected Files:
- `src/pages/ExerciseFormAccuracy.tsx` (L515-L535)

Affected Functions/Components:
- `ExerciseFormAccuracy` issues list

Expected Behavior:
Feedback items key by issue string (`key={issue}`) cleanly.

Required Changes:
1. Inspect lines 515–540 of `src/pages/ExerciseFormAccuracy.tsx`.
2. Deduplicate or ensure unique `issues` strings and replace `key={idx}` with `key={issue}`.

Important Considerations:
- Guarantee `issues` contains unique strings so `key={issue}` never produces duplicate-key warnings.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
No positional `key={idx}` remains on `ExerciseFormAccuracy.tsx` feedback rendering.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-120: `GymLocator.tsx` Un-typed Buttons & Array Index Keys

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-120

Problem:
In `src/pages/GymLocator.tsx` (L181, L185, L189, L228, L296, L305, L330, L346), control/dialog `<Button>` elements omit `type="button"`, and opening hours / reviews lists use `key={idx}` / `key={index}`.

Root Cause:
Omitted `type="button"` attributes and positional array index keys.

Affected Files:
- `src/pages/GymLocator.tsx` (L175-L355)

Affected Functions/Components:
- `GymLocator`

Expected Behavior:
All non-submit `<Button>` controls declare `type="button"`, opening hours key by weekday line (`key={line}`), and reviews key by unique review signature (`key={`${review.author}-${review.relativeTime}-${review.rating}`}`).

Required Changes:
1. Inspect lines 170–360 of `src/pages/GymLocator.tsx`.
2. Add `type="button"` to all non-submit buttons (keep Search form submit `type="submit"` if inside a `<form>`).
3. Replace index keys on opening hours and reviews lists with stable string keys.

Important Considerations:
- Verify two reviews by the same author still produce distinct keys (append index suffix to composite signature only if needed).

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
All buttons and list maps in `GymLocator.tsx` follow semantic HTML and stable React key rules.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-121: `Index.tsx` Un-typed Buttons & Array Index Keys

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-121

Problem:
In `src/pages/Index.tsx` (L85, L92, L136, L144, L172, L241, L277), header and hero CTA `<Button>` controls omit `type="button"` and mapped feature/step cards use `key={index}`.

Root Cause:
Starter landing markup omitted explicit button types and used positional array index keys.

Affected Files:
- `src/pages/Index.tsx` (L80-L291)

Affected Functions/Components:
- `Index`

Expected Behavior:
All action `<Button>` elements specify `type="button"` and feature/step cards use unique `title`/`name` keys (`key={feature.title}`).

Required Changes:
1. Inspect `src/pages/Index.tsx` lines 75–291.
2. Add `type="button"` to non-submit `<Button>` elements and replace `key={index}` with `feature.title` / `step.title`.

Important Considerations:
- Coordinate cleanly with `BUG-057` when adding `/gym-locator` entry card/link.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
`Index.tsx` uses explicit `type="button"` and domain-unique keys throughout.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-122: `Membership.tsx` Back/Action Button Omits `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-122

Problem:
In `src/pages/Membership.tsx` (L101), `<Button>` omits `type="button"` (plus check sibling buttons in `Membership.tsx`).

Root Cause:
Omitted button `type` prop.

Affected Files:
- `src/pages/Membership.tsx` (L85-L120)

Affected Functions/Components:
- `Membership`

Expected Behavior:
All non-submit `<Button>` controls explicitly specify `type="button"`.

Required Changes:
1. Inspect `src/pages/Membership.tsx` for all `<Button>` and `<button>` elements.
2. Add `type="button"` on L101 and any sibling non-submit buttons.

Important Considerations:
- Keep navigation/dialog triggers unchanged.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
No implicit-submit action buttons remain in `Membership.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-123: `MembershipDetails.tsx` Buttons Omit `type="button"`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-123

Problem:
In `src/pages/MembershipDetails.tsx` (L278, L300), `"Full Map View"` and `"Open Gym Locator"` `<Button>` controls omit `type="button"`.

Root Cause:
Omitted `type="button"` prop.

Affected Files:
- `src/pages/MembershipDetails.tsx` (L270-L315)

Affected Functions/Components:
- `MembershipDetails`

Expected Behavior:
Non-submit `<Button>` elements explicitly declare `type="button"`.

Required Changes:
1. Inspect `src/pages/MembershipDetails.tsx` lines 200–320 for all `<Button>` tags.
2. Add `type="button"` to L278, L300, and any other non-submit buttons.

Important Considerations:
- Coordinate cleanly with `BUG-058` geolocation timeout fix if editing the same file.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Buttons in `MembershipDetails.tsx` declare `type="button"`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-124: `PoseMatch.tsx` Production Console Logs & Index Key

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-124

Problem:
In `src/pages/PoseMatch.tsx` (L121, L211, L547), two unguarded `console.log` calls run in production builds (L121, L211), and a mapped list at L547 uses an array index key.

Root Cause:
Debug console logs and positional array key left in page JSX.

Affected Files:
- `src/pages/PoseMatch.tsx` (L115-L130, L205-L220, L540-L555)

Affected Functions/Components:
- `PoseMatch`

Expected Behavior:
Debug `console.log` statements run only when `import.meta.env.DEV` is true (or are removed), and L547 uses a domain-stable key.

Required Changes:
1. Inspect lines 115–135, 200–225, and 535–560 of `src/pages/PoseMatch.tsx`.
2. Wrap `console.log` calls with `if (import.meta.env.DEV)` (or delete verbose frame logs).
3. Replace index key at L547 with a stable identifier key.

Important Considerations:
- Coordinate with `BUG-006`, `BUG-007`, and `BUG-059` when touching `PoseMatch.tsx`.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
Zero unguarded `console.log` statements or index keys remain in `PoseMatch.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-125: `Progress.tsx` Un-typed Buttons & Index Key on Exercise List

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-125

Problem:
In `src/pages/Progress.tsx` (L126, L146, L179), navigation `<Button>` elements omit `type="button"` (L126, L146), and the exercise distribution list uses a positional index key (L179).

Root Cause:
Omitted `type="button"` attribute and index key.

Affected Files:
- `src/pages/Progress.tsx` (L120-L190)

Affected Functions/Components:
- `Progress`

Expected Behavior:
Buttons declare `type="button"` and exercise legend rows key by `entry.name`.

Required Changes:
1. Inspect lines 120–195 of `src/pages/Progress.tsx`.
2. Add `type="button"` to navigation `<Button>` elements on L126 and L146.
3. Replace index key on L179 with `key={d.name}` (ensuring normalized names are unique per pie slice).

Important Considerations:
- Combine cleanly with `BUG-060` when editing `Progress.tsx`.

Testing Requirements:
- Run `npm run typecheck` and `npm run build`.

Acceptance Criteria:
Navigation buttons specify `type="button"` and exercise slices key by `name` in `Progress.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-126: `Supplements.tsx` Shipping Copy (`"over $50"` vs `$50+`), Missing Search `aria-label` & Un-synced Cross-Tab Cart

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-126

Problem:
In `src/pages/Supplements.tsx` (L159, L173, L185, L214), banner copy states `"Free shipping on orders over $50!"` even though threshold is `>= $50` (`$50+`), the search `<Input>` lacks `aria-label`, `"Shop Now"` / `"Filters"` buttons omit `type="button"`, and `cartItems` does not listen to `window` `'storage'` events from other open browser tabs.

Root Cause:
Copy not updated after fixing `>= 50` shipping math, missing `aria-label`/`type="button"`, and missing cross-tab `'storage'` listener.

Affected Files:
- `src/pages/Supplements.tsx` (L150-L225)

Affected Functions/Components:
- `Supplements`

Expected Behavior:
Copy reads `"Free shipping on orders $50+!"`, search input includes `aria-label="Search supplements"`, interactive buttons declare `type="button"`, and a `'storage'` event listener syncs `"supp_cart"` updates from other tabs.

Required Changes:
1. Inspect `src/pages/Supplements.tsx` and `src/utils/cartStorage.ts` (`CART_STORAGE_KEY`).
2. Update L173 banner copy to `"Free shipping on orders $50+!"`.
3. Add `aria-label="Search supplements"` on search `<Input>` and `type="button"` on non-submit buttons (L159, L185, L214).
4. Add a `useEffect` listening to `window.addEventListener('storage', ...)` when `e.key === CART_STORAGE_KEY` (or `null`) to call `setCartItems(getCart())`, cleaning up on unmount.

Important Considerations:
- Guard against infinite write loops (only call `setCartItems`, never re-write `saveCart` inside the `'storage'` handler).

Testing Requirements:
- Add a test firing `new StorageEvent('storage', { key: 'supp_cart' })` and confirming cart badge updates.
- Run `npm test`, `npm run typecheck`, and `npm run build`.

Acceptance Criteria:
Shipping copy matches `$50+` math, controls are accessible, and cart syncs across browser tabs.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-127: `SupplementsProductDetail.tsx` Copy (`"over $50"`), Index Keys & Un-typed Buttons

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-127

Problem:
In `src/pages/SupplementsProductDetail.tsx` (L142, L146, L157, L194, L251, L259, L270, L283, L316, L352), shipping text states `"over $50"` instead of `"$50+"`, mapped lists use bare index keys (L194, L316, L352), and action/quantity/navigation buttons omit `type="button"`.

Root Cause:
Copy drift from PR 6 threshold change and omitted `type="button"` / semantic keys.

Affected Files:
- `src/pages/SupplementsProductDetail.tsx` (L140-L360)

Affected Functions/Components:
- `SupplementsProductDetail`

Expected Behavior:
Shipping copy says `"$50+"` (matching `>= 50` math), every non-submit `<Button>` sets `type="button"`, and lists use stable keys (`key={benefit}`, `key={review.id}`, `key={`${product.id}-star-${i}`}`).

Required Changes:
1. Inspect lines 135–365 of `src/pages/SupplementsProductDetail.tsx`.
2. Update L283 copy from `"over $50"` to `"$50+"`.
3. Add `type="button"` to Back, Cart, `-`, `+`, `Add to Cart`, and tab/action `<Button>` controls.
4. Replace bare index keys with domain-unique keys (`BUG-061` + star keys).

Important Considerations:
- Coordinate with `BUG-061` when updating the Customer Reviews section.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, and `npm run build`.

Acceptance Criteria:
No `"over $50"` copy mismatch, bare index keys, or implicit-submit buttons remain in `SupplementsProductDetail.tsx`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-128: `Workout.tsx` Buttons Omit `type="button"` & Guide Lists Use Index Keys

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-128

Problem:
In `src/pages/Workout.tsx` (L906, L922, L937, L965, L1005, L1091, L1106, L1116, L1128, L1298, L1316, L1366), interactive `<Button>` controls omit `type="button"`, and form issue/suggestion/guide lists use `key={idx}`.

Root Cause:
Omitted button `type` attributes and positional array index keys.

Affected Files:
- `src/pages/Workout.tsx` (L900-L1375)

Affected Functions/Components:
- `Workout` controls, issue/suggestion badges, and form guide dialog lists

Expected Behavior:
Every non-submit `<Button>` in `Workout.tsx` explicitly specifies `type="button"`, and mapped issues/suggestions/guide bullets use descriptive unique string keys (`key={issue}`, `key={tip}`).

Required Changes:
1. Inspect lines 900–1380 of `src/pages/Workout.tsx`.
2. Add `type="button"` to all non-submit `<Button>` elements across the header, camera controls, voice mute controls, and tutorial modal.
3. Replace `key={idx}` on unique issues, suggestions, and form tips with `key={item}` (deduplicating strings beforehand if needed).

Important Considerations:
- Ensure zero duplicate React keys when `issues` or `suggestions` come from `poseEngine` / `exerciseAngles`.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

Acceptance Criteria:
Every `<Button>` in `Workout.tsx` sets `type="button"` and lists avoid bare index keys.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."


---

# PART 7: Configs, CI/CD, Hygiene & Expanded Regression Tests

**Execution Order Rationale:** Once runtime, database, and UI defects are closed, Part 7 hardens repository metadata (`BUG-071`), TypeScript/ESLint configs (`BUG-072`, `BUG-073`), least-privilege GitHub Actions permissions (`BUG-074`), project documentation/branding (`BUG-075`, `BUG-076`), CSS/Motion UX polish (`BUG-077`, `BUG-078`), and remaining Vitest coverage & isolation cleanup (`BUG-129`, `BUG-130`).

## BUG-071: `package.json` Retains Default Template `name` and `version`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-071

Problem:
`package.json` (L2, L4) still keeps starter boilerplate `"name": "vite_react_shadcn_ts"` and `"version": "0.0.0"`.

Root Cause:
Initial Lovable/Vite template fields were never updated to the project's actual package metadata.

Affected Files:
- `package.json` (L1-L10)

Affected Functions/Components:
- Package manifest `name`, `version`

Expected Behavior:
Package manifest cleanly identifies `"name": "ai-trainer"` and a semantic release version such as `"1.0.0"`.

Required Changes:
1. Inspect lines 1–15 of `package.json`.
2. Update `"name"` to `"ai-trainer"` and `"version"` to `"1.0.0"`.

Important Considerations:
- Do not modify `scripts`, `dependencies`, or `devDependencies`.
- Keep `package-lock.json` consistent if running `npm install` or skip modifying lockfile unnecessarily unless metadata sync is desired.

Testing Requirements:
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

Acceptance Criteria:
`package.json` reflects `"ai-trainer"` metadata without breaking builds or tests.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-072: `tsconfig.node.json` Disables `noUnusedLocals`/`noUnusedParameters` & Excludes `scripts/`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-072

Problem:
`tsconfig.node.json` (L17-L18) sets `"noUnusedLocals": false` and `"noUnusedParameters": false`, allowing dead imports or unused parameters in `vite.config.ts` to slip past `tsc -b`.

Root Cause:
Permissive starter compiler flags in `tsconfig.node.json`.

Affected Files:
- `tsconfig.node.json` (L15-L24)

Affected Functions/Components:
- Node build TypeScript configuration

Expected Behavior:
Node config files (`vite.config.ts`) enforce `"noUnusedLocals": true` and `"noUnusedParameters": true`.

Required Changes:
1. Inspect `tsconfig.node.json` and `vite.config.ts`.
2. Set `"noUnusedLocals": true` and `"noUnusedParameters": true` in `tsconfig.node.json`.
3. Fix any unused variable/parameter flagged in `vite.config.ts` (if any).

Important Considerations:
- Keep `"include": ["vite.config.ts"]` aligned unless converting `.mjs` scripts intentionally.

Testing Requirements:
- Run `npm run typecheck` (`tsc -b --noEmit`) and `npm run build`.

Acceptance Criteria:
`tsconfig.node.json` enforces unused-local and unused-parameter checks with zero errors.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-073: `eslint.config.js` Does Not Explicitly Ignore `public/wasm`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-073

Problem:
`eslint.config.js` (L8) configures `ignores: ["dist"]` without including `"public/wasm"`, relying solely on `files: ["**/*.{ts,tsx}"]` to skip generated MediaPipe WASM JS binaries.

Root Cause:
`public/wasm` copy script was added without adding `"public/wasm"` to ESLint `ignores`.

Affected Files:
- `eslint.config.js` (L6-L14)

Affected Functions/Components:
- ESLint flat config `ignores`

Expected Behavior:
Generated artifact directory `public/wasm` is explicitly excluded alongside `dist`.

Required Changes:
1. Inspect `eslint.config.js` lines 1–30.
2. Update `ignores: ["dist", "public/wasm"]`.

Important Considerations:
- Do not relax existing rules over `src/` files.

Testing Requirements:
- Run `npm run lint`.

Acceptance Criteria:
`eslint.config.js` explicitly ignores both `dist` and `public/wasm`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-074: `.github/workflows/ci-cd.yml` Job Name, Concurrency Cancellation & Top-Level Permissions

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-074

Problem:
In `.github/workflows/ci-cd.yml` (L10-L21), workflow-level `permissions` grants `pages: write` and `id-token: write` to the `build` job (which runs on PRs too), `concurrency.cancel-in-progress` is `false`, and `jobs.build.name` reads `"Typecheck, Lint & Build"` while also executing `npm test`.

Root Cause:
Broad top-level GitHub Actions permissions inherited by untrusted PR build jobs, plus stale job label.

Affected Files:
- `.github/workflows/ci-cd.yml` (L1-L81)

Affected Functions/Components:
- `permissions`, `concurrency`, `jobs.build`, `jobs.deploy`

Expected Behavior:
Top-level `permissions` uses least privilege (`contents: read`), only `jobs.deploy` declares `pages: write` and `id-token: write`, and `jobs.build.name` accurately reads `"Test, Typecheck, Lint & Build"`.

Required Changes:
1. Inspect `.github/workflows/ci-cd.yml` lines 1–81.
2. Restrict top-level `permissions` to `{ contents: read }` and move `pages: write` / `id-token: write` directly onto `jobs.deploy.permissions`.
3. Update `jobs.build.name` to `"Test, Typecheck, Lint & Build"`, and review `cancel-in-progress` for `github.event_name == 'pull_request'`.

Important Considerations:
- Preserve exact secret env var bindings (`VITE_SUPABASE_URL`, `VITE_EMAILJS_*`, `VITE_GOOGLE_MAPS_API_KEY`) and `actions/deploy-pages@v4`.

Testing Requirements:
- Validate YAML syntax cleanly (`node` / workflow lint) before committing.

Acceptance Criteria:
PR build jobs run with read-only `contents: read` scope while Pages deployment keeps scoped `pages: write` / `id-token: write`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-075: `README.md` Retains Old `# AI-FIT-Hack` Heading & Omits `.env` Setup Docs

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-075

Problem:
`README.md` (L1) still carries the outdated heading `# AI-FIT-Hack` instead of `# AI-Trainer` and omits quickstart instructions explaining how to copy `.env.example` to `.env`.

Root Cause:
Incomplete README refresh when repo URLs and features were updated.

Affected Files:
- `README.md` (L1-L80)

Affected Functions/Components:
- Project documentation

Expected Behavior:
`README.md` uses `# AI-Trainer` accurately and documents `.env.example` -> `.env` environment variables cleanly (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_GOOGLE_MAPS_API_KEY`, etc.).

Required Changes:
1. Inspect `README.md` and `.env.example`.
2. Update `# AI-FIT-Hack` to `# AI-Trainer` and add a concise `Environment Setup` subsection referencing `.env.example` plus `npm test` alongside `npm run dev` / `npm run build`.

Important Considerations:
- Keep existing setup links accurate without exposing any real keys.

Testing Requirements:
- Proofread Markdown formatting and code fence closures.

Acceptance Criteria:
`README.md` matches the `AI-Trainer` project name and documents `.env.example` onboarding clearly.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-076: `public/og-image.svg` Displays Stale `www.aifitsync.live` URL

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-076

Problem:
`public/og-image.svg` (L30) renders `www.aifitsync.live` text, contradicting `index.html` OG URLs (`tanish024.github.io/AI-Trainer/`) and `branding.png.jpg`.

Root Cause:
Stale legacy domain inside static SVG asset.

Affected Files:
- `public/og-image.svg` (L1-L40)

Affected Functions/Components:
- SVG footer domain text node

Expected Behavior:
SVG domain branding matches `tanish024.github.io/AI-Trainer` cleanly (or remove unused asset if completely superseded and unreferenced).

Required Changes:
1. Grep the codebase for `og-image.svg` to see if anything references it.
2. If kept, update line 30 text in `public/og-image.svg` from `www.aifitsync.live` to `tanish024.github.io/AI-Trainer`.

Important Considerations:
- Ensure valid SVG XML structure if edited.

Testing Requirements:
- Verify SVG renders cleanly in browser preview / valid XML.

Acceptance Criteria:
No stale `aifitsync.live` branding remains in `public/og-image.svg`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-077: `src/index.css` Duplicates Keyframes Defined in `tailwind.config.ts`

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-077

Problem:
`src/index.css` (L166-L212) defines keyframe/animation utilities that duplicate `keyframes` and `animation` declarations already configured in `tailwind.config.ts` (L75-L113).

Root Cause:
Same keyframe names defined in both custom CSS and Tailwind config theme extension.

Affected Files:
- `src/index.css` (L166-L212)
- `tailwind.config.ts` (L75-L115)

Affected Functions/Components:
- Keyframes & `.animate-*` classes

Expected Behavior:
One single source of truth manages custom keyframes/animations cleanly without duplicate stylesheet definitions.

Required Changes:
1. Inspect `src/index.css` L166–212 and `tailwind.config.ts` L75–115, comparing animation class names and easing/durations used across `src/`.
2. Remove duplicated `@keyframes` / utility rules from `src/index.css` that are identically generated by `tailwind.config.ts` (keeping any unique CSS rules not in Tailwind).

Important Considerations:
- Grep all used `animate-*` classes across `src/` so zero animation utilities stop working.

Testing Requirements:
- Run `npm run build` and check generated CSS contains expected animation definitions.

Acceptance Criteria:
No duplicated `@keyframes` definitions exist between `src/index.css` and `tailwind.config.ts`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-078: `App.tsx` Missing `<MotionConfig reducedMotion="user">` & Route Scroll-to-Top

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-078

Problem:
`src/App.tsx` (L1-L79) uses `framer-motion` animations across pages without wrapping `<MotionConfig reducedMotion="user">`, and navigating between SPA routes preserves previous `window.scrollY` offsets (e.g., landing halfway down a product detail page).

Root Cause:
Omitted Framer Motion global reduced-motion provider and missing route scroll restoration helper inside `BrowserRouter`.

Affected Files:
- `src/App.tsx` (L1-L79)

Affected Functions/Components:
- `App`

Expected Behavior:
App respects OS `prefers-reduced-motion` settings via `<MotionConfig reducedMotion="user">` and scrolls viewport smoothly to top `(0, 0)` on `pathname` changes.

Required Changes:
1. Inspect `src/App.tsx`.
2. Wrap router tree with `<MotionConfig reducedMotion="user">` imported from `framer-motion`.
3. Add a tiny `<ScrollToTop />` component inside `<BrowserRouter>` calling `window.scrollTo(0, 0)` whenever `useLocation().pathname` changes.

Important Considerations:
- Do not break hash links or browser Back/Forward UX negatively (trigger only on `pathname` change cleanly).

Testing Requirements:
- Test route navigation asserting `window.scrollTo(0, 0)` runs, and run `npm run typecheck`, `npm test`, and `npm run build`.

Acceptance Criteria:
OS reduced-motion preferences are honored globally and page navigation resets scroll to top cleanly.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-129: `useVoiceCoach.test.ts` Does Not Cover `POSITIVE_COOLDOWN_MS` (12s) Gating

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-129

Problem:
`src/hooks/__tests__/useVoiceCoach.test.ts` (L1-L342) tests mute toggles, persistence frames, cooldown anti-spam, rep interruption, `onend` state reset, and plank 10s milestones, yet never exercises sustained good form (`>= 85`, no active cue for `>= 1500ms`) or its `POSITIVE_COOLDOWN_MS` (`12000ms`) throttle.

Root Cause:
Missing unit test coverage for lines 305–323 of `src/hooks/useVoiceCoach.ts`.

Affected Files:
- `src/hooks/__tests__/useVoiceCoach.test.ts` (add new test case)
- `src/hooks/useVoiceCoach.ts` (reference only)

Affected Functions/Components:
- `processFrameFeedback` positive reinforcement path

Expected Behavior:
Vitest suite tests that sustained high form (`>= 85`, `primaryCue: null` over `>= 1500ms`) speaks encouraging feedback once and suppresses repeats for `12000ms`.

Required Changes:
1. Inspect `src/hooks/useVoiceCoach.ts` L300–330 and `src/hooks/__tests__/useVoiceCoach.test.ts`.
2. Add a deterministic fake-timer test feeding clean frames (`overallScore: 92, primaryCue: null`) across `0ms -> 1600ms`, asserting 1 positive phrase (`"Good form"` / `"Keep it steady"`), then advancing `5000ms` (still suppressed) and `> 12000ms` (eligible again).

Important Considerations:
- Keep timer mocks cleanly isolated in `beforeEach`/`afterEach`.

Testing Requirements:
- Run `npm test` (`useVoiceCoach.test.ts`) and verify all assertions pass deterministically.

Acceptance Criteria:
Positive coaching sustain threshold (`1500ms`) and `12000ms` cooldown gating have automated Vitest coverage.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."

## BUG-130: `cartStorage.test.ts` Mutates Shared `SUPPLEMENTS_BY_ID` Module Export During Test

### Copy-Paste Fix Prompt

"You are an expert Senior Software Engineer.

Your task is to fix the following specific bug in my existing project.

Bug ID: BUG-130

Problem:
`src/utils/__tests__/cartStorage.test.ts` (L131-L146) temporarily inserts `"test-exact-25"` directly onto the imported `SUPPLEMENTS_BY_ID` module export and deletes it in `finally`, mutating shared exported catalog state during test execution.

Root Cause:
Mutating `SUPPLEMENTS_BY_ID` directly instead of spying/mocking or keeping catalog exports immutable.

Affected Files:
- `src/utils/__tests__/cartStorage.test.ts` (L130-L150)

Affected Functions/Components:
- `"grants free shipping at exact $50.00 subtotal threshold"` test case

Expected Behavior:
Exact `$50.00` shipping threshold test executes without mutating the exported `SUPPLEMENTS_BY_ID` object (e.g., via `vi.mock` / isolated dynamic test factory or `Object.defineProperty` restore cleanly, or using `vi.spyOn` on catalog lookup helper if exported).

Required Changes:
1. Inspect `src/utils/__tests__/cartStorage.test.ts` L125–155 and `src/utils/cartStorage.ts` (`getCartSummary`).
2. Test `getCartSummary` boundary conditions cleanly without mutating `SUPPLEMENTS_BY_ID` (for example, test `getCartSummary` directly with a mocked cart or refactor `cartStorage.ts` `getCartSummary` / `calculateShipping(subtotal)` pure helper if appropriate — keeping API backwards-compatible).

Important Considerations:
- Never weaken the exact `$50.00` boundary test (`$49.98` pays `$5.99` shipping, `$50.00` gets `$0` shipping)!

Testing Requirements:
- Run `npm test`, `npm run typecheck`, and `npm run lint`.

Acceptance Criteria:
Exact `$50.00` free-shipping boundary remains tested without mutating exported `SUPPLEMENTS_BY_ID`.

Before implementing anything, inspect the relevant files and verify the root cause. Then implement only the necessary changes."