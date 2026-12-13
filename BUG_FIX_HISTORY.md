# Bug Fix Execution History — AI-Trainer

## Execution Progress
- **Total Planned Bugs:** 133
- **Completed:** 29 (`BUG-001`, `BUG-002`, `BUG-133`, `BUG-003`, `BUG-004`, `BUG-132`, `BUG-064`, `BUG-063`, `BUG-131`, `BUG-005`, `BUG-006`, `BUG-007`, `BUG-008`, `BUG-009`, `BUG-010`, `BUG-065`, `BUG-066`, `BUG-067`, `BUG-068`, `BUG-069`, `BUG-070`, `BUG-027`, `BUG-028`, `BUG-029`, `BUG-086`, `BUG-087`, `BUG-033`, `BUG-034`, `BUG-025`)
- **Remaining:** 104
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


## BUG-002 — Unscoped `SECURITY DEFINER` RPCs Allow Cross-User Private Data Access
- **Bug ID:** BUG-002
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261209201400_harden_rpc_auth_and_visibility.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261209201400_harden_rpc_auth_and_visibility.sql)
- **Changes Implemented:**
  - Redefined `public.get_user_workout_stats(UUID, INTEGER)`, `public.get_recommended_exercises(UUID, INTEGER)`, and `public.get_friends_leaderboard(UUID)` (`SECURITY DEFINER SET search_path = ''`) with an explicit caller authorization guard `IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM user_uuid THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501'; END IF;`.
  - Updated `public.get_friends_leaderboard(UUID)` so friend entries also honor `profile_visibility IN ('public', 'friends')` and `show_on_leaderboard = true` (while always showing the caller's own row).
  - Updated `public.get_global_leaderboard(INTEGER)` to require `COALESCE(p.show_on_leaderboard, true) = true AND COALESCE(p.profile_visibility, 'public') = 'public'`, plus clamped `v_days_back` and `v_limit`.
  - Issued `REVOKE ALL ... FROM PUBLIC, anon` and granted `EXECUTE` to `authenticated` on the three user-scoped RPCs; revoked `PUBLIC` and granted `EXECUTE` to `anon, authenticated` on `get_global_leaderboard`.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
  - Verified caller compatibility across [src/lib/api/index.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/index.ts) (`ExerciseAPI.getRecommended`, `ProgressAPI.getStats`, `SocialAPI.getLeaderboard`) and [src/integrations/supabase/types.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/integrations/supabase/types.ts).
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:**
  - Requires pushing the new migration to the remote/local Supabase database (`supabase db push`) when authorized.
  - `public.update_system_stats()` (`BUG-132`) remains queued separately under Part 2.


## BUG-133 — Obsolete `can_insert_order_item(uuid)` Remains Exposed After Direct Order Inserts Are Removed
- **Bug ID:** BUG-133
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261209201600_drop_can_insert_order_item.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261209201600_drop_can_insert_order_item.sql)
- **Changes Implemented:**
  - Defensively verified policy removal (`DROP POLICY IF EXISTS order_items_insert_by_order ON public.order_items;`) inside a guarded `DO $$ ... END $$;` block.
  - Revoked all privileges from `PUBLIC`, `anon`, and `authenticated` when `public.can_insert_order_item(uuid)` exists (`to_regprocedure('public.can_insert_order_item(uuid)') IS NOT NULL`), then dropped the function idempotently via `DROP FUNCTION IF EXISTS public.can_insert_order_item(uuid);`.
  - Confirmed zero active callers or dependent RLS policies remain across `src/`, `supabase/functions/`, and later migrations.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:**
  - Remote Postgres migration deployment (`supabase db push`) remains pending user authorization.


## BUG-003 — Order Confirmation Edge Function Fails Open When `SUPABASE_SERVICE_ROLE_KEY` Is Missing
- **Bug ID:** BUG-003
- **Status:** FIXED AND VERIFIED (Edge Function updated & simulated; remote Edge Function deploy pending deployment approval)
- **Files Modified / Added:**
  - Modified [supabase/functions/send-order-confirmation/index.ts](file:///C:/Users/tanis/Desktop/fithack-final/supabase/functions/send-order-confirmation/index.ts#L180-L232)
- **Changes Implemented:**
  - Enforced mandatory server config check `if (!apiKey || !supabaseUrl || !serviceRoleKey)` returning HTTP `500` `{ error: "Server configuration error" }` with `corsHeaders` (without exposing secret env var names externally).
  - Removed the `if (supabaseUrl && serviceRoleKey)` conditional wrapper around `verifyOrderInDatabase(...)` so valid UUID `orderId` validation and Postgres verification are mandatory before rendering or calling Resend.
- **Tests Performed & Results:**
  - TypeScript transpilation & handler behavioral simulation:
    - Missing `SUPABASE_SERVICE_ROLE_KEY`: returned HTTP `500` `{ error: 'Server configuration error' }`, `0` fetch calls.
    - Missing `orderId`: returned HTTP `400` `{ error: 'Valid orderId UUID is required' }`, `0` fetch calls.
    - Valid DB order & email: verified order/items in Supabase REST API and posted Resend email (`3` fetches, HTTP `200`).
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:**
  - Remote Edge Function deployment (`supabase functions deploy send-order-confirmation`) requires user deployment approval; `BUG-063` (`config.toml` explicit `verify_jwt`) and `BUG-064` (removing `payload.items` fallback, idempotency & sanitizing Resend error details) remain queued separately in Part 2.


## BUG-004 — `friendships` UPDATE Policy Allows Senders to Self-Accept Pending Requests
- **Bug ID:** BUG-004
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261209202000_harden_friendships_update_rls.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261209202000_harden_friendships_update_rls.sql)
- **Changes Implemented:**
  - Dropped legacy symmetric `"Users can update own friendships"` policy on `public.friendships`.
  - Added `"Recipients can accept pending friendships"` (`USING (auth.uid() = friend_id AND status = 'pending')`, `WITH CHECK (auth.uid() = friend_id AND status IN ('accepted', 'blocked'))`) and `"Participants can block friendships"` (`USING (auth.uid() = user_id OR auth.uid() = friend_id)`, `WITH CHECK ((auth.uid() = user_id OR auth.uid() = friend_id) AND status = 'blocked')`), leaving `"Users can delete own friendships"` intact for cancel/unfriend.
  - Added `BEFORE UPDATE` trigger `trg_guard_friendships_update` executing `public.guard_friendships_update()` (`SECURITY DEFINER SET search_path = ''`) to lock `id`, `user_id`, `friend_id`, and `created_at` from mutation, forbid non-pending re-acceptance, and default `accepted_at` cleanly.
  - Verified compatibility with `SocialAPI.acceptFriendRequest` (`src/lib/api/index.ts:735-752`) and `on_friendship_changed` (`20251005174700_triggers_and_functions.sql:516-532`).
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:**
  - Remote Postgres migration push (`supabase db push`) awaits your deployment approval.


## BUG-132 — `update_system_stats()` Is `SECURITY DEFINER` With Default `PUBLIC` Execute Privileges
- **Bug ID:** BUG-132
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261209202200_restrict_update_system_stats_privileges.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261209202200_restrict_update_system_stats_privileges.sql)
- **Changes Implemented:**
  - Added a forward idempotent migration (`IF to_regprocedure('public.update_system_stats()') IS NOT NULL`) revoking execute privileges on `public.update_system_stats()` from `PUBLIC`, `anon`, and `authenticated`, and granting `EXECUTE` strictly to `service_role`.
  - Confirmed via repository grep that zero frontend (`src/`) or Edge Function files invoke `rpc('update_system_stats')`.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:**
  - Remote Postgres migration push (`supabase db push`) awaits your deployment approval.


## BUG-064 — `send-order-confirmation` Falls Back to Payload Items, Lacks Idempotency & Leaks Error Details
- **Bug ID:** BUG-064
- **Status:** FIXED AND VERIFIED (migration, DB types, & Edge Function updated and simulated; remote DB/Edge Function deploy pending approval; prioritized ahead of `BUG-063` per user selection to satisfy dependency)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261210144000_add_orders_confirmation_sent_at.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261210144000_add_orders_confirmation_sent_at.sql)
  - Modified [src/integrations/supabase/types.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/integrations/supabase/types.ts#L728-L772)
  - Modified [supabase/functions/send-order-confirmation/index.ts](file:///C:/Users/tanis/Desktop/fithack-final/supabase/functions/send-order-confirmation/index.ts#L25-L335)
- **Changes Implemented:**
  - Added `confirmation_sent_at TIMESTAMPTZ` column idempotently to `public.orders` and synced `orders` Row/Insert/Update types in `src/integrations/supabase/types.ts`.
  - Updated `verifyOrderInDatabase` to fail on `!itemsResp.ok` (`500`), reject `mappedItems.length === 0` (`422`), and fetch `confirmation_sent_at`.
  - Removed all `payload.*` fallbacks (`items`, `subtotal`, `shipping`, `total`, `name`) so rendered email data comes strictly from verified Postgres `orders`/`order_items`.
  - Implemented atomic compare-and-set claim (`PATCH .../orders?id=eq.<orderId>&confirmation_sent_at=is.null` with `Prefer: return=representation`), returning idempotent HTTP `200` `{ ok: true, alreadySent: true }` when already claimed/sent, and releasing the matching claim timestamp cleanly if Resend returns non-2xx or throws a network error.
  - Removed `details: data` from HTTP `500` email failure responses while keeping server-side `console.error` diagnostics.
- **Tests Performed & Results:**
  - TypeScript transpilation & handler simulation (mocking `Deno.env`, `fetch`, `serve`):
    - Empty DB items + spoofed `payload.items`: returned HTTP `422`, `0` Resend calls.
    - Resend HTTP `429` error: returned HTTP `500` `{ error: 'Failed to send email' }` with no `details` key and rolled back `confirmation_sent_at` to `null`.
    - Retry & duplicate confirmation request: first succeeded (`200 { ok: true, id: 'em_1' }`), second returned `200 { ok: true, alreadySent: true }` with `1` total Resend call.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:**
  - Migration push (`20261210144000`) and Edge Function deployment (`send-order-confirmation`) await your deployment approval.


## BUG-063 — `supabase/config.toml` Omits Explicit `[functions.send-order-confirmation]` `verify_jwt` Setting
- **Bug ID:** BUG-063
- **Status:** FIXED AND VERIFIED (config updated & TOML validated; Edge Function deploy awaits deployment approval)
- **Files Modified / Added:**
  - Modified [supabase/config.toml](file:///C:/Users/tanis/Desktop/fithack-final/supabase/config.toml#L1-L4)
- **Changes Implemented:**
  - Added `[functions.send-order-confirmation]` with `verify_jwt = false` while preserving `project_id = "cknhitafyibctnkuezjc"`, now backed by both `BUG-003` fail-closed verification and `BUG-064` atomic `confirmation_sent_at` idempotency.
- **Tests Performed & Results:**
  - Python `tomllib.load`: Validated cleanly (`{"project_id": "cknhitafyibctnkuezjc", "functions": {"send-order-confirmation": {"verify_jwt": false}}}`).
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:**
  - Remote Edge Function deployment (`supabase functions deploy send-order-confirmation`) awaits your deployment approval.


## BUG-131 — `create_supplement_order` Raw `::INTEGER` Cast Throws SQL `22P02` Instead of Controlled Validation Error
- **Bug ID:** BUG-131
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261210151100_validate_create_supplement_order_qty.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261210151100_validate_create_supplement_order_qty.sql)
- **Changes Implemented:**
  - Redefined `public.create_supplement_order(...)` (`SECURITY DEFINER SET search_path = ''`) preserving exact parameter defaults, `RETURNS TABLE` columns, and `REVOKE ALL ... FROM PUBLIC` / `GRANT EXECUTE ... TO anon, authenticated`.
  - Added array length guard (`> 100` items -> `22023`) and element-wise pre-validation loop checking `jsonb_typeof(elem) = 'object'`, regex `^[1-9][0-9]{0,2}$` on trimmed `elem->>'quantity'` (supports both JSON numbers and numeric strings, while rejecting `"abc"`, `"1.5"`, `"0"`, `"-2"`, `null`, and `"99999999999"`), and `1..100` bounds before casting/aggregating `SUM(...)` (`RECORD` loop vars `v_raw_row`, `v_item`).
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — `4/4` test files, `31/31` tests.
  - Verified RPC invocation signature matches [Checkout.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Checkout.tsx#L89-L102).
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:**
  - Remote Postgres migration push (`supabase db push`) awaits your deployment approval.


## BUG-005 — `Workout.tsx` `startWorkout()` Continues Even When Camera Permission Fails
- **Bug ID:** BUG-005
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/pages/Workout.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx#L245-L260) ([startCamera](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx#L506-L566), [startWorkout](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx#L791-L830), [Enable Camera button](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx#L1129-L1138))
  - Added [src/pages/__tests__/Workout.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/Workout.test.tsx)
- **Changes Implemented:**
  - Updated `startCamera()` to return `Promise<boolean>` (`false` when `mediaDevices.getUserMedia` is missing, rejected, or component unmounts mid-request; `true` once attached) and deduplicated in-flight camera requests with `cameraStartPromiseRef` + `isStartingCamera`.
  - Updated `startWorkout()` to check `if (!cameraReady) { const ok = await startCamera(); if (!ok || !isMountedRef.current || !streamRef.current) return; }` and guarded concurrent start clicks via `isStartingWorkoutRef` / `isActiveRef.current`.
  - Handled async `videoRef.current?.play()` rejection safely inside `onloadedmetadata`.
- **Tests Performed & Results:**
  - Added `src/pages/__tests__/Workout.test.tsx` (2 tests): verified `NotAllowedError` rejection prevents workout start/speech/toast, and verified normal start succeeds once with double-click protection.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **5/5** test files, **33/33** tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-005` (`BUG-062` later addresses unrelated Workout cleanup/lint comments).


## BUG-006 — `PoseMatch.tsx` `startTrainerCapture()` Leaks Stream on `vid.play()` Failure & Misses `ended` Handler
- **Bug ID:** BUG-006
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/pages/PoseMatch.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/PoseMatch.tsx#L61-L97) ([startTrainerCapture & stopTrainerCapture](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/PoseMatch.tsx#L233-L335))
  - Added [src/pages/__tests__/PoseMatch.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/PoseMatch.test.tsx)
- **Changes Implemented:**
  - Captured `capturedStream` locally in `startTrainerCapture`, stopped all tracks cleanly once on `vid.play()` rejection or mid-setup unmount (`trainerStreamRef.current` and `trainerVideoRef.current.srcObject` cleared), and deduplicated track shutdown in `catch`.
  - Registered an `'ended'` listener on `capturedStream.getVideoTracks()[0]` invoking `stopTrainerCaptureRef.current()` so clicking browser `"Stop sharing"` clears `isTrainerCaptureActive`, stops remaining tracks, and restarts concurrent processing cleanly with `(null, userVideoRef.current)`.
  - Cleaned up track `'ended'` listeners and active stream refs via `trainerEndedCleanupRef` inside both `stopTrainerCapture` and unmount cleanup.
- **Tests Performed & Results:**
  - Added `src/pages/__tests__/PoseMatch.test.tsx` (2 tests): verified all video+audio tracks stop cleanly once when `vid.play()` rejects, and verified track `'ended'` resets `isTrainerCaptureActive` to `false` and restarts concurrent processing preserving `userVideo`.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **6/6** test files, **35/35** tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-006` (`BUG-007`, `BUG-059`, and `BUG-124` handle remaining `PoseMatch.tsx` issues).


## BUG-007 — `PoseMatch.tsx` `jointDetails` Drops Valid `0°` Angles, Hardcodes Confidence, and Emits Missing-Joint Rows
- **Bug ID:** BUG-007
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/utils/poseUtils.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/poseUtils.ts#L724-L875) (added `buildPoseMatchJointDetails`, `PoseMatchJointAccuracyInput`, `PoseMatchJointDetail`)
  - Modified [src/pages/PoseMatch.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/PoseMatch.tsx#L4-L8) ([jointDetails useMemo](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/PoseMatch.tsx#L353-L361))
  - Added [src/utils/__tests__/poseUtils.jointDetails.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/__tests__/poseUtils.jointDetails.test.ts)
- **Changes Implemented:**
  - Mapped plural group keys (`shoulders`, `elbows`, `hips`, `knees`) cleanly to bilateral `ANGLE_TRIPLES` angles (`left*`/`right*`), computing the bilateral mean over valid triplets while omitting non-angular (`nose`, `wrists`, `ankles`) and zero-confidence/missing joint rows.
  - Replaced truthy `userAngle && trainerAngle` checks with `typeof ... === 'number' && Number.isFinite(...)` so valid `0°` angles and exact angle differences preserve accurately.
  - Replaced hardcoded `confidence: 0.9` with mean visibility scores across underlying user and reference keypoints clamped to `[0, 1]`.
- **Tests Performed & Results:**
  - Added `src/utils/__tests__/poseUtils.jointDetails.test.ts` (4 tests): verified null poses, omission of `nose`/`wrists`/`ankles`, real bilateral angles + confidence math, preservation of valid `0°` elbow angles (`angleDifference = 90`), and skipping zero-confidence groups.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **7/7** test files, **39/39** tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-007`.


## BUG-008 — `ChartTooltipContent` Omits Legitimate `0` Values
- **Bug ID:** BUG-008
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/components/ui/chart.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/components/ui/chart.tsx#L210-L214)
  - Added [src/components/ui/__tests__/chart.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/components/ui/__tests__/chart.test.tsx)
- **Changes Implemented:**
  - Changed truthy `{item.value && (...)}` check in `ChartTooltipContent` to `{item.value !== undefined && item.value !== null && (...)}` so numeric `0` renders cleanly inside `<span className="font-mono font-medium tabular-nums text-foreground">0</span>` while omitting `undefined`/`null`.
- **Tests Performed & Results:**
  - Added `src/components/ui/__tests__/chart.test.tsx` (1 test): verified `ChartTooltipContent` renders `value: 0` inside `span.tabular-nums` (`"0"`) while omitting `value: undefined`.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm run build` (`vite build`): Passed (`✓ built in 1m 27s`).
  - `npm test` (`vitest run`): Passed — **8/8** test files, **40/40** tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-008` (`BUG-049` handles `ChartStyle` CSS sanitization separately in Part 6).


## BUG-009 — Dead `LiveAccuracyMatcher` Code With Unsafe Property Dereferencing
- **Bug ID:** BUG-009
- **Status:** FIXED AND VERIFIED
- **Files Modified / Deleted:**
  - Deleted [src/utils/liveAccuracyMatcher.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/liveAccuracyMatcher.ts) (444 lines of dead legacy code)
  - Modified [src/utils/poseUtils.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/poseUtils.ts#L730-L741) (exported `JointAccuracyDetails` type alias with `'moderate'` union compatibility)
  - Modified [src/components/poseMatch/EnhancedOutputSystem.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/components/poseMatch/EnhancedOutputSystem.tsx#L3) (imported `JointAccuracyDetails` from `poseUtils`)
  - Modified [src/pages/PoseMatch.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/PoseMatch.tsx#L1-L55) (removed `LiveAccuracyMatcher` import, unused `liveAccuracyMatcherRef`, and dead `.reset()` call)
- **Changes Implemented:**
  - Verified via full repository grep that nothing outside `PoseMatch.tsx`'s unused `.reset()` called `LiveAccuracyMatcher`, and only `EnhancedOutputSystem.tsx` and `PoseMatch.tsx` referenced the `JointAccuracyDetails` interface.
  - Migrated `JointAccuracyDetails` type export cleanly onto `poseUtils.ts` and deleted `src/utils/liveAccuracyMatcher.ts`.
- **Tests Performed & Results:**
  - Repository grep: `0` remaining references to `liveAccuracyMatcher` / `LiveAccuracyMatcher`.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm run build` (`vite build`): Passed (`✓ built in 1m 29s`; `PoseMatch` chunk reduced from `59.45 kB` to `53.60 kB`).
  - `npm test` (`vitest run`): Passed — **8/8** test files, **40/40** tests.
- **Verification Status:** Verified locally.
- **Remaining Concerns:** `BUG-091` (inside deleted `liveAccuracyMatcher.ts`) stays queued cleanly in `BUG_FIX_PROMPTS.md` for audit-trail closure when reached in Part 5.


## BUG-010 — Missing Automated Test Coverage Across Core CV, Checkout, Maps & RLS Contracts
- **Bug ID:** BUG-010
- **Status:** FIXED AND VERIFIED
- **Files Added:**
  - [src/utils/__tests__/poseUtils.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/__tests__/poseUtils.test.ts) (7 tests)
  - [src/utils/__tests__/poseAccuracy.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/__tests__/poseAccuracy.test.ts) (4 tests)
  - [src/services/__tests__/PlacesService.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/services/__tests__/PlacesService.test.ts) (5 tests)
  - [src/hooks/__tests__/usePoseDetection.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/hooks/__tests__/usePoseDetection.test.ts) (3 tests)
  - [src/pages/__tests__/Progress.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/Progress.test.tsx) (3 tests)
  - [src/pages/__tests__/Checkout.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/Checkout.test.tsx) (4 tests)
- **Changes Implemented:**
  - Added pure Vitest unit tests covering `calculateAngle`, `calculateJointAngles` bilateral occlusion mirroring, `mirrorPoseX` (normalized and pixel modes), `drawJudgedSkeleton` status colors and angle readouts, and `computeAlignedPoseAccuracy` bounds, scale/translation invariance, and upper/lower symmetry.
  - Added isolated `PlacesService` tests mocking and restoring `globalThis.google` across tests, verifying uninitialized guard, `OK` mapping, `ZERO_RESULTS` fallback, `REQUEST_DENIED`/`OVER_QUERY_LIMIT` rejections, `getGymDetails`, and `getReviewsUrl`.
  - Added mocked `usePoseDetection` hook tests covering GPU->CPU delegate retry, MediaPipe 33->17 landmark mapping, unready video guard, monotonic `detectForVideo` timestamps, MoveNet fallback normalization, and `close`/`dispose` unmount cleanup.
  - Added `ProgressPage` and `Checkout` jsdom integration tests covering unauthenticated fallback, local-date 28-day bucketing and `completed_at` precedence, empty cart handling, RPC failure cart preservation, Edge Function confirmation, and fallback email handling.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **14/14** test files, **66/66** tests.
  - `npm run build` (`vite build`): Passed (`✓ built in 59.46s`).
- **Verification Status:** Verified locally (`Part 3` complete).
- **Remaining Concerns:** Production source was intentionally kept untouched; URL encoding in `PlacesService.getReviewsUrl` (`BUG-031`), MoveNet `> 1` heuristic (`BUG-020`), and CI `npm test` wiring (`BUG-074`) remain queued in their dedicated parts.


## BUG-065 — `handle_updated_at()` Lacks `SET search_path = ''` & `profiles` Has Duplicate `UPDATE` Triggers
- **Bug ID:** BUG-065
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote Supabase DB push pending deployment)
- **Files Added:**
  - [supabase/migrations/20261211202500_drop_duplicate_profiles_updated_at_trigger.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261211202500_drop_duplicate_profiles_updated_at_trigger.sql)
- **Changes Implemented:**
  - Inspected all SQL migrations and `src/`/`supabase/functions/`, confirming `handle_profiles_updated_at` on `public.profiles` and `public.handle_updated_at()` (both from `20251005161232_e7e77266-df06-4a4d-8f6f-00e89ac15074.sql`) are legacy duplicates of `update_profiles_updated_at` / `public.update_updated_at_column()` (which already uses `SET search_path = ''` via `20261208000000`).
  - Added idempotent forward migration dropping `handle_profiles_updated_at ON public.profiles`, ensuring canonical `update_profiles_updated_at` exists on `public.profiles`, and dropping unused `public.handle_updated_at()` (or setting `search_path = ''` if an external trigger still references it).
- **Tests Performed & Results:**
  - Repository `git grep`: verified no remaining references to `handle_updated_at` or `handle_profiles_updated_at` outside historical `20251005161232` and the new forward migration.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **14/14** test files, **66/66** tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Remote/local `supabase db push` / `pg_trigger` live verification awaits deployment approval.


## BUG-066 — `20251005174600` Extension Privileges & Missing `UNIQUE` Constraint on Reconciled `profiles.email`
- **Bug ID:** BUG-066
- **Status:** FIXED AND VERIFIED (migrations authored & repo checks passed; remote/local Supabase reset awaits deployment approval)
- **Files Modified / Added:**
  - Modified [supabase/migrations/20251005174600_complete_fitness_schema.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20251005174600_complete_fitness_schema.sql#L5-L12) (wrapped optional `CREATE EXTENSION IF NOT EXISTS "pg_stat_statements"` in `DO $$ ... EXCEPTION WHEN insufficient_privilege OR feature_not_supported OR undefined_file THEN NULL; END $$;`)
  - Added [supabase/migrations/20261212185900_enforce_profiles_email_unique.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261212185900_enforce_profiles_email_unique.sql)
- **Changes Implemented:**
  - Protected `pg_stat_statements` installation during restricted-privilege resets while keeping required `uuid-ossp` intact.
  - Added an idempotent forward migration that deduplicates non-null `public.profiles.email` values (clearing duplicate emails to `NULL` on older secondary rows without deleting profile records) and creates `CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique ON public.profiles (email) WHERE email IS NOT NULL`, allowing multiple `NULL`s while enforcing identical uniqueness across fresh and upgraded schemas.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **14/14** test files, **66/66** tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Live `supabase db reset` / `supabase db push` verification awaits deployment approval.


## BUG-067 — Duplicate Profile Trigger & Broken `'Exercise Explorer'` Achievement Counting (`exercise_performances`)
- **Bug ID:** BUG-067
- **Status:** FIXED AND VERIFIED (migration + frontend/test updates verified locally; remote Supabase DB push awaits deployment approval)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261212190600_fix_exercise_explorer_achievements_and_performances.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261212190600_fix_exercise_explorer_achievements_and_performances.sql)
  - Modified [src/pages/Workout.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx#L257-L260) and [Workout.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx#L802-L875)
  - Modified [src/pages/__tests__/Workout.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/Workout.test.tsx) (added 3rd test verifying completed session submission)
- **Changes Implemented:**
  - Updated `public.check_user_achievements(UUID)` (`SECURITY DEFINER SET search_path = ''`) so `'total_exercises'` evaluates `COUNT(DISTINCT exercise_id)` with `exercise_id IS NOT NULL` instead of `COUNT(*)`, and switched pending achievement selection from `NOT IN` to `NOT EXISTS` while preserving `ON CONFLICT (user_id, achievement_id) DO NOTHING`.
  - Updated `public.handle_workout_completion()` to resolve `Workout.tsx` labels/slugs (`Plank`, `Squats`, `Push-ups`, `Lunges`, `Jumping Jacks`) and catalog `exercises.slug`/`exercises.name` safely (`IF to_regclass(...) IS NOT NULL`) and insert an idempotent `exercise_performances` row (`started_at`/`ended_at`, clamped `average_form_score`) before checking personal records and achievements, skipping gracefully if an unrecognized exercise name has no catalog row.
  - Updated `Workout.tsx` to record `sessionStartedAtRef` at workout start and submit `status: "completed"`, `total_reps`, `total_exercises: 1`, `average_form_score`, `started_at`, `completed_at`, and `ended_at` in `stopWorkout`.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **14/14** test files, **67/67** tests (including new `stopWorkout` metadata test in `Workout.test.tsx`).
  - `npm run build` (`vite build`): Passed (`✓ built in 54.78s`).
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Live Postgres execution of `check_user_achievements()` (`5 sets` vs `5 distinct exercises`) awaits Supabase migration push/deployment approval.


## BUG-068 — `20251005174900_seed_data.sql` Uses Rickroll YouTube ID & Broken `/api/placeholder/...` URLs
- **Bug ID:** BUG-068
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote/local Supabase DB push awaits deployment approval)
- **Files Added:**
  - [supabase/migrations/20261212191200_cleanup_placeholder_seed_urls.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261212191200_cleanup_placeholder_seed_urls.sql)
- **Changes Implemented:**
  - Inspected `public/` and `src/`/`supabase/` via `git grep`, finding `'dQw4w9WgXcQ'` across 7 `tutorials` seed rows and `'/api/placeholder/...'` across 5 `homepage_content` seed rows in `20251005174900_seed_data.sql` (and verifying zero occurrences in `src/` or `public/`).
  - Created an idempotent forward migration replacing `'dQw4w9WgXcQ'` in `public.tutorials` (and any matching `public.exercises.youtube_tutorial_id`) with verified exercise YouTube IDs matching `Workout.tsx` (`IODxDxX7oi4`, `aclHkVaku9U`, `pSHjTRCQxIw`, `QOVaHwm-Q6U`, `c4DAnQ6DtF8`) or `NULL` where unverified, and clearing `/api/placeholder/%` paths in `tutorials`, `exercises`, and `homepage_content` to `NULL` so frontend fallbacks never 404 on Vite or GitHub Pages.
  - Restricted updates via `WHERE` filters so user-customized rows remain untouched.
- **Tests Performed & Results:**
  - Repository `git grep` & `public/` listing: confirmed exact scope of placeholders and existing static assets.
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **14/14** test files, **67/67** tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Live seeded-DB assertion awaits Supabase migration push/deployment approval.


## BUG-069 — Reconciled `workout_sessions`/`profiles` Columns Lack `CHECK` Constraints & `height` Overflow Protection
- **Bug ID:** BUG-069
- **Status:** FIXED AND VERIFIED (migration authored & repo checks passed; remote/local Supabase DB push awaits deployment approval)
- **Files Added:**
  - [supabase/migrations/20261212191500_harden_handle_new_user_bounds_and_check_constraints.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261212191500_harden_handle_new_user_bounds_and_check_constraints.sql)
- **Changes Implemented:**
  - Updated `public.handle_new_user()` (`SECURITY DEFINER SET search_path = ''`) to trim and parse `height` and `age` metadata into `NUMERIC` first (guarded against `numeric_value_out_of_range` and `invalid_text_representation`) and enforce realistic ranges (`50 <= height <= 300`, `10 <= age <= 120`, otherwise `NULL`), preventing `DECIMAL(5,2)`/`INTEGER` overflow crashes during auth signups.
  - Added idempotent `pg_constraint` + `pg_attribute` checks on `public.profiles` (`gender`, `fitness_level`, `profile_visibility`) and `public.workout_sessions` (`session_type`, `status`, `perceived_difficulty`), sanitizing legacy invalid values safely before adding missing domain `CHECK` constraints without duplicating existing constraints on fresh installs.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **14/14** test files, **67/67** tests.
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Live Postgres testing of `handle_new_user()` with out-of-range metadata awaits Supabase migration push/deployment approval.


## BUG-070 — `create_supplement_order` Hardcodes Product Catalog Prices Separately From Frontend
- **Bug ID:** BUG-070
- **Status:** FIXED AND VERIFIED (migration + DB types + parity tests verified locally; remote Supabase DB push awaits deployment approval)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261212193300_create_supplements_catalog_and_sync_rpc.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261212193300_create_supplements_catalog_and_sync_rpc.sql)
  - Modified [src/integrations/supabase/types.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/integrations/supabase/types.ts#L952-L975) (added `supplements` table types)
  - Added [src/data/__tests__/supplementsCatalogParity.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/data/__tests__/supplementsCatalogParity.test.ts) (3 parity tests)
- **Changes Implemented:**
  - Created `public.supplements` (`id TEXT PRIMARY KEY`, `name TEXT NOT NULL`, `price NUMERIC(10,2) NOT NULL CHECK (price >= 0)`, `in_stock BOOLEAN NOT NULL DEFAULT true`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`) with RLS `SELECT USING (true)` and zero client write policies (`anon`/`authenticated` granted `SELECT` only).
  - Seeded `"1"`–`"6"` (`49.99`, `39.99`, `29.99`, `34.99`, `59.99`, `24.99`) matching `src/data/supplements.ts` exactly (`BUG-070` prompt line 49 had parenthetical numbers slightly mismatched against actual `src/data/supplements.ts`; synced strictly to `src/data/supplements.ts`).
  - Updated `public.create_supplement_order(...)` (preserving `BUG-131` pre-validation) to query `public.supplements WHERE id = v_product_id AND in_stock = true` instead of hardcoded `CASE v_product_id` prices.
  - Added automated Vitest parity checks verifying exact ID/name/price/shipping parity between `src/data/supplements.ts` and the SQL migration.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **15/15** test files, **70/70** tests (including 3 new tests in `supplementsCatalogParity.test.ts`).
  - `npm run build` (`vite build`): Passed (`✓ built in 50.87s`).
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Live Postgres testing of `create_supplement_order` against `in_stock = false` / unknown IDs awaits Supabase migration push/deployment approval.


## BUG-027 — `UserProfileAPI.uploadAvatar` Doubles `'avatars/avatars/...'` Storage Path
- **Bug ID:** BUG-027
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/lib/api/index.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/index.ts#L81-L86) (`ProfileAPI.uploadAvatar`)
  - Added [src/lib/api/__tests__/userProfileApi.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/__tests__/userProfileApi.test.ts) (2 tests)
- **Changes Implemented:**
  - Removed the redundant `'avatars/'` prefix so `filePath` inside `supabase.storage.from('avatars')` is `${user.id}/${Date.now()}.${fileExt}` and passed identically to `.upload(filePath, file)` and `.getPublicUrl(filePath)`.
  - Sanitized `fileExt` strictly to lowercase allowlisted extensions (`png`, `jpg`, `jpeg`, `webp`), defaulting to `'png'` when missing or unsupported.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **16/16** test files, **72/72** tests (including 2 new tests in `userProfileApi.test.ts`).
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-027` (`BUG-028`, `BUG-029`, `BUG-086`, `BUG-087` remain queued in `BUG_FIX_PROMPTS.md` for `src/lib/api/index.ts`).


## BUG-028 — `WorkoutAPI.start` Spreads `...sessionData` After Default `exercise_name`
- **Bug ID:** BUG-028
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/lib/api/index.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/index.ts#L302-L312) (`WorkoutAPI.start`)
  - Added [src/lib/api/__tests__/workoutApi.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/__tests__/workoutApi.test.ts) (2 tests)
- **Changes Implemented:**
  - Moved `...sessionData` before `user_id`, `exercise_name`, `started_at`, and `status` in `WorkoutAPI.start` so caller `undefined` keys (or spoofed `user_id`) cannot overwrite defaults.
  - Resolved `exercise_name` via `sessionData.exercise_name?.trim() || sessionData.title?.trim() || 'Workout'` and preserved intentional valid overrides for `exercise_name`, `started_at`, and `status`.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **17/17** test files, **74/74** tests (including 2 new tests in `workoutApi.test.ts`).
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-028` (`BUG-029`, `BUG-086`, `BUG-087` remain queued in `BUG_FIX_PROMPTS.md`).


## BUG-029, BUG-086, BUG-087, BUG-033, BUG-034 — Batched Fix Summary (User-Authorized 5-Bug Batch)
- **Bug IDs:** `BUG-029`, `BUG-086`, `BUG-087`, `BUG-033`, `BUG-034`
- **Status:** ALL 5 FIXED AND VERIFIED (frontend/API/tests verified locally; migration `20261213151000` push awaits Supabase deployment approval)
- **Files Modified / Added:**
  - Added [supabase/migrations/20261213151000_make_workout_sessions_completed_at_nullable.sql](file:///C:/Users/tanis/Desktop/fithack-final/supabase/migrations/20261213151000_make_workout_sessions_completed_at_nullable.sql) (`BUG-086`)
  - Modified [src/integrations/supabase/types.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/integrations/supabase/types.ts#L1217-L1275) (`completed_at: string | null`, `BUG-086`)
  - Modified [src/lib/api/index.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/index.ts) (removed `as unknown as SupabaseClient<Database>` cast (`BUG-087`), set `completed_at: null` for `'in_progress'` sessions in `WorkoutAPI.start` & `completed_at: endTime` in `WorkoutAPI.complete` (`BUG-086`), filtered `WorkoutAPI.getHistory` by `status = 'completed'`, added `ProfileAPI.getById`, `WorkoutAPI.logCompletedSession`, and `WorkoutAPI.getCompletedSessionsSince` (`BUG-029`))
  - Modified [src/pages/Workout.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Workout.tsx), [src/pages/Progress.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Progress.tsx), and [src/pages/Dashboard.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Dashboard.tsx) to consume the shared `WorkoutAPI` and `ProfileAPI` layer (`BUG-029`)
  - Modified [src/utils/emailService.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/emailService.ts), [src/pages/Checkout.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/Checkout.tsx), and [.env.example](file:///C:/Users/tanis/Desktop/fithack-final/.env.example) (added recipient email validation & `import.meta.env.DEV` log guards in `sendDelayedWelcomeEmail` (`BUG-033`), removed client-side `sendOrderConfirmationEmail` fallback & `VITE_EMAILJS_ORDER_TEMPLATE_ID` (`BUG-034`))
  - Modified [src/lib/api/__tests__/workoutApi.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/lib/api/__tests__/workoutApi.test.ts), [src/pages/__tests__/Progress.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/Progress.test.tsx), [src/pages/__tests__/Checkout.test.tsx](file:///C:/Users/tanis/Desktop/fithack-final/src/pages/__tests__/Checkout.test.tsx), and added [src/utils/__tests__/emailService.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/utils/__tests__/emailService.test.ts) (2 tests)
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **18/18** test files, **76/76** tests.
  - `npm run build` (`vite build`): Passed (`✓ built in 2m 20s`).
- **Verification Status:** Verified locally in repository.
- **Remaining Concerns:** Live Postgres execution of `20261213151000` awaits Supabase migration push/deployment approval; `.github/workflows/ci-cd.yml` env/CI cleanup stays queued in Part 7 (`BUG-074`).


## BUG-025 — `mapConfig.ts` Reads `google.maps.MapTypeId.ROADMAP` Synchronously
- **Bug ID:** BUG-025
- **Status:** FIXED AND VERIFIED
- **Files Modified / Added:**
  - Modified [src/config/mapConfig.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/config/mapConfig.ts#L209-L212) (`getMapOptions`)
  - Added [src/config/__tests__/mapConfig.test.ts](file:///C:/Users/tanis/Desktop/fithack-final/src/config/__tests__/mapConfig.test.ts) (2 tests)
- **Changes Implemented:**
  - Replaced direct `google.maps.MapTypeId.ROADMAP` evaluation in `getMapOptions` with `typeof google !== 'undefined' ? (google.maps?.MapTypeId?.ROADMAP ?? 'roadmap') : 'roadmap'`, preventing `ReferenceError: google is not defined` before Google Maps JS SDK loads while preserving `@types/google.maps` typing.
  - Added Vitest Node-environment unit tests covering both undefined `google` fallback (`'roadmap'`) and loaded `google.maps.MapTypeId.ROADMAP`.
- **Tests Performed & Results:**
  - `npm run typecheck` (`tsc -b --noEmit`): Passed (`0` errors).
  - `npm run lint` (`eslint .`): Passed (`0` errors, `7` pre-existing `react-refresh/only-export-components` warnings in `src/components/ui/*`).
  - `npm test` (`vitest run`): Passed — **19/19** test files, **78/78** tests (following an isolated transient Vitest forks worker startup timeout in the earlier chained run).
- **Verification Status:** Verified locally.
- **Remaining Concerns:** None for `BUG-025`.
