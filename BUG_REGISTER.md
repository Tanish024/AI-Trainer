# Complete Project Bug Register — AI-Trainer

## Phase 1: Project Architecture & Functional Overview

**AI-Trainer** (`AI-FIT-SYNC`) is a React 18 + TypeScript + Vite single-page application paired with Supabase (PostgreSQL + Auth + Storage + Deno Edge Functions), MediaPipe PoseLandmarker / TensorFlow.js MoveNet computer vision, Web Speech API (`speechSynthesis`) voice coaching, Google Maps/Places gym lookup, and a supplement e-commerce checkout flow.

### Architectural Layers
- **Entry & Routing (`src/main.tsx`, `src/App.tsx`, `src/pages/*`):** Lazy-loaded pages wrapped in `QueryClientProvider`, `TooltipProvider`, `BrowserRouter`, and `ErrorBoundary`, with floating `FitnessChatbot` and `FeedbackButton` overlays.
- **Computer Vision & Biomechanics (`src/analysis/*`, `src/hooks/usePose*.ts`, `src/hooks/useVoiceCoach.ts`, `src/hooks/useConcurrentPoseProcessor.ts`, `src/hooks/useYouTubePoseTracking.ts`, `src/utils/pose*.ts`, `src/components/poseMatch/*`):** Dual-backend pose detector (`@mediapipe/tasks-vision` WASM with GPU->CPU delegate fallback and dynamic `@tensorflow-models/pose-detection` MoveNet fallback) driving a deterministic rep/hold state machine (`poseEngine.ts`), per-joint angle accuracy scorer (`exerciseAngles.ts`), animated reference canvas (`IdealPoseCanvas.tsx`), Web Speech voice coach (`useVoiceCoach.ts`), live trainer comparison (`PoseMatch.tsx`), and calibration view (`ExerciseFormAccuracy.tsx`).
- **Backend & Persistence (`supabase/migrations/*`, `supabase/functions/send-order-confirmation/index.ts`, `src/integrations/supabase/*`, `src/lib/api/index.ts`):** Postgres schema with RLS policies, triggers for streaks/achievements/PRs/notifications, atomic `create_supplement_order` RPC, and Deno Edge Function dispatching order confirmation emails via Resend after verifying against Postgres.
- **Supplements Store (`src/data/supplements.ts`, `src/utils/cartStorage.ts`, `src/utils/emailService.ts`, `src/pages/Supplements*.tsx`, `Checkout.tsx`):** Static 6-product catalog, `localStorage` (`supp_cart`) persistence, atomic Supabase RPC checkout, and Edge Function + optional EmailJS confirmation.
- **Gym Locator & Utilities (`src/config/mapConfig.ts`, `src/services/*`, `src/hooks/useGeolocation.ts`, `usePlaces.ts`, `src/components/maps/*`, `src/components/gym/*`):** `@googlemaps/react-wrapper` (`MapWrapper`), `PlacesService`, geolocation hooks, and interactive markers/InfoWindows.

### Verified Baseline Health Checks
- `npm test` (`vitest run`): Passed — 4 test files, 31 tests (`poseAnalysis.test.ts` 11, `cartStorage.test.ts` 6, `useVoiceCoach.test.ts` 7, `IdealPoseCanvas.test.tsx` 7).
- `npm run typecheck` (`tsc -b --noEmit` with `strictNullChecks: true`): Passed — 0 errors.
- `npm run lint` (`eslint .`): Passed — 0 errors, 7 warnings (all `react-refresh/only-export-components` in `src/components/ui/*`).

---

## Phase 3: Complete Bug Register

### BUG-001: Direct Client INSERT Policies Still Expose `orders` and `order_items`
- **Bug ID:** BUG-001
- **Category:** Supabase & Backend / Security
- **Severity:** CRITICAL
- **Exact File Path:** `supabase/migrations/202510090115_create_orders.sql` (L41-L43, L65-L67); related `supabase/migrations/20261206000000_reconcile_schema_and_harden_rls.sql` (L182-L183), `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql`
- **Affected Function / Component:** RLS policies `orders_insert_self`, `order_items_insert_by_order`
- **Detailed Explanation:** Although `20261208000000` introduced the `SECURITY DEFINER` RPC `create_supplement_order` to validate catalog prices server-side, the legacy client `INSERT` RLS policies on `orders` and `order_items` were never dropped.
- **Root Cause:** Missing `DROP POLICY IF EXISTS orders_insert_self ON public.orders` and `DROP POLICY IF EXISTS order_items_insert_by_order ON public.order_items` in the PR 6 migration.
- **Expected Behavior:** Only `create_supplement_order` (or service role) should be able to insert rows into `orders` and `order_items`.
- **Actual Behavior:** Any `anon` or `authenticated` PostgREST caller can directly insert arbitrary `orders` (`total = 0.01`) and `order_items`.
- **Why the Issue Occurs:** `orders_insert_self` (`auth.uid() = user_id or user_id is null`) and `order_items_insert_by_order` (`can_insert_order_item(order_id)`) remain active in PostgreSQL.
- **Possible Consequences:** Price tampering, fraudulent $0.01 orders passing database verification in `send-order-confirmation`, and database spam.
- **Dependencies:** BUG-133 (`can_insert_order_item` cleanup).
- **Recommended Solution:** Create a forward migration dropping `orders_insert_self` and `order_items_insert_by_order` (and `REVOKE INSERT` from `anon, authenticated` if appropriate).
- **How the Fix Should Be Tested:** Attempt direct `supabase.from('orders').insert(...)` as `anon` and `authenticated`; verify HTTP 403 / RLS error `42501`, while `supabase.rpc('create_supplement_order', ...)` succeeds.

### BUG-002: Unscoped `SECURITY DEFINER` RPCs Allow Cross-User Private Data Access
- **Bug ID:** BUG-002
- **Category:** Supabase & Backend / Authorization
- **Severity:** CRITICAL
- **Exact File Path:** `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L337-L398, L400-L440, L485-L519, L521-L556)
- **Affected Function / Component:** `get_user_workout_stats`, `get_recommended_exercises`, `get_friends_leaderboard`, `get_global_leaderboard`
- **Detailed Explanation:** All four RPCs are `SECURITY DEFINER` (bypassing RLS) without verifying `auth.uid() IS NOT DISTINCT FROM user_uuid` or restricting `PUBLIC` execute grants, and `get_global_leaderboard` ignores `profile_visibility`.
- **Root Cause:** Functions accept arbitrary `user_uuid` parameters and omit authorization checks and `REVOKE ALL FROM PUBLIC`; `get_global_leaderboard` only checks `show_on_leaderboard = true`.
- **Expected Behavior:** User-scoped RPCs should reject callers where `auth.uid() IS DISTINCT FROM user_uuid`, and `get_global_leaderboard` should filter `COALESCE(p.profile_visibility, 'public') = 'public'`.
- **Actual Behavior:** Any anonymous or authenticated user can supply another user's UUID and read their workout stats, fitness level, exercise history, and private friends list, or see `'private'` profiles on the global leaderboard.
- **Why the Issue Occurs:** PostgreSQL grants `EXECUTE` to `PUBLIC` on newly created functions by default and `SECURITY DEFINER` runs with owner privileges.
- **Possible Consequences:** Cross-tenant privacy breach (IDOR) exposing private workout metrics, streaks, and social graph data.
- **Dependencies:** BUG-132 (`update_system_stats`).
- **Recommended Solution:** Add `IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM user_uuid THEN RAISE EXCEPTION ...` inside `get_user_workout_stats`, `get_recommended_exercises`, and `get_friends_leaderboard`; filter `COALESCE(p.profile_visibility, 'public') = 'public'` in `get_global_leaderboard`; revoke `PUBLIC` and grant `EXECUTE` explicitly to `authenticated` (and `anon` only where intentional).
- **How the Fix Should Be Tested:** Call each user-scoped RPC as `anon` and as User A passing User B's UUID and verify authorization failure; verify private profiles do not appear in `get_global_leaderboard`.

### BUG-003: Order Confirmation Edge Function Fails Open When `SUPABASE_SERVICE_ROLE_KEY` Is Missing
- **Bug ID:** BUG-003
- **Category:** Supabase & Backend / Security
- **Severity:** HIGH
- **Exact File Path:** `supabase/functions/send-order-confirmation/index.ts` (L203-L238)
- **Affected Function / Component:** Edge Function handler / `verifyOrderInDatabase`
- **Detailed Explanation:** `if (supabaseUrl && serviceRoleKey)` wraps database order verification; if `SUPABASE_SERVICE_ROLE_KEY` is unset, verification is silently skipped and arbitrary caller payload emails are sent.
- **Root Cause:** Conditional bypass instead of fail-closed configuration check.
- **Expected Behavior:** The Edge Function should refuse to send order emails (HTTP 500) if `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing.
- **Actual Behavior:** Falls through to `renderHtml(verifiedPayload)` using untrusted client payload data.
- **Why the Issue Occurs:** Optional `if (supabaseUrl && serviceRoleKey)` guard treats server credentials as optional.
- **Possible Consequences:** Arbitrary email relay abuse via Resend if Edge Function secrets are misconfigured.
- **Dependencies:** BUG-064.
- **Recommended Solution:** Require `supabaseUrl` and `serviceRoleKey` at request start and return HTTP 500 `{ error: "Server configuration error" }` when missing.
- **How the Fix Should Be Tested:** Invoke Edge Function in a test environment with `SUPABASE_SERVICE_ROLE_KEY` unset and assert HTTP 500 and zero Resend API calls.

### BUG-004: `friendships` UPDATE Policy Allows Senders to Self-Accept Pending Requests
- **Bug ID:** BUG-004
- **Category:** Supabase & Backend / Authorization
- **Severity:** HIGH
- **Exact File Path:** `supabase/migrations/20251005174800_row_level_security.sql` (L356-L359)
- **Affected Function / Component:** `"Users can update own friendships"` RLS policy
- **Detailed Explanation:** The `UPDATE` policy permits both `user_id` (requester) and `friend_id` (recipient) to update any columns on a friendship row, letting a requester promote their own outgoing `'pending'` request to `'accepted'`.
- **Root Cause:** Symmetric `auth.uid() = user_id OR auth.uid() = friend_id` `USING` and `WITH CHECK` clauses without distinguishing status transitions or recipient role.
- **Expected Behavior:** Only the recipient (`auth.uid() = friend_id`) should be able to transition a `'pending'` request to `'accepted'`.
- **Actual Behavior:** Requester `user_id` can directly run `.update({ status: 'accepted' })` via Supabase REST client, gaining access to the recipient's `'friends'`-only data.
- **Why the Issue Occurs:** RLS policy checks row membership instead of state transition authority.
- **Possible Consequences:** Unauthorized access to friends-only `community_posts`, `workout_sessions`, and friend-scoped features.
- **Dependencies:** None.
- **Recommended Solution:** Restrict `friendships` `UPDATE` policy in a new migration so `auth.uid() = friend_id` (with `status` transitions enforced by policy/trigger, and `user_id`/`friend_id` immutable).
- **How the Fix Should Be Tested:** Authenticate as requester `user_id`, attempt `.update({ status: 'accepted' })` on a pending row, and assert failure; verify recipient `friend_id` succeeds.

### BUG-005: `Workout.tsx` `startWorkout()` Continues Even When Camera Permission Fails
- **Bug ID:** BUG-005
- **Category:** Pages / Error Handling & UX
- **Severity:** HIGH
- **Exact File Path:** `src/pages/Workout.tsx` (L502-L535, L761-L793)
- **Affected Function / Component:** `startCamera`, `startWorkout`
- **Detailed Explanation:** `startCamera()` catches `getUserMedia` errors internally and resolves `undefined`. `startWorkout()` awaits `startCamera()` without checking success and immediately starts the timer, detection loop, and `"Workout started"` toast/speech.
- **Root Cause:** `startCamera()` swallows failure into a `toast.error` and returns `Promise<void>` rather than `Promise<boolean>`.
- **Expected Behavior:** If camera initialization fails, `startWorkout()` should abort cleanly without activating workout state or voice coach prompts.
- **Actual Behavior:** Workout timer ticks, coach announces start, and detection spins over an empty video element while user sees conflicting success and error toasts.
- **Why the Issue Occurs:** No boolean return value or thrown error signaling camera setup failure.
- **Possible Consequences:** Broken UX and misleading session metrics (`0` reps / `0%` score).
- **Dependencies:** None.
- **Recommended Solution:** Have `startCamera()` return `Promise<boolean>` (`true` on stream ready, `false` on failure/unmount) and return early from `startWorkout()` when `false`.
- **How the Fix Should Be Tested:** Mock `getUserMedia` rejection (`NotAllowedError`) and verify `isActive` remains `false`, duration stays `0`, and `voiceCoach.speak("Workout started...")` is not called.

### BUG-006: `PoseMatch.tsx` `startTrainerCapture()` Leaks Stream on `vid.play()` Failure & Misses `ended` Handler
- **Bug ID:** BUG-006
- **Category:** Pages / Memory & Resource Leaks
- **Severity:** HIGH
- **Exact File Path:** `src/pages/PoseMatch.tsx` (L223-L256)
- **Affected Function / Component:** `startTrainerCapture`
- **Detailed Explanation:** When `getDisplayMedia` resolves and `await vid.play()` throws, `stream` tracks are never stopped; additionally, if the user stops screen sharing via the browser banner (`ended` event), `isTrainerCaptureActive` stays `true`.
- **Root Cause:** `trainerStreamRef.current` is not cleaned inside the `catch` block and no `track.addEventListener('ended', stopTrainerCapture)` listener is attached.
- **Expected Behavior:** Stream tracks stop immediately if `vid.play()` fails, and clicking browser "Stop sharing" cleanly invokes `stopTrainerCapture()`.
- **Actual Behavior:** Leaked active OS screen-capture stream on play failure, and stale capture UI when user clicks browser Stop Sharing.
- **Why the Issue Occurs:** Missing cleanup in error branch and missing `MediaStreamTrack` `ended` listener.
- **Possible Consequences:** Persistent OS screen-sharing privacy indicator and stuck trainer panel UI.
- **Dependencies:** None.
- **Recommended Solution:** Stop tracks in `catch`, clear `trainerStreamRef.current`, and attach/detach an `'ended'` listener on `stream.getVideoTracks()[0]`.
- **How the Fix Should Be Tested:** Mock `getDisplayMedia` + failing `vid.play()` to assert `track.stop()` is called; trigger track `'ended'` event and assert `isTrainerCaptureActive` resets to `false`.

### BUG-007: `PoseMatch.tsx` `jointDetails` Drops Valid `0°` Angles, Hardcodes Confidence, and Emits Missing-Joint Rows
- **Bug ID:** BUG-007
- **Category:** Pages / Business Logic
- **Severity:** HIGH
- **Exact File Path:** `src/pages/PoseMatch.tsx` (L281-L306)
- **Affected Function / Component:** `jointDetails` (`useMemo`)
- **Detailed Explanation:** `angleDifference` checks `userAngle && trainerAngle` (treating `0°` as falsy), `confidence` is hardcoded to `0.9`, and non-angle keys from `jointAccuracies` (`ankles` vs `leftElbow`, etc.) default to `0` (`0.0° vs 0.0°`).
- **Root Cause:** Mismatch between pluralized group keys in `jointAccuracies` (`shoulders`, `elbows`, `hips`, `knees`, `ankles`) and bilateral keys in `calculateJointAngles` (`leftShoulder`, `rightShoulder`, etc.), combined with truthiness checks.
- **Expected Behavior:** Map group keys cleanly to bilateral angles and real keypoint confidences, treat numeric `0°` as valid, and omit angle diff display when no angle exists.
- **Actual Behavior:** Every joint row shows `userAngle = 0`, `trainerAngle = 0`, `confidence = 0.9` in `EnhancedOutputSystem`.
- **Why the Issue Occurs:** Lookup `(u as Record<string, number | undefined>)[joint]` looks up `'shoulders'` on an object whose keys are `'leftShoulder'` / `'rightShoulder'`.
- **Possible Consequences:** Incorrect per-joint angle diagnostics shown to users in PoseMatch.
- **Dependencies:** BUG-022.
- **Recommended Solution:** Map `shoulders`/`elbows`/`hips`/`knees`/`ankles` cleanly to average or bilateral `left*`/`right*` angles and compute real average keypoint visibility confidence.
- **How the Fix Should Be Tested:** Render `PoseMatch` with sample user/trainer poses and assert non-zero `userAngle`, `trainerAngle`, `angleDifference`, and real confidence values in `jointDetails`.

### BUG-008: `ChartTooltipContent` Omits Legitimate `0` Values
- **Bug ID:** BUG-008
- **Category:** UI Primitives / Business Logic
- **Severity:** HIGH
- **Exact File Path:** `src/components/ui/chart.tsx` (L210)
- **Affected Function / Component:** `ChartTooltipContent`
- **Detailed Explanation:** `{item.value && (...)}` uses JS truthiness, hiding numeric `0` values (`sessions: 0`) in Recharts tooltips.
- **Root Cause:** Truthiness check instead of `undefined`/`null` check.
- **Expected Behavior:** Zero values (`0`) should display in the tooltip just like any positive number.
- **Actual Behavior:** Days with `0` sessions render an empty right-hand value slot in the tooltip.
- **Why the Issue Occurs:** `0 && <span...>` evaluates to `0` in JS, which React renders only if numeric? Wait — in JSX `{0 && <span>...</span>}` ACTUALLY renders literal `"0"` unstyled outside the `<span>` (or if boolean false, nothing), violating the formatted `<span>` layout!
- **Possible Consequences:** Broken tooltip formatting or omitted zero display on zero-workout days in `Progress.tsx`.
- **Dependencies:** None.
- **Recommended Solution:** Change L210 to `{item.value !== undefined && item.value !== null && (...)}`.
- **How the Fix Should Be Tested:** Render `ChartTooltipContent` with `payload={[{ name: 'sessions', value: 0, payload: {} }]}` and verify formatted `<span>0</span>` renders.

### BUG-009: Dead `LiveAccuracyMatcher` Code With Unsafe Property Dereferencing
- **Bug ID:** BUG-009
- **Category:** Utils & Services / Code Quality & Null Safety
- **Severity:** HIGH
- **Exact File Path:** `src/utils/liveAccuracyMatcher.ts` (L1-L444, L146, L264)
- **Affected Function / Component:** `LiveAccuracyMatcher.calculateLiveAccuracy`, `calculateAngleBasedAccuracy`, `calculateJointDetails`
- **Detailed Explanation:** `LiveAccuracyMatcher.calculateLiveAccuracy()` is unused dead code (`PoseMatch.tsx` only calls `.reset()`), and lines 146 and 264 access `trainerJoint.isValid` without verifying `trainerJoint` exists.
- **Root Cause:** Unchecked indexing `trainerAngles[jointName]` while looping over `Object.keys(userAngles)` plus orphaned legacy code after `useConcurrentPoseProcessor` took over.
- **Expected Behavior:** Either remove unused `LiveAccuracyMatcher` (and its unused `reset()` call in `PoseMatch.tsx`) or guard `if (!userJoint || !trainerJoint) continue`.
- **Actual Behavior:** 444 lines of dead code ship with potential `TypeError: Cannot read properties of undefined (reading 'isValid')` if invoked.
- **Why the Issue Occurs:** Leftover refactor artifact with missing undefined guard under `Record<string, ...>`.
- **Possible Consequences:** Runtime crash if reused, plus unnecessary bundle/maintenance overhead.
- **Dependencies:** BUG-059, BUG-091.
- **Recommended Solution:** Guard `trainerJoint` cleanly (or delete `src/utils/liveAccuracyMatcher.ts` and remove its usage from `PoseMatch.tsx`).
- **How the Fix Should Be Tested:** Run `npm run typecheck`, `npm run lint`, and confirm zero references or guarded joint lookups via unit tests.

### BUG-010: Missing Automated Test Coverage Across Core CV, Checkout, Maps & RLS Contracts
- **Bug ID:** BUG-010
- **Category:** Tests / QA
- **Severity:** HIGH
- **Exact File Path:** `src/**/__tests__/*`
- **Affected Function / Component:** Test suite (`poseAnalysis.test.ts`, `cartStorage.test.ts`, `useVoiceCoach.test.ts`, `IdealPoseCanvas.test.tsx`)
- **Detailed Explanation:** Only 4 unit test files (31 tests) exist; critical runtime modules (`usePoseDetection`, `useConcurrentPoseProcessor`, `poseAccuracy`, `poseUtils`, `Checkout`, `Progress`, `GymLocator`, `PlacesService`, `send-order-confirmation`, Supabase RLS/RPCs) have zero automated coverage.
- **Root Cause:** Initial test setup focused only on pose analysis math, cart storage, voice coach, and ideal canvas.
- **Expected Behavior:** Automated Vitest tests cover core pose utilities, detection hooks, page flows, service wrappers, and backend contracts.
- **Actual Behavior:** Regressions in `Workout.tsx`, `PoseMatch.tsx`, `PlacesService.ts`, `Checkout.tsx`, `Progress.tsx`, and Edge Functions cannot be caught by `npm test`.
- **Why the Issue Occurs:** Incomplete test pyramid expansion.
- **Possible Consequences:** Silent regressions on refactors or CI merges.
- **Dependencies:** BUG-129, BUG-130.
- **Recommended Solution:** Add focused Vitest unit/component suites for `poseUtils.ts`, `poseAccuracy.ts`, `usePoseDetection.ts`, `PlacesService.ts`, `Progress.tsx`, `Checkout.tsx`, and Edge Function payload helpers.
- **How the Fix Should Be Tested:** Run `npm test` and confirm all new suites pass cleanly in CI.

### BUG-011: Root `<html>` Missing `class="dark"` Disables Tailwind `dark:` Utilities & `.dark` Theme Tokens
- **Bug ID:** BUG-011
- **Category:** Config & Styles / UI
- **Severity:** MEDIUM
- **Exact File Path:** `index.html` (L2)
- **Affected Function / Component:** Root `<html>` element
- **Detailed Explanation:** `tailwind.config.ts` uses `darkMode: ["class"]` and `index.css` / `FitnessChatbot.tsx` / `chart.tsx` rely on `.dark`, yet `<html lang="en">` lacks `class="dark"`.
- **Root Cause:** Missing `dark` class on the HTML root element in a dark-themed application.
- **Expected Behavior:** `<html lang="en" class="dark">` activates `.dark` CSS variables and `dark:*` classes consistently.
- **Actual Behavior:** `.dark` CSS selectors never match in browser DOM.
- **Why the Issue Occurs:** `index.html` omitted the class while `:root` hardcoded dark page colors manually.
- **Possible Consequences:** Inconsistent light sidebar variables and broken `dark:` class styling in `FitnessChatbot.tsx` and `chart.tsx`.
- **Dependencies:** BUG-013, BUG-039, BUG-049.
- **Recommended Solution:** Add `class="dark"` to `<html>` in `index.html`.
- **How the Fix Should Be Tested:** Inspect `document.documentElement.classList.contains('dark')` and check computed `--sidebar-background` in browser DevTools.

### BUG-012: Relative `./favicon.ico` Breaks on Nested SPA Routes
- **Bug ID:** BUG-012
- **Category:** Config & Styles / Routing
- **Severity:** MEDIUM
- **Exact File Path:** `index.html` (L11)
- **Affected Function / Component:** `<link rel="icon" href="./favicon.ico">`
- **Detailed Explanation:** Using `./favicon.ico` resolves relative to the current path (e.g., `/supplements/product/favicon.ico`) on nested client routes.
- **Root Cause:** Relative dot-slash path instead of Vite `%BASE_URL%` token.
- **Expected Behavior:** Favicon loads properly on every nested route and GitHub Pages subpath.
- **Actual Behavior:** 404 request for favicon on nested routes like `/workout/plank` or `/supplements/product/1`.
- **Why the Issue Occurs:** Browser resolves `./` relative to `location.pathname` when SPA navigates or reloads on nested routes.
- **Possible Consequences:** Broken browser tab icon and unnecessary 404 console errors.
- **Dependencies:** None.
- **Recommended Solution:** Replace `href="./favicon.ico"` with `href="%BASE_URL%favicon.ico"`.
- **How the Fix Should Be Tested:** Run `npm run build`, inspect `dist/index.html`, and verify favicon resolves on `/workout/plank`.

### BUG-013: `src/index.css` `:root` Mixes Dark Page Tokens With Light `--sidebar-*` Tokens
- **Bug ID:** BUG-013
- **Category:** Config & Styles / UI
- **Severity:** MEDIUM
- **Exact File Path:** `src/index.css` (L12-L85, L91-L98)
- **Affected Function / Component:** `:root` and `.dark` CSS custom properties
- **Detailed Explanation:** `:root` sets dark background/foreground values (`240 10% 3.9%`) alongside light sidebar defaults (`0 0% 98%`), pushing dark sidebar variables only under `.dark`.
- **Root Cause:** Default shadcn CSS template pasted light sidebar tokens into `:root`.
- **Expected Behavior:** Default `:root` tokens and `.dark` tokens should match the dark theme consistently.
- **Actual Behavior:** Any sidebar component rendered without `.dark` receives bright white sidebar background on a dark page.
- **Why the Issue Occurs:** Mismatched theme migration from light shadcn defaults to dark `:root`.
- **Possible Consequences:** Visual flash/contrast mismatch in sidebar primitives.
- **Dependencies:** BUG-011.
- **Recommended Solution:** Move dark `--sidebar-*` values into `:root` alongside the dark theme tokens and ensure `<html class="dark">`.
- **How the Fix Should Be Tested:** Verify computed `--sidebar-background` matches dark theme with and without `.dark` class.

### BUG-014: Dead `prev === undefined` Check in `poseEngine.ts` `ema()`
- **Bug ID:** BUG-014
- **Category:** Computer Vision & Hooks / Code Quality
- **Severity:** MEDIUM
- **Exact File Path:** `src/analysis/poseEngine.ts` (L37-L39)
- **Affected Function / Component:** `ema`
- **Detailed Explanation:** `ema(prev: number, next: number, alpha: number)` checks `prev === undefined`, which is unreachable under `strictNullChecks: true` because `prev` is typed `number`.
- **Root Cause:** Legacy JS-style undefined check left behind after typing parameter as `number`.
- **Expected Behavior:** Clean signature and accurate nullability handling (`prev: number | undefined`).
- **Actual Behavior:** Dead ternary condition `prev === undefined ? next : ...` on a non-nullable `number`.
- **Why the Issue Occurs:** Type annotation does not match runtime check.
- **Possible Consequences:** Misleading code; silently hides missing-previous semantics if called with `undefined` via casts.
- **Dependencies:** None.
- **Recommended Solution:** Either accept `prev: number | undefined` cleanly or remove the unreachable check if `prev` is always a `number`.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `src/analysis/__tests__/poseAnalysis.test.ts`.

### BUG-015: `poseEngine.ts` Plank & Jumping-Jack Timestamp Checks Skip `0` and Omit Negative-Delta Clamp
- **Bug ID:** BUG-015
- **Category:** Computer Vision & Hooks / Edge Cases
- **Severity:** MEDIUM
- **Exact File Path:** `src/analysis/poseEngine.ts` (L230-L231, L240)
- **Affected Function / Component:** `createPoseEngine` (`update`)
- **Detailed Explanation:** Plank and jumping-jack branches use `if (st.lastTimestamp)` (skipping timestamp `0` if injected via `nowMs = 0`) and compute `now - st.lastTimestamp` without `Math.max(0, ...)` clamp (unlike L265).
- **Root Cause:** Truthiness check and inconsistent delta clamping across exercise branches.
- **Expected Behavior:** Check `st.lastTimestamp !== undefined` (or `!== null`) and clamp `Math.max(0, now - st.lastTimestamp)` uniformly across all exercises.
- **Actual Behavior:** Starting a simulation at `nowMs = 0` skips the first `dt` step; backwards clock jumps subtract from `bottomHoldMs`.
- **Why the Issue Occurs:** Copy-paste drift between dynamic flexion branch (L265) and plank/jumping-jack branches.
- **Possible Consequences:** Negative hold durations on clock skew or off-by-one step in `nowMs = 0` unit tests.
- **Dependencies:** None.
- **Recommended Solution:** Extract `const dt = st.lastTimestamp !== undefined ? Math.max(0, now - st.lastTimestamp) : 0;` once before the `if/else` exercise branches.
- **How the Fix Should Be Tested:** Add unit test passing `nowMs = 0` then `nowMs = 100` for plank/jumping-jack, plus backwards timestamp protection test.

### BUG-016: `use-toast.ts` Excessively Long Remove Delay & Un-cleared Timeout Queue
- **Bug ID:** BUG-016
- **Category:** Computer Vision & Hooks / Memory Management
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/use-toast.ts` (L6, L54-L66)
- **Affected Function / Component:** `TOAST_REMOVE_DELAY`, `addToRemoveQueue`
- **Detailed Explanation:** `TOAST_REMOVE_DELAY` is `1000000` (~16.7 minutes), keeping dismissed toast payloads in React state memory, and `addToRemoveQueue` exits early if `toastId` already has a timer without refreshing it.
- **Root Cause:** Unmodified shadcn default delay constant and minimal timeout map handling.
- **Expected Behavior:** Dismissed toasts clean up within a few seconds (e.g., `5000ms`), and existing timers clear on explicit `REMOVE_TOAST`.
- **Actual Behavior:** Dismissed toasts remain allocated in memory for 16+ minutes.
- **Why the Issue Occurs:** Hardcoded `1000000` constant.
- **Possible Consequences:** Stale dismissed toast buildup in long sessions.
- **Dependencies:** None.
- **Recommended Solution:** Reduce `TOAST_REMOVE_DELAY` to `5000` and clear the map entry/timer on `REMOVE_TOAST`.
- **How the Fix Should Be Tested:** Dispatch/dismiss toast under fake timers and verify removal from `state.toasts` after 5s.

### BUG-017: `useGeolocation.ts` Ignores `enableHighAccuracy`, `timeout`, and `maximumAge` Options
- **Bug ID:** BUG-017
- **Category:** Computer Vision & Hooks / API Contract
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/useGeolocation.ts` (L5-L11, L23, L46, L96)
- **Affected Function / Component:** `UseGeolocationOptions`, `useGeolocation`
- **Detailed Explanation:** `UseGeolocationOptions` declares `enableHighAccuracy`, `timeout`, and `maximumAge`, but `useGeolocation` never forwards them to `LocationService.getLocationWithFallback` or `watchPosition`.
- **Root Cause:** Options interface exposed fields that weren't wired to `LocationService` calls.
- **Expected Behavior:** Callers configuring `timeout`, `enableHighAccuracy`, or `maximumAge` have those `PositionOptions` respected by browser geolocation calls.
- **Actual Behavior:** Default `LocationService` options are always used silently.
- **Why the Issue Occurs:** Interface mismatch between hook and service wrapper.
- **Possible Consequences:** Surprising timeouts or coarse GPS accuracy when callers override options.
- **Dependencies:** BUG-030.
- **Recommended Solution:** Update `LocationService` methods (or `getCurrentLocation`/`watchPosition` options forwarding) to accept and pass `PositionOptions` from `useGeolocation`.
- **How the Fix Should Be Tested:** Unit test `useGeolocation` with mocked `navigator.geolocation` asserting forwarded `PositionOptions`.

### BUG-018: `usePlaces.ts` `searchRadius || radius` Treats `0` as Falsy
- **Bug ID:** BUG-018
- **Category:** Computer Vision & Hooks / Edge Cases
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/usePlaces.ts` (L59)
- **Affected Function / Component:** `searchGyms`
- **Detailed Explanation:** Uses `searchRadius || radius` instead of `searchRadius ?? radius`.
- **Root Cause:** Logical OR fallback on numeric parameter.
- **Expected Behavior:** Use nullish coalescing (`??`) and validate positive radius clearly.
- **Actual Behavior:** Passing `0` silently substitutes `10000`.
- **Why the Issue Occurs:** `0` is falsy in JS.
- **Possible Consequences:** Unexpected fallback radius behavior on explicit `0` input.
- **Dependencies:** None.
- **Recommended Solution:** Change L59 to `const searchRadiusValue = searchRadius ?? radius;`.
- **How the Fix Should Be Tested:** Verify `searchGyms(loc, 500)` uses `500` and `searchGyms(loc)` defaults to `radius`.

### BUG-019: `usePlaces.ts` Mutates Shared `PlacesService` Singleton Across Maps
- **Bug ID:** BUG-019
- **Category:** Computer Vision & Hooks / State Management
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/usePlaces.ts` (L35-L43)
- **Affected Function / Component:** `usePlaces`
- **Detailed Explanation:** Calls `PlacesService.getInstance().initialize(map)` whenever `map` mounts/changes, overwriting the global singleton's map reference if multiple map views exist.
- **Root Cause:** `PlacesService` uses a global singleton pattern rather than per-map instances.
- **Expected Behavior:** Each map/hook instance maintains its own `PlacesService` bound to its own `google.maps.Map`.
- **Actual Behavior:** Mounting a second map overwrites the first map's `PlacesService` target.
- **Why the Issue Occurs:** `PlacesService.getInstance()` shares one mutable `placesService` property globally.
- **Possible Consequences:** Cross-component interference if two maps render concurrently.
- **Dependencies:** BUG-088.
- **Recommended Solution:** Allow `new PlacesService()` per hook instance (`useRef` / `useState`) or pass `map` directly without mutating a shared singleton.
- **How the Fix Should Be Tested:** Mount two `usePlaces` hook instances with distinct mock maps and verify neither overwrites the other.

### BUG-020: `usePoseDetection.ts` `normalizeMoveNetPose` Uses `kp.x > 1` Scale Heuristic
- **Bug ID:** BUG-020
- **Category:** Computer Vision & Hooks / Math
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/usePoseDetection.ts` (L141-L155)
- **Affected Function / Component:** `normalizeMoveNetPose`
- **Detailed Explanation:** `kp.x > 1 ? kp.x / safeW : kp.x` leaves MoveNet pixel coordinates `<= 1.0` (e.g., `x = 0.8px` or `1.0px`) un-divided!
- **Root Cause:** Ambiguous heuristic trying to avoid double-normalizing instead of normalizing MoveNet pixel output unconditionally.
- **Expected Behavior:** Always divide MoveNet pixel keypoints by `safeW` and `safeH` (`kp.x / safeW`, `kp.y / safeH`).
- **Actual Behavior:** A keypoint at pixel `(0.9, 100)` on a `640x480` video becomes `(0.9, 0.208)` instead of `(0.0014, 0.208)`!
- **Why the Issue Occurs:** `> 1` check collides between small pixel positions `[0..1]` and normalized `[0..1]`.
- **Possible Consequences:** Keypoint teleportation near the top/left frame border when MoveNet fallback runs.
- **Dependencies:** BUG-037, BUG-055, BUG-062.
- **Recommended Solution:** Divide unconditionally by `safeW` and `safeH` in `normalizeMoveNetPose` (MoveNet always outputs pixel space on `HTMLVideoElement`/`HTMLCanvasElement`/`HTMLImageElement`).
- **How the Fix Should Be Tested:** Unit test `normalizeMoveNetPose` with pixel `(0.5, 0.5)` on `640x480` and verify `(0.5/640, 0.5/480)`.

### BUG-021: `useYouTubePoseTracking.ts` `captureTrainerPose` Hangs Forever If Capture Stalls or Aborts
- **Bug ID:** BUG-021
- **Category:** Computer Vision & Hooks / Async & Error Handling
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/useYouTubePoseTracking.ts` (L30-L37)
- **Affected Function / Component:** `captureTrainerPose`
- **Detailed Explanation:** `new Promise((resolve) => { video.onloadedmetadata = ... })` and `video.onplaying` have no `reject` path on `onerror`, `track.onended`, or timeout, causing `isCapturing` to remain stuck `true` indefinitely if the video stream never plays or ends early.
- **Root Cause:** Promises only listen to happy-path events without `onerror`, `ended`, or timeout rejection.
- **Expected Behavior:** Reject cleanly and stop tracks if video fails, stream ends, or readiness times out (e.g. 5s).
- **Actual Behavior:** `captureTrainerPose()` never resolves/rejects and `isCapturing` stays `true` forever if the user revokes sharing during setup.
- **Why the Issue Occurs:** Missing timeout and error/ended listeners on video and MediaStreamTrack.
- **Possible Consequences:** Stuck capturing spinner in `PoseMatch.tsx` YouTube panel.
- **Dependencies:** None.
- **Recommended Solution:** Wrap readiness waits with `onerror`, `track.onended`, and a timeout that rejects cleanly before `finally` stops tracks.
- **How the Fix Should Be Tested:** Mock `getDisplayMedia` with a stream that triggers `ended` before `playing` and verify `captureTrainerPose` resolves `null` with `isCapturing === false`.

### BUG-022: `useConcurrentPoseProcessor.ts` Compares Synthetic Cross-Ankle Geometry as Bilateral Ankle Flexion
- **Bug ID:** BUG-022
- **Category:** Computer Vision & Hooks / Biomechanics
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/useConcurrentPoseProcessor.ts` (L310); `src/utils/poseUtils.ts` (L130-L131)
- **Affected Function / Component:** `generateRealTimeFeedback`, `calculateJointAngles`
- **Detailed Explanation:** `poseUtils.ts` computes `leftAnkle` using `[knee, leftAnkle, rightAnkle]` (a triangle across both ankles) rather than ankle dorsiflexion (unavailable in 17-keypoint COCO without foot landmarks), yet `useConcurrentPoseProcessor.ts` scores it under `ankles`.
- **Root Cause:** 17-keypoint COCO/MoveNet model lacks heel/toe keypoints, so `poseUtils.ts` substituted opposite-ankle geometry.
- **Expected Behavior:** Either compute real ankle angle when heel/toe landmarks are mapped or omit `ankles` angle distortion / document it accurately as stance/ankle spread.
- **Actual Behavior:** Front/side stance changes swing `leftAnkle`/`rightAnkle` angles wildly (`0°–180°`), skewing `ankles` accuracy feedback in `PoseMatch`.
- **Why the Issue Occurs:** Cross-body landmark triple (`13-15-16`) conflates leg spacing with joint flexion.
- **Possible Consequences:** Inaccurate `ankles` accuracy percentages and coaching messages in `PoseMatch`.
- **Dependencies:** BUG-007.
- **Recommended Solution:** Exclude synthetic cross-ankle angle from joint flexion comparison (rely on landmark position similarity for ankles) or compute stance metric explicitly.
- **How the Fix Should Be Tested:** Compare poses with different camera yaw and verify `ankles` feedback no longer produces erratic angle swings.

### BUG-023: `useConcurrentPoseProcessor.ts` `smoothPose` Truthiness Check Skips Confidence `0`
- **Bug ID:** BUG-023
- **Category:** Computer Vision & Hooks / Edge Cases
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/useConcurrentPoseProcessor.ts` (L377)
- **Affected Function / Component:** `smoothPose`
- **Detailed Explanation:** `prevKp.score && kp.score ? ... : kp.score` skips smoothing when either `prevKp.score` or `kp.score` is `0`, leaving a sudden confidence drop to `0` unsmoothed while nonzero jumps get smoothed.
- **Root Cause:** Truthiness check (`score`) instead of `!== undefined`.
- **Expected Behavior:** Smooth confidence cleanly whenever both `prevKp.score !== undefined` and `kp.score !== undefined`.
- **Actual Behavior:** Confidence `0` bypasses EMA smoothing asymmetrically.
- **Why the Issue Occurs:** `0` is falsy in JS.
- **Possible Consequences:** Jittery confidence threshold flickering when keypoints dip to `0`.
- **Dependencies:** None.
- **Recommended Solution:** Update L377 to `typeof prevKp.score === 'number' && typeof kp.score === 'number' ? ... : kp.score`.
- **How the Fix Should Be Tested:** Unit test `smoothPose` with `kp.score = 0` and verify smoothed output equals `prevKp.score * (1 - alpha)`.

### BUG-024: `useConcurrentPoseProcessor.ts` `reset()` Fails to Reset Tick/Warmup/Timestamp Refs
- **Bug ID:** BUG-024
- **Category:** Computer Vision & Hooks / State Management
- **Severity:** MEDIUM
- **Exact File Path:** `src/hooks/useConcurrentPoseProcessor.ts` (L148-L157, L604-L631)
- **Affected Function / Component:** `reset`
- **Detailed Explanation:** `reset()` clears pose histories and state, but leaves `lastTrainerTick`, `lastUserTick`, `lastCompareTick`, `trainerWarmFrames`, `userWarmFrames`, `lastTrainerDetectTs`, and `lastUserDetectTs` untouched.
- **Root Cause:** Incomplete cleanup in `reset()`.
- **Expected Behavior:** Restarting a session via `reset()` resets warmup counters and timestamps so the first 10 frames get forced detection cleanly.
- **Actual Behavior:** Warmup detection is skipped on restarted sessions.
- **Why the Issue Occurs:** Only pose history/state refs were reset when `reset()` was written.
- **Possible Consequences:** Delayed initial pose acquisition after restarting/switching streams in `PoseMatch`.
- **Dependencies:** None.
- **Recommended Solution:** Reset all tick, warmup, and detection timestamp refs inside `reset()` (and verify `stopConcurrentProcessing` / `reset` parity).
- **How the Fix Should Be Tested:** Run `reset()` after mocked detections and confirm `warmFrames` and `lastDetectTs` refs reset to `0`.

### BUG-025: `mapConfig.ts` Reads `google.maps.MapTypeId.ROADMAP` Synchronously
- **Bug ID:** BUG-025
- **Category:** Utils & Services / Initialization
- **Severity:** MEDIUM
- **Exact File Path:** `src/config/mapConfig.ts` (L209)
- **Affected Function / Component:** `getMapOptions` / `MAP_OPTIONS`
- **Detailed Explanation:** `google.maps.MapTypeId.ROADMAP` throws `ReferenceError: google is not defined` if called before the Google Maps JS SDK finishes loading.
- **Root Cause:** Direct namespace dereference without guard or string literal fallback.
- **Expected Behavior:** Safely use `'roadmap'` or `typeof google !== 'undefined' ? google.maps?.MapTypeId?.ROADMAP : 'roadmap'`.
- **Actual Behavior:** Hard runtime crash if `getMapOptions` is ever invoked outside `MapWrapper`.
- **Why the Issue Occurs:** Assumes `window.google.maps` is always loaded globally.
- **Possible Consequences:** Crash in tests or unguarded previews.
- **Dependencies:** None.
- **Recommended Solution:** Replace with `'roadmap'` (standard `google.maps.MapTypeId` string value) or `typeof google !== 'undefined' ? google.maps?.MapTypeId?.ROADMAP ?? 'roadmap' : 'roadmap'`.
- **How the Fix Should Be Tested:** Import and call `getMapOptions()` in Node/Vitest where `google` is undefined and assert no throw.

### BUG-026: Dead `GYM_SEARCH_CONFIG.fields` Configuration in `mapConfig.ts`
- **Bug ID:** BUG-026
- **Category:** Utils & Services / Dead Code
- **Severity:** MEDIUM
- **Exact File Path:** `src/config/mapConfig.ts` (L159-L171)
- **Affected Function / Component:** `GYM_SEARCH_CONFIG.fields`
- **Detailed Explanation:** `GYM_SEARCH_CONFIG.fields` declares Place Details fields (`name`, `reviews`, etc.), yet `PlacesService.getGymDetails` passes its own hardcoded `fields` array.
- **Root Cause:** Duplicated configuration that was never wired into `PlacesService.ts`.
- **Expected Behavior:** Single source of truth for Places fields used by `PlacesService`.
- **Actual Behavior:** `GYM_SEARCH_CONFIG.fields` is unused dead config.
- **Why the Issue Occurs:** Disconnected config constant vs service implementation.
- **Possible Consequences:** Developers editing `GYM_SEARCH_CONFIG.fields` have no effect on API billing or returned fields.
- **Dependencies:** None.
- **Recommended Solution:** Wire `GYM_SEARCH_CONFIG.fields` into `PlacesService.getGymDetails()` or remove the unused config property.
- **How the Fix Should Be Tested:** Grep references to `GYM_SEARCH_CONFIG.fields` and confirm single source of truth.

### BUG-027: `UserProfileAPI.uploadAvatar` Doubles `'avatars/avatars/...'` Storage Path
- **Bug ID:** BUG-027
- **Category:** Utils & Services / Storage
- **Severity:** MEDIUM
- **Exact File Path:** `src/lib/api/index.ts` (L82-L86)
- **Affected Function / Component:** `UserProfileAPI.uploadAvatar`
- **Detailed Explanation:** Uploads `filePath = 'avatars/${user.id}/${Date.now()}.${fileExt}'` inside `supabase.storage.from('avatars')`, producing bucket object path `avatars/avatars/<uid>/...`.
- **Root Cause:** Prefix `'avatars/'` redundantly included inside bucket `'avatars'`.
- **Expected Behavior:** Object path inside bucket `'avatars'` should be `${user.id}/${Date.now()}.${fileExt}` (so Storage folder RLS policies matching `(storage.foldername(name))[1] = auth.uid()::text` work).
- **Actual Behavior:** First folder segment is `'avatars'` instead of `user.id`, breaking standard Supabase Storage per-user folder RLS!
- **Why the Issue Occurs:** Redundant bucket name in object key.
- **Possible Consequences:** Storage upload authorization failures if bucket RLS restricts folder `[1]` to `auth.uid()`.
- **Dependencies:** None.
- **Recommended Solution:** Change `filePath` to `` `${user.id}/${Date.now()}.${fileExt}` ``.
- **How the Fix Should Be Tested:** Inspect generated `filePath` and verify first path segment equals `user.id`.

### BUG-028: `WorkoutAPI.start` Spreads `...sessionData` After Default `exercise_name`
- **Bug ID:** BUG-028
- **Category:** Utils & Services / Data Consistency
- **Severity:** MEDIUM
- **Exact File Path:** `src/lib/api/index.ts` (L300-L306)
- **Affected Function / Component:** `WorkoutAPI.start`
- **Detailed Explanation:** Places `...sessionData` *after* `exercise_name: sessionData.exercise_name ?? sessionData.title ?? 'Workout'`, `started_at`, and `status: 'in_progress'`. Passing `{ exercise_name: undefined }` overwrites the fallback!
- **Root Cause:** Object spread order puts caller overrides after computed defaults.
- **Expected Behavior:** Spread `...sessionData` first (or omit `undefined` keys) and apply `exercise_name`, `started_at`, `status` defaults cleanly.
- **Actual Behavior:** Explicit `undefined` property overrides `exercise_name` fallback back to `undefined`/`null`.
- **Why the Issue Occurs:** JS object spread overwrites earlier keys even when value is `undefined`.
- **Possible Consequences:** Missing `exercise_name` in started sessions when callers construct `{ exercise_name: maybeUndefined }`.
- **Dependencies:** None.
- **Recommended Solution:** Put `...sessionData` before computed defaults or explicitly assign `exercise_name: sessionData.exercise_name ?? sessionData.title ?? 'Workout'` after spread.
- **How the Fix Should Be Tested:** Unit test `WorkoutAPI.start({ exercise_name: undefined })` and verify inserted payload carries `'Workout'`.

### BUG-029: Centralized `src/lib/api/index.ts` Wrapper Largely Bypassed by Pages
- **Bug ID:** BUG-029
- **Category:** Utils & Services / Architecture
- **Severity:** MEDIUM
- **Exact File Path:** `src/lib/api/index.ts` (L1-L1064)
- **Affected Function / Component:** `WorkoutAPI`, `UserProfileAPI`, `AnalyticsAPI`, `SocialAPI`
- **Detailed Explanation:** Core pages (`Workout.tsx`, `Progress.tsx`, `Dashboard.tsx`) query `supabase` directly instead of `src/lib/api/index.ts`, leaving two divergent data-access layers (e.g., `WorkoutAPI.start/complete` sets `status: 'in_progress'`, `Workout.tsx` inserts minimal rows directly).
- **Root Cause:** Incremental page development bypassing the shared API service.
- **Expected Behavior:** Pages and API layer should agree on one canonical workout/profile access pattern without unused/divergent helpers.
- **Actual Behavior:** `SocialAPI`, `NotificationAPI`, `ExerciseAPI`, `AnalyticsAPI`, `ProgressAPI` are mostly uncalled, increasing drift risk.
- **Why the Issue Occurs:** Legacy scaffolding vs direct Supabase client usage in pages.
- **Possible Consequences:** Schema drift and subtle bugs like `Achievements.tsx` reading `WorkoutAPI.getHistory` while `Workout.tsx` writes differently.
- **Dependencies:** BUG-051, BUG-060, BUG-062.
- **Recommended Solution:** Either route `Workout.tsx`, `Progress.tsx`, and `Dashboard.tsx` through unified `src/lib/api/index.ts` helpers or prune unused API namespaces.
- **How the Fix Should Be Tested:** Verify all active pages share one consistent query/insert contract and run `npm run typecheck` + `npm test`.

### BUG-030: `LocationService.watchPosition` Swallows Geolocation Errors Silently
- **Bug ID:** BUG-030
- **Category:** Utils & Services / Error Handling
- **Severity:** MEDIUM
- **Exact File Path:** `src/services/LocationService.ts` (L112-L115)
- **Affected Function / Component:** `LocationService.watchPosition`
- **Detailed Explanation:** Error callback only calls `console.error(...)` without forwarding the error to `useGeolocation` or callers.
- **Root Cause:** No `onError` callback parameter in `watchPosition`.
- **Expected Behavior:** Callers watching GPS updates should receive permission/timeout errors to update UI error state.
- **Actual Behavior:** Watching silently fails in the background with only a console log.
- **Why the Issue Occurs:** `watchPosition` signature only accepts `callback: (location: LatLng) => void`.
- **Possible Consequences:** Users with revoked permissions during watch never see a location error alert.
- **Dependencies:** BUG-017.
- **Recommended Solution:** Add optional `onError?: (error: Error) => void` and `options?: PositionOptions` parameters to `watchPosition`, and wire `setError` in `useGeolocation.ts`.
- **How the Fix Should Be Tested:** Mock `navigator.geolocation.watchPosition` error callback and verify `onError` receives formatted message.

### BUG-031: `PlacesService.getReviewsUrl` Lacks `encodeURIComponent`
- **Bug ID:** BUG-031
- **Category:** Utils & Services / URL Safety
- **Severity:** MEDIUM
- **Exact File Path:** `src/services/PlacesService.ts` (L260-L262)
- **Affected Function / Component:** `PlacesService.getReviewsUrl`
- **Detailed Explanation:** Interpolates raw `placeId` into `https://www.google.com/maps/place/?q=place_id:${placeId}` without `encodeURIComponent(placeId)`.
- **Root Cause:** Unencoded template string interpolation.
- **Expected Behavior:** Encode `placeId` cleanly with `encodeURIComponent(placeId)` (matching `GymLocator.tsx` and `MembershipDetails.tsx`).
- **Actual Behavior:** Special query characters (`&`, `#`, spaces) could corrupt URL query parameters.
- **Why the Issue Occurs:** Missing URI component encoding.
- **Possible Consequences:** Broken external Google Maps links on non-standard IDs.
- **Dependencies:** None.
- **Recommended Solution:** Return `` `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}` ``.
- **How the Fix Should Be Tested:** Unit test `getReviewsUrl('a&b=c')` and verify `'a%26b%3Dc'`.

### BUG-032: `PlacesService.ts` Emits Unconditional Production `console.log` Calls
- **Bug ID:** BUG-032
- **Category:** Utils & Services / Hygiene
- **Severity:** MEDIUM
- **Exact File Path:** `src/services/PlacesService.ts` (L36, L47, L51, L88, L251)
- **Affected Function / Component:** `PlacesService`
- **Detailed Explanation:** Five `console.log` debug statements run unconditionally in production builds.
- **Root Cause:** Ungated development debugging logs.
- **Expected Behavior:** Gate diagnostic logs behind `if (import.meta.env.DEV)` or remove them.
- **Actual Behavior:** Noisy console logs in production browser console on every gym search.
- **Why the Issue Occurs:** Missing `DEV` environment guard.
- **Possible Consequences:** Console clutter and minor diagnostic info leakage.
- **Dependencies:** None.
- **Recommended Solution:** Remove or gate all `console.log` calls with `if (import.meta.env.DEV)`.
- **How the Fix Should Be Tested:** Search `PlacesService.ts` for unguarded `console.log`.

### BUG-033: `sendDelayedWelcomeEmail` Lacks Email Format Check & Logs in Production
- **Bug ID:** BUG-033
- **Category:** Utils & Services / Validation & Hygiene
- **Severity:** MEDIUM
- **Exact File Path:** `src/utils/emailService.ts` (L48-L77, L69)
- **Affected Function / Component:** `sendDelayedWelcomeEmail`
- **Detailed Explanation:** Does not validate `params.to_email` syntax before scheduling `emailjs.send`, and logs `'Welcome email sent successfully!'` unconditionally in production (L69).
- **Root Cause:** Missing regex/format validation and unguarded `console.log`.
- **Expected Behavior:** Validate email format cleanly before scheduling timer and gate `console.log` under `import.meta.env.DEV`.
- **Actual Behavior:** Sends invalid recipient strings to EmailJS API and logs to production console.
- **Why the Issue Occurs:** Trusting caller parameters without guard.
- **Possible Consequences:** Unnecessary failed EmailJS quota calls.
- **Dependencies:** None.
- **Recommended Solution:** Check valid email format before setting timer and wrap L69 with `if (import.meta.env.DEV)`.
- **How the Fix Should Be Tested:** Call `sendDelayedWelcomeEmail({ to_email: 'invalid', user_name: 'A' }, 0)` and assert `emailjs.send` is not invoked.

### BUG-034: `Checkout.tsx` Falls Back to Client-Side EmailJS If Server Order Email Fails
- **Bug ID:** BUG-034
- **Category:** Utils & Services / Security & Architecture
- **Severity:** MEDIUM
- **Exact File Path:** `src/utils/emailService.ts` (L83-L118); `src/pages/Checkout.tsx` (L159-L181)
- **Affected Function / Component:** `sendOrderConfirmationEmail`
- **Detailed Explanation:** After calling Supabase Edge Function `send-order-confirmation`, `Checkout.tsx` falls back to sending order confirmation via browser EmailJS (`VITE_EMAILJS_PUBLIC_KEY`).
- **Root Cause:** Legacy client-side EmailJS fallback kept alongside Resend Edge Function.
- **Expected Behavior:** Transactional order emails should be sent strictly server-side from verified DB orders (with clear user notice if server email failed).
- **Actual Behavior:** Client browser exposes template ID/public key and triggers client-side email dispatch on Edge Function failure.
- **Why the Issue Occurs:** Dual email transport paths.
- **Possible Consequences:** Client EmailJS template abuse and inconsistent email formatting vs Resend HTML.
- **Dependencies:** BUG-003, BUG-064.
- **Recommended Solution:** Remove client-side EmailJS order confirmation fallback (keep `sendOrderConfirmationEmail` removed or server-only) once Edge Function Resend secrets are configured, or clearly mark it as optional dev fallback.
- **How the Fix Should Be Tested:** Verify Checkout relies on `send-order-confirmation` and handles Edge Function failure with `emailWarning: true` cleanly.

### BUG-035: `poseUtils.ts` `torsoLean` Always Uses Left Hip When Both Hips Are Visible
- **Bug ID:** BUG-035
- **Category:** Utils & Services / Biomechanics
- **Severity:** MEDIUM
- **Exact File Path:** `src/utils/poseUtils.ts` (L134)
- **Affected Function / Component:** `calculateJointAngles`
- **Detailed Explanation:** `torsoLean: hip.left` ignores `hip.right` even if the right side faces the camera cleanly and has higher confidence than left!
- **Root Cause:** Hardcoded `.left` instead of averaging or picking higher-confidence side.
- **Expected Behavior:** Compute `torsoLean` using the higher-confidence hip or average of valid `hip.left` and `hip.right`.
- **Actual Behavior:** If left confidence is `0.46` (just above `0.45` occlusion threshold) and right is `0.98`, noisy left hip wins!
- **Why the Issue Occurs:** Direct assignment `torsoLean: hip.left`.
- **Possible Consequences:** Noisier `torsoLean` values when facing right side toward camera.
- **Dependencies:** None.
- **Recommended Solution:** Compute confidence-weighted or valid average of `hip.left` and `hip.right` for `torsoLean`.
- **How the Fix Should Be Tested:** Unit test `calculateJointAngles` with noisy left hip (`score: 0.46`) and clean right hip (`score: 0.99`) and verify `torsoLean` reflects accurate hip alignment.

### BUG-036: Inconsistent Missing-Score Defaults Across `poseUtils.ts` Angle Helpers
- **Bug ID:** BUG-036
- **Category:** Utils & Services / Consistency
- **Severity:** MEDIUM
- **Exact File Path:** `src/utils/poseUtils.ts` (L77, L162)
- **Affected Function / Component:** `tripletConfidence`, `calculateKeyExerciseAngles`
- **Detailed Explanation:** `tripletConfidence` (used by `calculateJointAngles` L77) defaults undefined `kp.score` to `1`, whereas `calculateKeyExerciseAngles` (L162) defaults undefined `kp.score` to `0` (`p1.score || 0`).
- **Root Cause:** Divergent nullish fallbacks between two functions in the same file.
- **Expected Behavior:** Both helpers should agree on missing `score` semantics (default `0` when absent on live predictions, or consistent helper).
- **Actual Behavior:** Keypoints missing `score` look 100% confident to `calculateJointAngles` (allowing occlusion fallback to mirror unconfident joints) while looking 0% confident to `calculateKeyExerciseAngles`.
- **Why the Issue Occurs:** `?? 1` vs `|| 0`.
- **Possible Consequences:** Inconsistent occlusion detection across `Workout.tsx` and `ExerciseFormAccuracy.tsx`.
- **Dependencies:** None.
- **Recommended Solution:** Standardize missing `score` fallback to `0` (`?? 0`) — and explicitly check `poseAnalysis.test.ts` synthetic keypoints set `score: 1` (or keep synthetic `IdealPoseCanvas` poses `kp()` with `score: 1`).
- **How the Fix Should Be Tested:** Run `npm test` (`poseAnalysis.test.ts`) and verify synthetic keypoint fixtures + missing-score edge case pass.

### BUG-037: `mirrorPoseX` Produces Negative Coordinates When `normalized = false` Without `width`
- **Bug ID:** BUG-037
- **Category:** Utils & Services / Math
- **Severity:** MEDIUM
- **Exact File Path:** `src/utils/poseUtils.ts` (L477-L485)
- **Affected Function / Component:** `mirrorPoseX`
- **Detailed Explanation:** `mirrorPoseX(pose, width, normalized = true)` uses `!normalized && width ? width - kp.x : 1 - kp.x`. If `normalized` is `false` and `width` is omitted/0, it falls back to `1 - kp.x` (yielding `-639` for pixel `640`).
- **Root Cause:** Silent fallback to `1 - kp.x` when `width` is missing in pixel mode.
- **Expected Behavior:** Throw or return unmodified pose (or require `width` via discriminated signature) when `normalized === false` without a positive `width`.
- **Actual Behavior:** Corrupts pixel poses with negative X coordinates silently.
- **Why the Issue Occurs:** Single conditional ternary handling two incompatible coordinate spaces.
- **Possible Consequences:** Off-screen inverted skeletons if a caller forgets `width` in pixel mode.
- **Dependencies:** BUG-020, BUG-055, BUG-062.
- **Recommended Solution:** Guard `if (!normalized) { if (!width || width <= 0) return pose; ... width - kp.x }` cleanly.
- **How the Fix Should Be Tested:** Unit test `mirrorPoseX` in both `normalized: true` and `normalized: false` modes with/without `width`.

### BUG-038: `BMICalculatorCard.tsx` Missing `htmlFor` Labels and `type="button"`
- **Bug ID:** BUG-038
- **Category:** Components / Accessibility
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/BMICalculatorCard.tsx` (L145, L151, L196, L220)
- **Affected Function / Component:** `BMICalculatorCard`
- **Detailed Explanation:** `<label>` elements on L151 and L196 lack `htmlFor` linking them to input IDs, and unit-toggle / action `<button>` elements on L145 and L220 omit `type="button"`.
- **Root Cause:** Standard accessibility attributes omitted during UI markup creation.
- **Expected Behavior:** Every label links via `htmlFor`/`id` and every non-submit button specifies `type="button"`.
- **Actual Behavior:** Screen readers cannot associate labels with inputs, and buttons default to `type="submit"` if wrapped in a form.
- **Why the Issue Occurs:** Omitted `htmlFor`, `id`, and `type="button"`.
- **Possible Consequences:** Accessibility regression and accidental form submits.
- **Dependencies:** None.
- **Recommended Solution:** Add matching `htmlFor`/`id` pairs on metric/imperial inputs and `type="button"` on all non-submit buttons.
- **How the Fix Should Be Tested:** Audit rendered DOM for label-input association and button `type`.

### BUG-039: `FitnessChatbot.tsx` Text Contrast Relies on `.dark` Class Missing From `index.html`
- **Bug ID:** BUG-039
- **Category:** Components / UI Contrast
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/FitnessChatbot.tsx` (L231)
- **Affected Function / Component:** `FitnessChatbot` `<input>`
- **Detailed Explanation:** Uses `text-gray-700 dark:text-gray-300` without `bg-background` or `html.dark`, rendering dark-gray text on default browser white/transparent input surface or dark card surface.
- **Root Cause:** Hardcoded Tailwind gray scale instead of theme token `bg-background text-foreground`.
- **Expected Behavior:** High-contrast `bg-background text-foreground` styling consistent with all shadcn inputs.
- **Actual Behavior:** Low contrast text in chat input field.
- **Why the Issue Occurs:** Missing theme tokens and missing `class="dark"` on root `<html>`.
- **Possible Consequences:** Hard-to-read chat input text.
- **Dependencies:** BUG-011.
- **Recommended Solution:** Replace `text-gray-700 dark:text-gray-300` with `bg-background text-foreground placeholder:text-muted-foreground`.
- **How the Fix Should Be Tested:** Visually inspect chatbot input contrast in browser.

### BUG-040: `GymCard.tsx` Uses Light-Theme Colors and Unsanitized `tel:` Links
- **Bug ID:** BUG-040
- **Category:** Components / UI & Input Hygiene
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/gym/GymCard.tsx` (L101, L130, L131, L145)
- **Affected Function / Component:** `GymCard`
- **Detailed Explanation:** Uses light-mode `text-gray-700` / `text-blue-600` on dark card surfaces, and interpolates `gym.phoneNumber` raw into `href="tel:${gym.phoneNumber}"`.
- **Root Cause:** Copy-pasted light-mode Tailwind utilities and unsanitized phone string.
- **Expected Behavior:** Use `text-muted-foreground` / `text-primary` tokens and strip non-dialable characters (`[^+\d()-]`) in `tel:`.
- **Actual Behavior:** Poor contrast on dark background and potential invalid URI characters in `tel:`.
- **Why the Issue Occurs:** Hardcoded light colors and direct string interpolation.
- **Possible Consequences:** Reduced readability and malformed phone URI links.
- **Dependencies:** None.
- **Recommended Solution:** Replace `text-gray-700`/`text-blue-600` with `text-muted-foreground`/`text-primary` and sanitize `gym.phoneNumber` for `tel:`.
- **How the Fix Should Be Tested:** Inspect rendered card contrast and `tel:` URI formatting.

### BUG-041: `GymList.tsx` Duplicates Distance Utilities & Uses Light-Theme Text
- **Bug ID:** BUG-041
- **Category:** Components / Code Duplication & Contrast
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/gym/GymList.tsx` (L35-L47, L78-L83, L147)
- **Affected Function / Component:** `calculateDistance`, `formatDistance`
- **Detailed Explanation:** Re-implements Haversine `calculateDistance` and `formatDistance` already exported by `src/utils/locationUtils.ts`, and uses light-mode `text-gray-500` on L147.
- **Root Cause:** Local helper duplication and hardcoded gray utility.
- **Expected Behavior:** Reuse `calculateDistance` / `formatDistance` from `@/utils/locationUtils` and use `text-muted-foreground`.
- **Actual Behavior:** Duplicate distance logic and low-contrast caption text.
- **Why the Issue Occurs:** Helpers added locally before/without importing `locationUtils.ts`.
- **Possible Consequences:** Divergent distance formatting behavior across components.
- **Dependencies:** None.
- **Recommended Solution:** Import from `@/utils/locationUtils` and replace `text-gray-500` with `text-muted-foreground`.
- **How the Fix Should Be Tested:** Verify `npm run typecheck`, `npm test`, and gym distance sorting.

### BUG-042: `GymInfoWindow.tsx` Renders Unvalidated `gym.website` Link
- **Bug ID:** BUG-042
- **Category:** Components / Security (XSS)
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/maps/GymInfoWindow.tsx` (L75)
- **Affected Function / Component:** `InfoWindowContent`
- **Detailed Explanation:** Passes `gym.website` directly to `<a href={gym.website}>` without validating `http:` or `https:` protocol, creating a `javascript:` URI XSS vector if untrusted data enters `Gym`.
- **Root Cause:** Unchecked URL scheme in JSX anchor `href`.
- **Expected Behavior:** Only render website anchor when URL parses cleanly with `https:` or `http:` protocol.
- **Actual Behavior:** Arbitrary URI scheme (`javascript:...` or `data:...`) executes if clicked.
- **Why the Issue Occurs:** Missing `getSafeExternalHttpUrl` guard (unlike `GymCard.tsx`).
- **Possible Consequences:** DOM-based XSS if untrusted place data is supplied.
- **Dependencies:** None.
- **Recommended Solution:** Extract shared `getSafeExternalHttpUrl` helper to `locationUtils.ts` and apply it in both `GymCard.tsx` and `GymInfoWindow.tsx`.
- **How the Fix Should Be Tested:** Unit test `getSafeExternalHttpUrl('javascript:alert(1)') === null` and `https://example.com`.

### BUG-043: `MapContainer.tsx` Production Console Logs & Stale Bounds Retry Closure
- **Bug ID:** BUG-043
- **Category:** Components / Logging & State
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/maps/MapContainer.tsx` (L40, L54, L62)
- **Affected Function / Component:** `handleMapLoad`, `handleMapMove`, `handleMapClick`
- **Detailed Explanation:** Logs unconditionally on L40 and L62 in production, and L54 registers `setRetryAction(() => onMapMove(bounds))` capturing stale `bounds` rather than reading live `map.getBounds()` on retry.
- **Root Cause:** Ungated `console.log` calls and closure capture in error retry registration.
- **Expected Behavior:** Gate logs behind `import.meta.env.DEV` and read `map?.getBounds()` dynamically when retrying.
- **Actual Behavior:** Production console clutter and stale bounds re-query on retry.
- **Why the Issue Occurs:** Capturing error-time argument directly in retry closure.
- **Possible Consequences:** Outdated map bounds searched on error recovery.
- **Dependencies:** None.
- **Recommended Solution:** Remove/DEV-gate logs and fetch current `map?.getBounds()` inside the retry callback.
- **How the Fix Should Be Tested:** Trigger `handleMapMove` error, pan map, call `retryLastAction()`, and verify latest bounds are used.

### BUG-044: `MarkerClusterer.tsx` Misnamed & Couples Markers to Gyms by Array Index
- **Bug ID:** BUG-044
- **Category:** Components / Architecture & Reliability
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/maps/MarkerClusterer.tsx` (L101-L103)
- **Affected Function / Component:** `MarkerClusterer`
- **Detailed Explanation:** Despite its name, `MarkerClusterer` creates individual unclustered `google.maps.Marker` objects and matches `markersRef.current` to `gyms[index]` across two `useEffect` hooks by array index rather than ID.
- **Root Cause:** Missing `@googlemaps/markerclusterer` integration and array-based marker storage instead of `Map<string, Marker>`.
- **Expected Behavior:** Key markers by `gym.id` / `gym.placeId` and either integrate clustering cleanly or rename accurately (`GymMarkersLayer`).
- **Actual Behavior:** Rendering 100+ gyms creates 100+ overlapping pins, and mismatched `gyms` ordering could misalign icons if effects ever drift.
- **Why the Issue Occurs:** Array `markersRef` paired with `[map, gyms]` and `[selectedGymId, gyms]` effects.
- **Possible Consequences:** Overlapping markers in dense cities and fragile selection updates.
- **Dependencies:** None.
- **Recommended Solution:** Store `Map<string, google.maps.Marker>` keyed by `gym.id` cleanly and clarify clustering/renaming.
- **How the Fix Should Be Tested:** Pass changing gym arrays / `selectedGymId` and confirm exact marker updates without stale index lookups.

### BUG-045: `ProductCard.tsx` Card `onKeyDown` Doesn't Check `e.target !== e.currentTarget`
- **Bug ID:** BUG-045
- **Category:** Components / Accessibility & Events
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/supplements/ProductCard.tsx` (L39-L44)
- **Affected Function / Component:** `handleCardKeyDown`
- **Detailed Explanation:** Pressing Enter/Space while focused on the nested `"Add"` `<Button>` inside `<Card>` fires both the button click AND bubbles up to `Card`'s `onKeyDown` handler, navigating away unexpectedly.
- **Root Cause:** Missing `if (e.target !== e.currentTarget) return;` guard before calling `handleCardClick()`.
- **Expected Behavior:** Pressing Enter/Space on the `"Add"` button should only add the product to cart, not navigate to the detail page.
- **Actual Behavior:** Keydown bubbles to `Card`, triggering unwanted navigation to `/supplements/product/:id`.
- **Why the Issue Occurs:** Event bubbling from child `<Button>` to parent `role="button"` `<Card>`.
- **Possible Consequences:** Keyboard users cannot quick-add items without navigating away.
- **Dependencies:** None.
- **Recommended Solution:** Add `if (e.target !== e.currentTarget) return;` at top of `handleCardKeyDown`.
- **How the Fix Should Be Tested:** Dispatch keyboard Enter on inner `<Button>` inside `ProductCard` and verify `navigate` is not called.

### BUG-046: `ConcurrentWebcamFeed.tsx` Clips `drawJointStatusIndicators` & Overlaps Preview Controls
- **Bug ID:** BUG-046
- **Category:** Components / Layout & Canvas
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/poseMatch/ConcurrentWebcamFeed.tsx` (L165-L196, L402-L408, L466)
- **Affected Function / Component:** `drawJointStatusIndicators`, PiP preview layout
- **Detailed Explanation:** `drawJointStatusIndicators` draws a fixed `190x200` rectangle at `width - 200` that clips if `>8` joints exist or canvas width `<200`, and `previewRef` (`top-14 right-3`) can sit tightly against top-right controls (`top-4 right-4`).
- **Root Cause:** Hardcoded canvas box dimensions and overlapping absolute overlay offsets.
- **Expected Behavior:** Compute panel height dynamically from row count, clamp horizontal origin `>= 10`, and space controls cleanly above the preview video.
- **Actual Behavior:** Panel overflow/clipping on small viewports or many joints.
- **Why the Issue Occurs:** Magic constants `190`, `200`, `yOffset += 20`.
- **Possible Consequences:** Cut-off canvas diagnostics on compact screens.
- **Dependencies:** None.
- **Recommended Solution:** Calculate dynamic `panelHeight = 32 + entries.length * 20`, clamp `startX = Math.max(10, width - 200)`, and verify clean spacing on mobile.
- **How the Fix Should Be Tested:** Render `ConcurrentWebcamFeed` with 320px width and toggle advanced metrics.

### BUG-047: `TrainerImageUpload.tsx` Doesn't Reset File Input After Selection
- **Bug ID:** BUG-047
- **Category:** Components / UX Edge Case
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/poseMatch/TrainerImageUpload.tsx` (L82-L85)
- **Affected Function / Component:** `<input type="file">` `onChange`
- **Detailed Explanation:** `e.target.value` is not cleared after `handleFile(file)`, so picking the exact same file path twice in a row never fires `onChange`.
- **Root Cause:** Browser `<input type="file">` suppresses `onChange` if `value` remains identical.
- **Expected Behavior:** Re-selecting the same image file triggers processing again.
- **Actual Behavior:** Second selection of the same file does nothing.
- **Why the Issue Occurs:** Missing `e.target.value = ''` after reading `e.target.files?.[0]`.
- **Possible Consequences:** Frustrating UX if user retries uploading an edited local image under the same filename.
- **Dependencies:** None.
- **Recommended Solution:** Set `e.currentTarget.value = ''` right after capturing `const file = e.currentTarget.files?.[0]`.
- **How the Fix Should Be Tested:** Simulate two sequential `change` events with the same file name and verify both trigger `detectPose`.

### BUG-048: `YouTubePlayer.tsx` (`poseMatch`) Draws Trainer Skeleton Without Aspect-Ratio Crop Compensation
- **Bug ID:** BUG-048
- **Category:** Components / Canvas Alignment
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/poseMatch/YouTubePlayer.tsx` (L203-L208)
- **Affected Function / Component:** `YouTubePlayer` canvas overlay
- **Detailed Explanation:** Captured trainer pose from screen-share (`useYouTubePoseTracking`) includes full captured window/tab dimensions, while `YouTubePlayer` draws onto `dims.w` × `dims.h` of the iframe container without preserving capture aspect ratio.
- **Root Cause:** Drawing normalized landmarks directly onto container dimensions regardless of captured frame aspect ratio.
- **Expected Behavior:** Scale/center trainer skeleton cleanly within the player box matching source aspect ratio.
- **Actual Behavior:** Captured skeleton skews if captured window aspect ratio differs from YouTube container box.
- **Why the Issue Occurs:** Normalized capture dimensions aren't passed alongside `trainerPose`.
- **Possible Consequences:** Visual misalignment of static reference skeleton over YouTube frame.
- **Dependencies:** None.
- **Recommended Solution:** Track/attach source aspect ratio or render inside an `aspect-video` letterboxed overlay matching 16:9 YouTube embeds.
- **How the Fix Should Be Tested:** Capture a non-16:9 window pose and inspect skeleton overlay alignment.

### BUG-049: `chart.tsx` Injects Unescaped Style Strings & Relies on Inactive `.dark`
- **Bug ID:** BUG-049
- **Category:** UI Primitives / Security & Styling
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/ui/chart.tsx` (L7, L70-L86, L170, L278-L301)
- **Affected Function / Component:** `ChartStyle`, `ChartLegendContent`, `getPayloadConfigFromPayload`
- **Detailed Explanation:** `ChartStyle` uses `dangerouslySetInnerHTML` with raw `id`, `key`, and `color` CSS values; `.dark` never matches unless `html.dark` is active; `ChartLegendContent` uses `key={item.dataKey}` which breaks if `dataKey` is duplicated/undefined.
- **Root Cause:** Unvalidated shadcn template CSS interpolation + missing `html.dark`.
- **Expected Behavior:** Sanitize CSS identifiers/color strings (`/^#[0-9a-fA-F]+$/` / `hsl(...)` / CSS var safe pattern) and key legend items uniquely (`${item.value}-${item.dataKey}`).
- **Actual Behavior:** Unsafe raw CSS injection if `config` contains arbitrary strings, inactive dark chart styles, and potential React key collision.
- **Why the Issue Occurs:** Stock shadcn `chart.tsx` pattern without CSS character validation.
- **Possible Consequences:** Broken dark chart colors or CSS injection vector if dynamic chart configs are ever passed.
- **Dependencies:** BUG-011.
- **Recommended Solution:** Sanitize `id`/`key`/`color` inside `ChartStyle` and key `ChartLegendContent` safely.
- **How the Fix Should Be Tested:** Render `<ChartContainer>` with custom config and run `npm run typecheck` + `npm run build`.

### BUG-050: `Carousel` Leaks `reInit` Event Listener on Cleanup
- **Bug ID:** BUG-050
- **Category:** UI Primitives / Memory Leak
- **Severity:** MEDIUM
- **Exact File Path:** `src/components/ui/carousel.tsx` (L97, L101)
- **Affected Function / Component:** `Carousel` `useEffect`
- **Detailed Explanation:** Subscribes to both `api.on("reInit", onSelect)` and `api.on("select", onSelect)`, yet cleanup only calls `api?.off("select", onSelect)`.
- **Root Cause:** Missing `api?.off("reInit", onSelect)` in effect teardown.
- **Expected Behavior:** Unsubscribe from both `select` and `reInit` on `api`/`onSelect` change or unmount.
- **Actual Behavior:** Stale `onSelect` callbacks stay bound to `reInit` on the Embla instance.
- **Why the Issue Occurs:** Asymmetric `on`/`off` calls in stock shadcn carousel primitive.
- **Possible Consequences:** Accumulating duplicate listeners when `onSelect` identity changes.
- **Dependencies:** None.
- **Recommended Solution:** Add `api?.off("reInit", onSelect);` inside L100 cleanup.
- **How the Fix Should Be Tested:** Verify `off("reInit", onSelect)` is called on unmount/prop change.

### BUG-051: `Achievements.tsx` Counts `in_progress` / `abandoned` Sessions in Totals and Streaks
- **Bug ID:** BUG-051
- **Category:** Pages / Business Logic
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/Achievements.tsx` (L88-L90, L97, L203)
- **Affected Function / Component:** `Achievements` data loader
- **Detailed Explanation:** Calls `WorkoutAPI.getHistory(365)` which returns ALL `workout_sessions` regardless of `status` (`'in_progress'`, `'abandoned'`, `'completed'`), inflating "Completed sessions" and streak counts.
- **Root Cause:** Neither `WorkoutAPI.getHistory` nor `Achievements.tsx` filters on `status`.
- **Expected Behavior:** Only sessions where `status === 'completed'` (or `status == null` legacy rows) should count toward completed workouts, time, and streaks.
- **Actual Behavior:** Unfinished `'in_progress'` or `'abandoned'` sessions count as completed workouts.
- **Why the Issue Occurs:** Missing `status` filter when fetching/aggregating `workout_sessions`.
- **Possible Consequences:** Inflated user streak/session numbers compared to DB triggers (`WHERE status = 'completed'`).
- **Dependencies:** BUG-060, BUG-029.
- **Recommended Solution:** Filter `history.filter((s) => !s.status || s.status === 'completed')` cleanly in `Achievements.tsx` (and/or add optional status filter to `WorkoutAPI.getHistory`).
- **How the Fix Should Be Tested:** Supply mixed `completed` / `in_progress` / `abandoned` rows and verify only `completed` (or null-status) rows count.

### BUG-052: `Auth.tsx` Height/Age Inputs Lack JS Bounds Guard Against `DECIMAL(5,2)` Overflow
- **Bug ID:** BUG-052
- **Category:** Pages / Validation & Database Safety
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/Auth.tsx` (L58-L60, L146-L157)
- **Affected Function / Component:** `handleAuth`
- **Detailed Explanation:** Relies solely on HTML `min`/`max` input attributes; entering/submitting `height >= 1000` (e.g., programmatic or bypassed) causes `handle_new_user()` (`(raw_user_meta_data->>'height')::DECIMAL(5,2)`) to throw Postgres numeric overflow `22003`, failing signup completely!
- **Root Cause:** Missing JS numeric range validation before calling `supabase.auth.signUp`.
- **Expected Behavior:** Validate optional `height` (`50–300` cm) and `age` (`10–120`) in JS before signup and handle safely in SQL.
- **Actual Behavior:** Values `>= 1000` pass client JS and crash Postgres auth user insert trigger.
- **Why the Issue Occurs:** HTML `min`/`max` attributes do not prevent invalid programmatic/DevTools submissions or edge inputs without JS validation.
- **Possible Consequences:** Broken user signup (`Database error saving new user`).
- **Dependencies:** BUG-069.
- **Recommended Solution:** Validate finite `height` in `[50, 300]` and integer `age` in `[10, 120]` in `Auth.tsx` before `signUp`.
- **How the Fix Should Be Tested:** Submit `height = "1200"` and verify friendly client validation error without calling `signUp`.

### BUG-053: `BMI.tsx` Hides Navigation Links on Mobile Screens (`< 768px`)
- **Bug ID:** BUG-053
- **Category:** Pages / Responsive Design
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/BMI.tsx` (L31-L34)
- **Affected Function / Component:** Header nav container
- **Detailed Explanation:** Uses `hidden md:flex items-center gap-2` for Progress and Achievements buttons, hiding them completely on phones without a mobile nav fallback.
- **Root Cause:** `hidden md:flex` without mobile menu alternative.
- **Expected Behavior:** Mobile users on `/bmi` should be able to navigate to Progress/Achievements (e.g., wrap header actions cleanly like `Dashboard.tsx`).
- **Actual Behavior:** Only the logo back button works on mobile viewports.
- **Why the Issue Occurs:** Desktop-only responsive utility class.
- **Possible Consequences:** Poor mobile navigation UX.
- **Dependencies:** None.
- **Recommended Solution:** Replace `hidden md:flex` with responsive `flex flex-wrap items-center gap-2` (with concise labels on small screens).
- **How the Fix Should Be Tested:** Inspect `/bmi` at `375px` width and verify all nav buttons remain visible without overflow.

### BUG-054: `Dashboard.tsx` Misleading `cursor-pointer` Card & Missing `/gym-locator` Link
- **Bug ID:** BUG-054
- **Category:** Pages / UX & Navigation
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/Dashboard.tsx` (L228, L252)
- **Affected Function / Component:** Exercise `<Card>` and header nav
- **Detailed Explanation:** Exercise `<Card>` has `cursor-pointer` even though clicking the card body does nothing (only the inner `Start` `<Button>` has `onClick`), and the Gym Locator route (`/gym-locator`) is not surfaced from Dashboard navigation.
- **Root Cause:** Visual hover/cursor cue without card click handler, plus missing Gym Locator nav button.
- **Expected Behavior:** Either make the card body navigate cleanly (`<button>`/accessible click) or remove `cursor-pointer` so only `Start` looks clickable, and add a `"Gym Locator"` link in Dashboard header.
- **Actual Behavior:** Clicking an exercise card outside `Start` has no effect despite pointer cursor, and `/gym-locator` is hidden from Dashboard users.
- **Why the Issue Occurs:** Leftover styling class and unlinked feature route.
- **Possible Consequences:** User confusion and low discoverability of `/gym-locator`.
- **Dependencies:** BUG-057.
- **Recommended Solution:** Remove `cursor-pointer` (or wire keyboard-safe navigation) and add a `"Gyms"` / `"Gym Locator"` button in header nav.
- **How the Fix Should Be Tested:** Verify Dashboard card cursor matches interaction and `"Gym Locator"` navigates to `/gym-locator`.

### BUG-055: `ExerciseFormAccuracy.tsx` Scale-Guessing Heuristic, Silent Camera Error & A11y Gaps
- **Bug ID:** BUG-055
- **Category:** Pages / CV Accuracy & Accessibility
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/ExerciseFormAccuracy.tsx` (L80, L122-L123, L287-L291, L443, L453, L469, L480, L484)
- **Affected Function / Component:** `validateExerciseFrame`, `angFromHoriz`, camera setup, controls
- **Detailed Explanation:** Uses `k.y > 1 ? k.y : k.y * vh` even though `detectPose` guarantees normalized `[0,1]` coordinates (breaking landmarks slightly `> 1.0`), swallows camera permission failures without user feedback UI, omits `type="button"` on 4 buttons, and omits `aria-label` on back button and `<select>`.
- **Root Cause:** Legacy dual-coordinate heuristic and omitted UI/a11y polish.
- **Expected Behavior:** Multiply normalized coordinates by `vh`/`vw` directly, show an alert/toast on `getUserMedia` error, and add `type="button"` + `aria-label`.
- **Actual Behavior:** Landmarks at `1.01` are treated as `1px` instead of bottom edge, and denied camera permissions silently fail with no UI feedback.
- **Why the Issue Occurs:** `> 1` heuristic and `console.error`-only camera catch.
- **Possible Consequences:** False "step back" coverage failures and silent camera failure on denied permissions.
- **Dependencies:** BUG-020, BUG-037, BUG-062.
- **Recommended Solution:** Replace `> 1` checks with direct `k.y * vh` / `k.x * vw` scaling (since `usePoseDetection` outputs normalized coords), surface camera errors via `sonner` toast/banner, and add `type="button"` + `aria-label`.
- **How the Fix Should Be Tested:** Deny mocked `getUserMedia` to verify error message displays, and test landmark `y = 1.01` coverage ratio calculation.

### BUG-056: `GymLocator.tsx` `handleMapMove` No-Op Ignores Panning & Lacks Top Navigation
- **Bug ID:** BUG-056
- **Category:** Pages / UX & Map Search
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/GymLocator.tsx` (L81-L83, L97-L102)
- **Affected Function / Component:** `handleMapMove`, `handleSearchNearby`
- **Detailed Explanation:** `handleMapMove` is an empty no-op, so panning the map to another city and clicking `"Search Again"` still searches the original geolocation rather than the panned map center; page also lacks a Back/Home header bar.
- **Root Cause:** `handleSearchNearby` hardcodes `location` instead of `map?.getCenter()` or tracked panned center.
- **Expected Behavior:** `"Search Again"` searches around the current map center (or falls back to `location`), and a header bar lets users navigate back cleanly.
- **Actual Behavior:** Panning the map and clicking `"Search Again"` refreshes the old starting location.
- **Why the Issue Occurs:** `handleMapMove` discards `bounds` and `handleSearchNearby` reads `location` only.
- **Possible Consequences:** Users cannot explore gyms in another neighborhood via map pan + Search Again.
- **Dependencies:** None.
- **Recommended Solution:** Store `mapCenterRef` from `bounds.getCenter()` inside `handleMapMove` (without auto-fetching on marker panTo) and use it in `handleSearchNearby`; add a standard Back/Home header.
- **How the Fix Should Be Tested:** Pan map in mocked environment, click `"Search Again"`, and assert `searchGyms` receives panned center coordinates.

### BUG-057: `Index.tsx` Does Not Surface `/gym-locator` in Navigation or Feature Cards
- **Bug ID:** BUG-057
- **Category:** Pages / Navigation & Discoverability
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/Index.tsx` (L1-L291)
- **Affected Function / Component:** `Index`
- **Detailed Explanation:** The landing page showcases Workouts, Supplements, Progress, Achievements, BMI, and Membership, but provides zero links or cards pointing to `/gym-locator`.
- **Root Cause:** Feature added without adding a route card/link on Home.
- **Expected Behavior:** Users can reach `/gym-locator` directly from Home/Dashboard navigation.
- **Actual Behavior:** `/gym-locator` is only reachable via MembershipDetails `"Full Map View"` or typing URL directly.
- **Why the Issue Occurs:** Unlinked route on landing page.
- **Possible Consequences:** Low discoverability of a core Google Maps feature.
- **Dependencies:** BUG-054.
- **Recommended Solution:** Add a `"Gym Locator"` link or feature card to `Index.tsx` pointing to `/gym-locator`.
- **How the Fix Should Be Tested:** Inspect rendered links on `/` and verify navigation to `/gym-locator`.

### BUG-058: `MembershipDetails.tsx` Geolocation Has No Timeout & Trainers Are Static Placeholder Data
- **Bug ID:** BUG-058
- **Category:** Pages / Async & Data
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/MembershipDetails.tsx` (L9-L28, L184-L196)
- **Affected Function / Component:** `MembershipDetails`, `trainers`
- **Detailed Explanation:** Uses raw `navigator.geolocation.getCurrentPosition` with no `{ timeout }` option (unlike `LocationService`, leaving the map stuck on `"Determining your location..."` forever on hung GPS prompts) and displays hardcoded static trainer data.
- **Root Cause:** Bypasses `useGeolocation` / `LocationService` and leaves mock trainer array inline.
- **Expected Behavior:** Reuse `useGeolocation` (with timeout fallback) and clearly label demo trainer directory or load from backend.
- **Actual Behavior:** Indefinite loading spinner if browser geolocation prompt is ignored/hung.
- **Why the Issue Occurs:** Direct `getCurrentPosition` call without `{ timeout: 8000 }`.
- **Possible Consequences:** Mini-map never loads when browser geolocation hangs silently.
- **Dependencies:** BUG-017.
- **Recommended Solution:** Pass `{ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }` (or reuse `useGeolocation`) and cleanly annotate/source trainer data.
- **How the Fix Should Be Tested:** Verify `getCurrentPosition` options include `timeout` and fallback to New Delhi triggers on timeout error.

### BUG-059: `PoseMatch.tsx` Calls Dead `LiveAccuracyMatcher.reset()` & Has Minor A11y Gaps
- **Bug ID:** BUG-059
- **Category:** Pages / Dead Code & Accessibility
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/PoseMatch.tsx` (L46, L187, L325, L341, L383, L391, L495-L496)
- **Affected Function / Component:** `PoseMatch`
- **Detailed Explanation:** Instantiates `liveAccuracyMatcherRef` only to call `.reset()` (dead code), omits `type="button"` on multiple buttons, omits `aria-label` on back button, and leaves `<label>` on L495 unassociated with `<select>` (`htmlFor`).
- **Root Cause:** Leftover matcher ref after switching to `useConcurrentPoseProcessor` plus missing button/label attributes.
- **Expected Behavior:** Remove dead `liveAccuracyMatcherRef` and add `type="button"`, `aria-label`, and `htmlFor`/`id`.
- **Actual Behavior:** Dead object allocation and minor screen-reader accessibility issues.
- **Why the Issue Occurs:** Incomplete refactor cleanup.
- **Possible Consequences:** Minor memory/bundle overhead and accessibility audit warnings.
- **Dependencies:** BUG-009.
- **Recommended Solution:** Remove `liveAccuracyMatcherRef` and add missing `type="button"`, `aria-label="Go back"`, and `htmlFor="exercise-select"` / `id="exercise-select"`.
- **How the Fix Should Be Tested:** Run `npm run typecheck`, `npm run lint`, and inspect label association.

### BUG-060: `Progress.tsx` Counts `in_progress` and `abandoned` Workout Sessions
- **Bug ID:** BUG-060
- **Category:** Pages / Business Logic
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/Progress.tsx` (L68-L74)
- **Affected Function / Component:** `Progress` Supabase query
- **Detailed Explanation:** Queries `workout_sessions` without filtering on `status`, so `'in_progress'` or `'abandoned'` sessions created via `WorkoutAPI.start()` count as completed workouts in daily charts and exercise pie charts.
- **Root Cause:** Missing `.or('status.is.null,status.eq.completed')` (or `.eq('status', 'completed')`) filter.
- **Expected Behavior:** Progress charts should reflect completed sessions (and legacy null-status rows), excluding `'in_progress'`/`'abandoned'`.
- **Actual Behavior:** Incomplete/abandoned rows inflate session counts.
- **Why the Issue Occurs:** Query omitted `status` column and filter.
- **Possible Consequences:** Progress metrics diverge from backend `get_user_workout_stats` (`WHERE COALESCE(status, 'completed') = 'completed'`).
- **Dependencies:** BUG-029, BUG-051.
- **Recommended Solution:** Select `status` and filter `.or('status.is.null,status.eq.completed')` (and filter client-side for safety).
- **How the Fix Should Be Tested:** Mock `workout_sessions` containing `'completed'`, `null`, `'in_progress'`, and `'abandoned'` rows and confirm only `'completed'`/`null` rows aggregate.

### BUG-061: `SupplementsProductDetail.tsx` Renders Identical Hardcoded Placeholder Reviews
- **Bug ID:** BUG-061
- **Category:** Pages / UX & Content Integrity
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/SupplementsProductDetail.tsx` (L344-L368)
- **Affected Function / Component:** Customer Reviews section
- **Detailed Explanation:** Maps `[1, 2, 3]` to render 3 identical hardcoded `"John D."` placeholder reviews referencing `"muscle growth"` and `"mixes well"` on every supplement (including Daily Multivitamin capsules!).
- **Root Cause:** Static prototype array `[1, 2, 3]` left in product detail template.
- **Expected Behavior:** Show authentic product-specific reviews from `src/data/supplements.ts` (or a clean verified-rating summary without fake duplicate testimonials).
- **Actual Behavior:** Identical fake `"John D."` `"mixes well"` review appears 3 times on capsule multivitamins and every other product.
- **Why the Issue Occurs:** Hardcoded template loop.
- **Possible Consequences:** Misleading product reviews (e.g. talking about mixing flavor for capsules).
- **Dependencies:** None.
- **Recommended Solution:** Add realistic product-specific review highlights (or a clean honest summary/empty review state) in `supplements.ts` and render keyed by review ID.
- **How the Fix Should Be Tested:** Navigate across products `"1"`–`"6"` and confirm no duplicated `"John D."` placeholder text remains.

### BUG-062: `Workout.tsx` Uses `> 1` Scale Heuristic, Effect Lint Suppressions & Redundant Voice Mute Buttons
- **Bug ID:** BUG-062
- **Category:** Pages / Maintainability & Hygiene
- **Severity:** MEDIUM
- **Exact File Path:** `src/pages/Workout.tsx` (L306, L375-L378, L487-L488, L499-L500, L817, L937, L1005)
- **Affected Function / Component:** `validateExerciseFrame`, `angFromHoriz`, effects, `stopWorkout`, header/banner UI
- **Detailed Explanation:** Uses `k.y > 1` heuristic despite `normalizePose` returning `[0,1]`; retains two `eslint-disable-next-line react-hooks/exhaustive-deps` comments; inserts directly into `workout_sessions` bypassing `WorkoutAPI`; and renders two adjacent Voice Mute/Unmute buttons (header + live coach card).
- **Root Cause:** Legacy helpers and incremental UI additions.
- **Expected Behavior:** Treat normalized coordinates consistently (`k.y * vh`), keep cleanup refs cleanly without suppressing hook deps (use `stopAllRef`/`engineReset`), and keep UI clean.
- **Actual Behavior:** Normalized points `> 1.0` mis-scale to pixel coordinates, and duplicate Mute controls clutter mobile header/banner.
- **Why the Issue Occurs:** Incremental edits without unifying coordinate scaling or UI controls.
- **Possible Consequences:** Edge-frame bounding box errors when body slightly crosses canvas edge.
- **Dependencies:** BUG-020, BUG-029, BUG-037, BUG-055.
- **Recommended Solution:** Scale `normalizedPose` coordinates directly by `vw`/`vh`, remove `eslint-disable` suppressions via stable refs/callbacks, and optionally streamline duplicate Mute button.
- **How the Fix Should Be Tested:** Run `npm run typecheck`, `npm run lint`, and test `Workout.tsx` frame validation near frame edges (`y = 1.02`).

### BUG-063: `supabase/config.toml` Omits Explicit `[functions.send-order-confirmation]` `verify_jwt` Setting
- **Bug ID:** BUG-063
- **Category:** Supabase & Backend / Configuration
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/config.toml` (L1)
- **Affected Function / Component:** Edge Function config
- **Detailed Explanation:** `supabase/config.toml` only defines `project_id`, leaving `verify_jwt` for `send-order-confirmation` implicit (Supabase default is `true`, which rejects guest checkout `anon` invocations without a user JWT if deployed without `--no-verify-jwt`!).
- **Root Cause:** Missing explicit `[functions.send-order-confirmation]` block in `supabase/config.toml`.
- **Expected Behavior:** Explicitly declare `verify_jwt = false` (matching guest + authenticated checkout with strict server-side `orderId` + email DB verification) or require auth intentionally.
- **Actual Behavior:** Deploying functions via `supabase functions deploy` uses default `verify_jwt = true`, breaking guest order confirmation emails in production if deployed from CLI!
- **Why the Issue Occurs:** Omitted Edge Function section in `config.toml`.
- **Possible Consequences:** Guest checkouts get HTTP 401 from Supabase gateway before `send-order-confirmation` even runs.
- **Dependencies:** BUG-003, BUG-064.
- **Recommended Solution:** Add `[functions.send-order-confirmation]\nverify_jwt = false` in `supabase/config.toml` (alongside mandatory fail-closed DB verification + idempotency in BUG-003/BUG-064).
- **How the Fix Should Be Tested:** Verify `supabase/config.toml` syntax and test guest `orderId` confirmation invocation.

### BUG-064: `send-order-confirmation` Falls Back to Payload Items, Lacks Idempotency & Leaks Error Details
- **Bug ID:** BUG-064
- **Category:** Supabase & Backend / Security & Reliability
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/functions/send-order-confirmation/index.ts` (L233, L262)
- **Affected Function / Component:** Edge Function handler
- **Detailed Explanation:** On L233, `items: verification.items.length > 0 ? verification.items : payload.items` allows caller-supplied `payload.items` if DB items were empty; no `confirmation_sent_at` check prevents repeatedly triggering Resend emails for the same `orderId`; and L262 returns raw Resend `details: data` to clients.
- **Root Cause:** Permissive fallback on verified items, no idempotency column/timestamp check, and verbose error JSON.
- **Expected Behavior:** Reject orders with 0 DB items, enforce one-time confirmation send (or rate limit via `confirmation_sent_at` on `orders`), and return generic error JSON (`{ error: "Failed to send email" }`).
- **Actual Behavior:** Caller can spam unlimited Resend confirmation emails for any historical valid `(orderId, email)` pair and inspect raw Resend error responses.
- **Why the Issue Occurs:** Missing idempotency guard and raw `details: data` forwarding.
- **Possible Consequences:** Email quota exhaustion / spam harassment against known customer email + order ID, plus Resend error detail exposure.
- **Dependencies:** BUG-003, BUG-063.
- **Recommended Solution:** Add `confirmation_sent_at TIMESTAMPTZ` to `orders`, atomically stamp/check it before sending via Resend, disallow empty `verification.items`, and omit `details: data` in HTTP 500 body.
- **How the Fix Should Be Tested:** Invoke Edge Function twice for the same `orderId` and confirm second call returns idempotent OK/409 without calling Resend again.

### BUG-065: `handle_updated_at()` Lacks `SET search_path = ''` & `profiles` Has Duplicate `UPDATE` Triggers
- **Bug ID:** BUG-065
- **Category:** Supabase & Backend / Migrations
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/20251005161232_e7e77266-df06-4a4d-8f6f-00e89ac15074.sql` (L72-L84)
- **Affected Function / Component:** `public.handle_updated_at()`, trigger `handle_profiles_updated_at`
- **Detailed Explanation:** `public.handle_updated_at()` from `161232` lacks `SET search_path = ''`, and trigger `handle_profiles_updated_at` runs alongside `174700`'s `update_profiles_updated_at` trigger on every `profiles` update.
- **Root Cause:** `174700` added a new trigger/function name instead of dropping `161232`'s trigger/function.
- **Expected Behavior:** One canonical `updated_at` trigger on `profiles` using a `SET search_path = ''` function.
- **Actual Behavior:** Two identical triggers fire on every profile update, and `handle_updated_at` triggers Supabase security linter warning (`function_search_path_mutable`).
- **Why the Issue Occurs:** Historical migration overlap between Lovable template (`161232`) and full schema (`174700`).
- **Possible Consequences:** Duplicate trigger work and Supabase security advisor warnings.
- **Dependencies:** BUG-067.
- **Recommended Solution:** In a new forward migration, drop `handle_profiles_updated_at` on `public.profiles` and set `SET search_path = ''` on `public.handle_updated_at()` (or drop it if unused).
- **How the Fix Should Be Tested:** Inspect `pg_trigger` on `public.profiles` and `pg_proc.proconfig` in local DB.

### BUG-066: `20251005174600` Extension Privileges & Missing `UNIQUE` Constraint on Reconciled `profiles.email`
- **Bug ID:** BUG-066
- **Category:** Supabase & Backend / Migrations
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/20251005174600_complete_fitness_schema.sql` (L7, L60)
- **Affected Function / Component:** `pg_stat_statements`, `profiles.email`
- **Detailed Explanation:** `CREATE EXTENSION IF NOT EXISTS "pg_stat_statements";` (L7) can fail on non-superuser Postgres environments, and `ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS email TEXT` (L60) lacks `UNIQUE` present in `CREATE TABLE` (L16) when upgrading from `161232`.
- **Root Cause:** Unprivileged extension requirement and omitted `UNIQUE` index/constraint in `ALTER TABLE` branch.
- **Expected Behavior:** Avoid failing migrations on `pg_stat_statements` and ensure consistent email indexing/uniqueness when migrating from `161232`.
- **Actual Behavior:** Fresh resets work in full-superuser Supabase CLI, while restricted Postgres setups may choke on L7 and upgraded DBs lack `UNIQUE` on `profiles.email`.
- **Why the Issue Occurs:** Differences between fresh `CREATE TABLE` and `ALTER TABLE ADD COLUMN`.
- **Possible Consequences:** Portability failure on locked-down Postgres instances and inconsistent `email` uniqueness across DB upgrade paths.
- **Dependencies:** None.
- **Recommended Solution:** Guard or move `pg_stat_statements` check into a `DO $$ ... EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;` block if editing, or add unique index safely in a forward migration (handling existing duplicates).
- **How the Fix Should Be Tested:** Run `supabase db reset` cleanly.

### BUG-067: Duplicate Profile Trigger & Broken `'Exercise Explorer'` Achievement Counting (`exercise_performances`)
- **Bug ID:** BUG-067
- **Category:** Supabase & Backend / Triggers & Data Flow
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/20251005174700_triggers_and_functions.sql` (L78-L80, L259-L263)
- **Affected Function / Component:** `update_profiles_updated_at`, `check_user_achievements`, `Workout.tsx`
- **Detailed Explanation:** `check_user_achievements` evaluates `'total_exercises'` via `COUNT(*)` on `exercise_performances` (counting repeated sets/performances rather than `COUNT(DISTINCT exercise_id)`), and `Workout.tsx` only inserts into `workout_sessions`, never writing `exercise_performances` — so PR/achievement triggers on `exercise_performances` never fire for `Workout.tsx`!
- **Root Cause:** `COUNT(*)` instead of `COUNT(DISTINCT exercise_id)`, plus disconnect between `Workout.tsx` and `exercise_performances`.
- **Expected Behavior:** `'total_exercises'` should count distinct exercises (`COUNT(DISTINCT exercise_id)`), and workout completion should record performance rows (or trigger on `workout_sessions` cleanly).
- **Actual Behavior:** Performing the same exercise 5 times unlocks `'Exercise Explorer'` (5 distinct exercises), while `Workout.tsx` completions unlock zero exercise achievements/PRs!
- **Why the Issue Occurs:** Trigger logic expects `exercise_performances` inserts that `Workout.tsx` does not perform.
- **Possible Consequences:** Broken achievement & PR progression for users training via `Workout.tsx`.
- **Dependencies:** BUG-029, BUG-065.
- **Recommended Solution:** Update `check_user_achievements` in a forward migration to `COUNT(DISTINCT exercise_id)` and have `Workout.tsx` (or `handle_workout_completion`) record/update `exercise_performances` when an exercise matches `exercises.slug`.
- **How the Fix Should Be Tested:** Complete 5 sets of squats vs 5 distinct exercises and verify `'Exercise Explorer'` unlocks only on 5 distinct exercises.

### BUG-068: `20251005174900_seed_data.sql` Uses Rickroll YouTube ID & Broken `/api/placeholder/...` URLs
- **Bug ID:** BUG-068
- **Category:** Supabase & Backend / Seed Data
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/20251005174900_seed_data.sql` (L154-L173, L186-L199)
- **Affected Function / Component:** Seeded `exercises` & `tutorials` rows
- **Detailed Explanation:** Tutorial/exercise seeds populate `youtube_video_id = 'dQw4w9WgXcQ'` (Rickroll video) and `/api/placeholder/400/300` URLs that 404 in Vite/GitHub Pages.
- **Root Cause:** Placeholder seed strings never replaced with real assets/tutorials.
- **Expected Behavior:** Seeded tutorial video IDs and thumbnails should point to valid fitness tutorials and existing static assets (`%BASE_URL%placeholder.svg` or real links).
- **Actual Behavior:** Clicking seeded tutorials in `Achievements.tsx` opens Rick Astley's music video and thumbnails return 404.
- **Why the Issue Occurs:** Dummy seed values shipped in migration.
- **Possible Consequences:** Embarrassing broken tutorial links in production DBs.
- **Dependencies:** None.
- **Recommended Solution:** Add a forward update/seed migration replacing `dQw4w9WgXcQ` and `/api/placeholder/...` with valid exercise tutorial IDs and valid asset paths.
- **How the Fix Should Be Tested:** Seed a fresh DB and check `tutorials` / `exercises` URLs resolve cleanly.

### BUG-069: Reconciled `workout_sessions`/`profiles` Columns Lack `CHECK` Constraints & `height` Overflow Protection
- **Bug ID:** BUG-069
- **Category:** Supabase & Backend / Schema & Constraints
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/20261206000000_reconcile_schema_and_harden_rls.sql` (L43, L51, L55, L74)
- **Affected Function / Component:** `handle_new_user()`, `profiles`, `workout_sessions`
- **Detailed Explanation:** `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` in `20261206000000` omits `CHECK` constraints (`status`, `session_type`, `perceived_difficulty`, `gender`, `fitness_level`, `profile_visibility`) on upgraded DBs, and `(NEW.raw_user_meta_data->>'height')::DECIMAL(5,2)` overflows on any 4+ digit height (`>= 1000`).
- **Root Cause:** Missing inline `CHECK` constraints on `ALTER TABLE ADD COLUMN` and missing numeric range check before `::DECIMAL(5,2)` cast.
- **Expected Behavior:** Upgraded DBs enforce the same `CHECK` constraints as fresh DBs, and `handle_new_user()` clamps/nullifies out-of-range metadata safely rather than aborting user signup.
- **Actual Behavior:** Invalid status strings or `height >= 1000` bypass constraints or crash auth signup.
- **Why the Issue Occurs:** Minimal regex `'^\d+(\.\d+)?$'` checks syntax, not `DECIMAL(5,2)` bounds (`< 1000`).
- **Possible Consequences:** Signup failures on bogus metadata and constraint drift across environments.
- **Dependencies:** BUG-052.
- **Recommended Solution:** In a forward migration, clamp/validate `parsed_height` (`<= 300` and `>= 50`) and `parsed_age` (`<= 120` and `>= 10`) in `handle_new_user()` and add idempotent `CHECK` constraints if absent.
- **How the Fix Should Be Tested:** Insert an auth user with `height: '12345'` in test DB and confirm `handle_new_user()` completes cleanly with `NULL` height.

### BUG-070: `create_supplement_order` Hardcodes Product Catalog Prices Separately From Frontend
- **Bug ID:** BUG-070
- **Category:** Supabase & Backend / Maintainability
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L615-L624)
- **Affected Function / Component:** `create_supplement_order`
- **Detailed Explanation:** Supplement names and prices (`"1"`–`"6"`) are hardcoded inside `CASE v_product_id` in SQL, duplicating `src/data/supplements.ts`. Updating a price in the frontend without migrating the SQL RPC will cause total mismatch between UI summary and charged DB total.
- **Root Cause:** Static `CASE` table in RPC instead of a `public.supplements` catalog table.
- **Expected Behavior:** Store supplement SKUs/prices in a single `public.supplements` table (public read, admin-only write) queried by both RPC and frontend (with fallback).
- **Actual Behavior:** Prices live in two separate places (`supplements.ts` and SQL RPC).
- **Why the Issue Occurs:** Quick server-side validation without introducing a products table yet.
- **Possible Consequences:** Price drift between Store UI and Order RPC during future catalog edits.
- **Dependencies:** BUG-001.
- **Recommended Solution:** Create `public.supplements` table seeded with products `"1"`–`"6"`, read from it in `create_supplement_order`, and sync frontend or add a drift-check test.
- **How the Fix Should Be Tested:** Verify frontend catalog IDs/prices match `create_supplement_order` exactly.

### BUG-071: `package.json` Retains Default Template `name` and `version`
- **Bug ID:** BUG-071
- **Category:** Config & Styles / Hygiene
- **Severity:** LOW
- **Exact File Path:** `package.json` (L2, L4)
- **Affected Function / Component:** `name`, `version`
- **Detailed Explanation:** Still uses `"name": "vite_react_shadcn_ts"` and `"version": "0.0.0"`.
- **Root Cause:** Template boilerplate never updated.
- **Expected Behavior:** Descriptive package metadata (`"ai-trainer"`, `"1.0.0"`).
- **Actual Behavior:** Generic Lovable/shadcn starter name.
- **Why the Issue Occurs:** Left untouched since project scaffold.
- **Possible Consequences:** Minor tooling/log identification ambiguity.
- **Dependencies:** None.
- **Recommended Solution:** Update `"name": "ai-trainer"` and `"version": "1.0.0"` in `package.json`.
- **How the Fix Should Be Tested:** Run `npm run build` and check package metadata.

### BUG-072: `tsconfig.node.json` Disables `noUnusedLocals`/`noUnusedParameters` & Excludes `scripts/`
- **Bug ID:** BUG-072
- **Category:** Config & Styles / TypeScript
- **Severity:** LOW
- **Exact File Path:** `tsconfig.node.json` (L17-L18)
- **Affected Function / Component:** Node TypeScript config
- **Detailed Explanation:** `noUnusedLocals` and `noUnusedParameters` are `false` for Node build scripts (`vite.config.ts`).
- **Root Cause:** Permissive starter config.
- **Expected Behavior:** Strict unused checks enabled on `vite.config.ts`.
- **Actual Behavior:** Unused imports/params in Node configs pass `tsc -b`.
- **Why the Issue Occurs:** Explicit `false` flags in `tsconfig.node.json`.
- **Possible Consequences:** Dead code in Vite config goes unnoticed.
- **Dependencies:** None.
- **Recommended Solution:** Set `"noUnusedLocals": true` and `"noUnusedParameters": true` in `tsconfig.node.json`.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-073: `eslint.config.js` Does Not Explicitly Ignore `public/wasm`
- **Bug ID:** BUG-073
- **Category:** Config & Styles / Lint
- **Severity:** LOW
- **Exact File Path:** `eslint.config.js` (L8)
- **Affected Function / Component:** `ignores` array
- **Detailed Explanation:** `ignores: ["dist"]` only excludes `dist`, relying on `files: ["**/*.{ts,tsx}"]` to avoid generated `public/wasm/*.js` binaries.
- **Root Cause:** Omitted `public/wasm` from `ignores`.
- **Expected Behavior:** Explicitly list `ignores: ["dist", "public/wasm"]`.
- **Actual Behavior:** Generated WASM JS loaders would be linted if JS linting is ever enabled.
- **Why the Issue Occurs:** `public/wasm` was added after initial ESLint setup.
- **Possible Consequences:** Future ESLint config expansion could choke on generated MediaPipe WASM JS.
- **Dependencies:** None.
- **Recommended Solution:** Update `ignores: ["dist", "public/wasm"]` in `eslint.config.js`.
- **How the Fix Should Be Tested:** Run `npm run lint`.

### BUG-074: `.github/workflows/ci-cd.yml` Job Name, Concurrency Cancellation & Top-Level Permissions
- **Bug ID:** BUG-074
- **Category:** Config & Styles / CI-CD
- **Severity:** LOW
- **Exact File Path:** `.github/workflows/ci-cd.yml` (L10-L21)
- **Affected Function / Component:** `permissions`, `concurrency`, `jobs.build.name`
- **Detailed Explanation:** Top-level `permissions` grants `pages: write` and `id-token: write` to the `build` job (which runs on PRs too), `cancel-in-progress` is `false`, and job name `"Typecheck, Lint & Build"` omits `"Test"` despite running `npm test`.
- **Root Cause:** Workflow-level permissions instead of job-level least-privilege permissions.
- **Expected Behavior:** Grant `contents: read` at workflow level and `pages: write` / `id-token: write` only on `jobs.deploy`, update job name to `"Test, Typecheck, Lint & Build"`, and consider `cancel-in-progress: true` for PR builds.
- **Actual Behavior:** `build` job receives elevated Pages/OIDC token permissions unnecessarily.
- **Why the Issue Occurs:** Default GitHub Pages starter template pattern.
- **Possible Consequences:** Larger permission blast radius than required on PR builds.
- **Dependencies:** None.
- **Recommended Solution:** Move `pages: write` and `id-token: write` into `jobs.deploy.permissions` and rename `jobs.build.name`.
- **How the Fix Should Be Tested:** Validate YAML syntax and trigger workflow on a PR/push.

### BUG-075: `README.md` Retains Old `# AI-FIT-Hack` Heading & Omits `.env` Setup Docs
- **Bug ID:** BUG-075
- **Category:** Config & Styles / Documentation
- **Severity:** LOW
- **Exact File Path:** `README.md` (L1)
- **Affected Function / Component:** Project README
- **Detailed Explanation:** Heading reads `# AI-FIT-Hack` instead of `# AI-Trainer` and omits instructions for `.env` configuration from `.env.example`.
- **Root Cause:** Partial README cleanup during PR 10.
- **Expected Behavior:** Accurate project title (`# AI-Trainer`) and `.env.example` setup instructions.
- **Actual Behavior:** Stale title and missing env onboarding docs.
- **Why the Issue Occurs:** Incomplete doc update.
- **Possible Consequences:** Minor onboarding confusion.
- **Dependencies:** None.
- **Recommended Solution:** Update `# AI-Trainer` heading and add `.env.example` setup steps.
- **How the Fix Should Be Tested:** Review `README.md` formatting.

### BUG-076: `public/og-image.svg` Displays Stale `www.aifitsync.live` URL
- **Bug ID:** BUG-076
- **Category:** Config & Styles / Branding
- **Severity:** LOW
- **Exact File Path:** `public/og-image.svg` (L30)
- **Affected Function / Component:** SVG text node
- **Detailed Explanation:** Contains stale `www.aifitsync.live` text while `index.html` now points OG tags to `tanish024.github.io/AI-Trainer/` and `branding.png.jpg`.
- **Root Cause:** Legacy domain text inside SVG asset.
- **Expected Behavior:** Match current project URL or remove unused OG SVG.
- **Actual Behavior:** Inconsistent branding URL inside `public/og-image.svg`.
- **Why the Issue Occurs:** Leftover asset after domain update in `index.html`.
- **Possible Consequences:** Stale domain shown if `og-image.svg` is referenced directly.
- **Dependencies:** None.
- **Recommended Solution:** Update `public/og-image.svg` L30 to `tanish024.github.io/AI-Trainer` (or delete if superseded by `branding.png.jpg`).
- **How the Fix Should Be Tested:** Open `public/og-image.svg` or inspect XML text.

### BUG-077: `src/index.css` Duplicates Keyframes Defined in `tailwind.config.ts`
- **Bug ID:** BUG-077
- **Category:** Config & Styles / Duplication
- **Severity:** LOW
- **Exact File Path:** `src/index.css` (L166-L212)
- **Affected Function / Component:** `@keyframes` & animation utilities
- **Detailed Explanation:** Defines custom keyframe animations in `src/index.css` that duplicate `tailwind.config.ts` lines 75–113.
- **Root Cause:** Dual CSS and Tailwind config animation definitions.
- **Expected Behavior:** Single canonical keyframe definition in `tailwind.config.ts` (except styles needing raw CSS).
- **Actual Behavior:** Duplicate CSS keyframes emitted in built stylesheet.
- **Why the Issue Occurs:** Template overlap.
- **Possible Consequences:** Slightly larger CSS bundle and maintenance drift.
- **Dependencies:** None.
- **Recommended Solution:** Deduplicate shared keyframes into `tailwind.config.ts` cleanly.
- **How the Fix Should Be Tested:** Run `npm run build` and verify animations (`animate-slide-up`, etc.) still exist in CSS output.

### BUG-078: `App.tsx` Missing `<MotionConfig reducedMotion="user">` & Route Scroll-to-Top
- **Bug ID:** BUG-078
- **Category:** Config & Styles / Accessibility & UX
- **Severity:** LOW
- **Exact File Path:** `src/App.tsx` (L1-L79)
- **Affected Function / Component:** `App`
- **Detailed Explanation:** Uses Framer Motion extensively without respecting `prefers-reduced-motion` globally (`<MotionConfig reducedMotion="user">`), and SPA route changes preserve prior scroll offset instead of scrolling to top.
- **Root Cause:** Missing Framer Motion accessibility wrapper and scroll-restoration helper.
- **Expected Behavior:** Wrap app with `<MotionConfig reducedMotion="user">` and scroll window to `(0, 0)` on `pathname` navigation.
- **Actual Behavior:** Navigating from bottom of `/supplements` to `/supplements/product/1` stays scrolled down; reduced-motion OS setting isn't globally enforced.
- **Why the Issue Occurs:** Default `BrowserRouter` does not reset `window.scrollY`.
- **Possible Consequences:** Jarring UX when navigating from scrolled pages and discomfort for motion-sensitive users.
- **Dependencies:** None.
- **Recommended Solution:** Wrap children in `<MotionConfig reducedMotion="user">` and render a tiny `<ScrollToTop />` `useEffect` on `useLocation().pathname`.
- **How the Fix Should Be Tested:** Render router test changing pathname and assert `window.scrollTo` is called.

### BUG-079: `exerciseAngles.ts` Silently Falls Back to `'plank'` on Unknown `exerciseKey`
- **Bug ID:** BUG-079
- **Category:** Computer Vision & Hooks / Defensive Programming
- **Severity:** LOW
- **Exact File Path:** `src/analysis/exerciseAngles.ts` (L148)
- **Affected Function / Component:** `computeSegmentAccuracy`
- **Detailed Explanation:** `const cfg = EXERCISE_ANGLES[exerciseKey] || EXERCISE_ANGLES['plank'];` silently grades unknown keys (e.g., `'yoga'` or typos) against plank angles without warning.
- **Root Cause:** Silent fallback to `'plank'`.
- **Expected Behavior:** Emit `console.warn` in `import.meta.env.DEV` when an unrecognized `exerciseKey` is passed (while keeping safe fallback).
- **Actual Behavior:** Caller typos silently score against plank.
- **Why the Issue Occurs:** Defensive lookup without dev diagnostic warning.
- **Possible Consequences:** Hard-to-spot bugs if a new route param/typo appears.
- **Dependencies:** None.
- **Recommended Solution:** Warn once in `import.meta.env.DEV` when `!(exerciseKey in EXERCISE_ANGLES)`.
- **How the Fix Should Be Tested:** Unit test unknown key behavior in `poseAnalysis.test.ts`.

### BUG-080: `poseEngine.ts` Computes `shoulderAngleMean` Unconditionally on All Exercises
- **Bug ID:** BUG-080
- **Category:** Computer Vision & Hooks / Performance
- **Severity:** LOW
- **Exact File Path:** `src/analysis/poseEngine.ts` (L123)
- **Affected Function / Component:** `createPoseEngine` (`update`)
- **Detailed Explanation:** Computes `shoulderAngleMean(kp)` (multiple `Math.atan2` / square root vector calls) even when `exercise` is `'squat'`, `'pushup'`, `'lunge'`, or `'plank'`.
- **Root Cause:** Eager local variable computation outside the `"jumping-jack"` `else if` branch.
- **Expected Behavior:** Compute `shoulderAngleMean(kp)` only when `exercise === "jumping-jack"`.
- **Actual Behavior:** Unnecessary per-frame math on other exercises.
- **Why the Issue Occurs:** Placed alongside shared `kneeAngleMean`/`elbowAngleMean` block.
- **Possible Consequences:** Minor wasted CPU per frame.
- **Dependencies:** None.
- **Recommended Solution:** Move `shoulderAngleMean(kp)` computation inside the `else if (exercise === "jumping-jack")` block.
- **How the Fix Should Be Tested:** Run `npm test` (`poseAnalysis.test.ts`).

### BUG-081: `use-mobile.tsx` Initializes State to `undefined`, Causing First-Render Desktop Flash on Mobile
- **Bug ID:** BUG-081
- **Category:** Computer Vision & Hooks / Responsive UI
- **Severity:** LOW
- **Exact File Path:** `src/hooks/use-mobile.tsx` (L6)
- **Affected Function / Component:** `useIsMobile`
- **Detailed Explanation:** Initializes `useState<boolean | undefined>(undefined)` and returns `!!isMobile`, yielding `false` on the initial mount frame even on narrow mobile viewports before `useEffect` fires.
- **Root Cause:** Deferring initial viewport check solely to `useEffect`.
- **Expected Behavior:** Lazy-initialize state cleanly when `typeof window !== 'undefined'`.
- **Actual Behavior:** Mobile renders desktop state (`false`) on frame 1 before flipping to `true`.
- **Why the Issue Occurs:** Stock shadcn SSR-style initialization pattern in a client SPA.
- **Possible Consequences:** Subtle layout flicker on mobile load.
- **Dependencies:** None.
- **Recommended Solution:** Initialize with `useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth < MOBILE_BREAKPOINT : false))`.
- **How the Fix Should Be Tested:** Render hook in `jsdom` with `window.innerWidth = 375` and assert `true` on initial render.

### BUG-082: `useErrorHandler.ts` Uses Array `.includes()` for Single Value Comparison
- **Bug ID:** BUG-082
- **Category:** Computer Vision & Hooks / Code Style
- **Severity:** LOW
- **Exact File Path:** `src/hooks/useErrorHandler.ts` (L49)
- **Affected Function / Component:** `handleError`
- **Detailed Explanation:** Checks `!['permission'].includes(errorType)` instead of `errorType !== 'permission'`.
- **Root Cause:** Unnecessary single-element array allocation on every error check.
- **Expected Behavior:** Simple strict inequality `errorType !== 'permission'`.
- **Actual Behavior:** Allocates array `['permission']` needlessly.
- **Why the Issue Occurs:** Artifact from simplifying a multi-item array earlier.
- **Possible Consequences:** Minor allocation overhead and style nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Replace `!['permission'].includes(errorType)` with `errorType !== 'permission'`.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `npm run lint`.

### BUG-083: `usePoseDetection.ts` Logs Delegate Warnings Unconditionally in Production
- **Bug ID:** BUG-083
- **Category:** Computer Vision & Hooks / Logging
- **Severity:** LOW
- **Exact File Path:** `src/hooks/usePoseDetection.ts` (L249, L282)
- **Affected Function / Component:** `loadLandmarker`
- **Detailed Explanation:** Emits `console.warn` on GPU delegate fallback unconditionally in production builds.
- **Root Cause:** Missing `if (import.meta.env.DEV)` guard.
- **Expected Behavior:** Log GPU->CPU delegate fallback diagnostics only in development (`import.meta.env.DEV`).
- **Actual Behavior:** Browser console shows MediaPipe fallback warnings to end users on software-GL devices.
- **Why the Issue Occurs:** Ungated `console.warn`.
- **Possible Consequences:** Unnecessary console noise in production.
- **Dependencies:** None.
- **Recommended Solution:** Guard `console.warn` calls with `if (import.meta.env.DEV)`.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `npm run build`.

### BUG-084: `usePoseEngine.ts` Duplicates `createPoseEngine` Options Object Three Times
- **Bug ID:** BUG-084
- **Category:** Computer Vision & Hooks / Maintainability
- **Severity:** LOW
- **Exact File Path:** `src/hooks/usePoseEngine.ts` (L11, L26, L40)
- **Affected Function / Component:** `usePoseEngine`
- **Detailed Explanation:** Repeats `{ smoothingAlpha: 0.2, minAccuracyToCount: 0.8 }` three separate times across `useEffect`, `update`, and `reset`.
- **Root Cause:** Copy-pasted config literal instead of shared constant/helper.
- **Expected Behavior:** Extract `DEFAULT_ENGINE_CONFIG` or helper `createConfiguredEngine(exercise)`.
- **Actual Behavior:** Future threshold tuning requires editing 3 places.
- **Why the Issue Occurs:** Inline object literal duplication.
- **Possible Consequences:** Config drift if one branch is edited later.
- **Dependencies:** None.
- **Recommended Solution:** Extract `const ENGINE_CONFIG: PoseEngineConfig = { smoothingAlpha: 0.2, minAccuracyToCount: 0.8 };` at module scope.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `npm test`.

### BUG-085: `useVoiceCoach.ts` `perCueLastSpokenRef` Map Grows Without Bound
- **Bug ID:** BUG-085
- **Category:** Computer Vision & Hooks / Memory
- **Severity:** LOW
- **Exact File Path:** `src/hooks/useVoiceCoach.ts` (L92, L217)
- **Affected Function / Component:** `perCueLastSpokenRef`
- **Detailed Explanation:** Every unique spoken string inserts an entry into `perCueLastSpokenRef.current` without pruning expired keys or clearing in `stopAll()`.
- **Root Cause:** Map appends timestamps indefinitely without eviction.
- **Expected Behavior:** Clear on workout `stopAll()` (or prune entries older than `PER_CUE_COOLDOWN_MS` when `size > 50`).
- **Actual Behavior:** Entries accumulate for the lifetime of the mounted hook.
- **Why the Issue Occurs:** Missing cleanup/eviction on `perCueLastSpokenRef`.
- **Possible Consequences:** Minor unbounded map growth in multi-hour sessions.
- **Dependencies:** None.
- **Recommended Solution:** Clear `perCueLastSpokenRef.current.clear()` inside `resetTrackingRefs()` or prune expired timestamps.
- **How the Fix Should Be Tested:** Verify `useVoiceCoach.test.ts` passes after adding cleanup/pruning.

### BUG-086: `src/integrations/supabase/types.ts` Leaves `workout_sessions.Insert.completed_at` Optional
- **Bug ID:** BUG-086
- **Category:** Utils & Services / Type Clarity
- **Severity:** LOW
- **Exact File Path:** `src/integrations/supabase/types.ts`
- **Affected Function / Component:** `workout_sessions.Insert`
- **Detailed Explanation:** `completed_at?: string` matches Postgres `DEFAULT NOW()`, allowing callers (`WorkoutAPI.start`) to insert `'in_progress'` rows whose `completed_at` gets auto-populated with `NOW()` at *start* time unless explicitly handled.
- **Root Cause:** Schema default `DEFAULT NOW()` on `completed_at` in reconciliation migrations (`20251005174600` / `20261206000000`).
- **Expected Behavior:** Document DB-defaulted timestamp behavior clearly in API layer (`WorkoutAPI.start` sets `completed_at: null` for `'in_progress'` sessions, or only sets on `'completed'`).
- **Actual Behavior:** Started sessions get a non-null `completed_at` equal to `started_at`.
- **Why the Issue Occurs:** Column default + optional `Insert` type.
- **Possible Consequences:** Ambiguity when distinguishing completed vs started sessions by `completed_at`.
- **Dependencies:** BUG-029, BUG-060.
- **Recommended Solution:** Document timestamp semantics in `src/lib/api/index.ts` and explicitly pass `completed_at: null` (or filter by `status === 'completed'`) on started sessions.
- **How the Fix Should Be Tested:** Inspect `WorkoutAPI.start` & `WorkoutAPI.complete` payloads in unit tests.

### BUG-087: Redundant `as unknown as SupabaseClient<Database>` Cast in `src/lib/api/index.ts`
- **Bug ID:** BUG-087
- **Category:** Utils & Services / TypeScript Hygiene
- **Severity:** LOW
- **Exact File Path:** `src/lib/api/index.ts` (L9)
- **Affected Function / Component:** `supabase` import alias
- **Detailed Explanation:** `src/integrations/supabase/client.ts` already returns a typed `SupabaseClient<Database>`, making `as unknown as SupabaseClient<Database>` on L9 unnecessary.
- **Root Cause:** Legacy cast retained when consolidating types.
- **Expected Behavior:** Use `supabase` directly from `@/integrations/supabase/client`.
- **Actual Behavior:** Unnecessary double type assertion.
- **Why the Issue Occurs:** Holdover from PR 1 type unification.
- **Possible Consequences:** Masks potential type drift if `client.ts` generic changes.
- **Dependencies:** None.
- **Recommended Solution:** Remove L9 cast and import `supabase` directly.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-088: `PlacesService.ts` Singleton Pattern Constrains Concurrent Maps
- **Bug ID:** BUG-088
- **Category:** Utils & Services / Architecture
- **Severity:** LOW
- **Exact File Path:** `src/services/PlacesService.ts` (L11)
- **Affected Function / Component:** `PlacesService` singleton
- **Detailed Explanation:** Enforces a single global `PlacesService` instance shared across the app.
- **Root Cause:** Singleton constructor design.
- **Expected Behavior:** Permit constructing per-map `PlacesService` instances cleanly (or map-scoped cache).
- **Actual Behavior:** Concurrent map views share/overwrite `this.placesService`.
- **Why the Issue Occurs:** `getInstance()` singleton pattern.
- **Possible Consequences:** Race condition if two map components mount concurrently.
- **Dependencies:** BUG-019.
- **Recommended Solution:** Allow public `new PlacesService()` alongside backward-compatible `getInstance()`.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `npm run build`.

### BUG-089: `cartStorage.ts` `getCart` Filters Invalid Items in Memory Without Persisting Cleanup
- **Bug ID:** BUG-089
- **Category:** Utils & Services / Storage Hygiene
- **Severity:** LOW
- **Exact File Path:** `src/utils/cartStorage.ts` (L62-L73)
- **Affected Function / Component:** `getCart`
- **Detailed Explanation:** `getCart()` drops corrupted/unknown entries in the returned JS array, but does not call `saveCart` to clean the stale JSON stored in `localStorage`.
- **Root Cause:** Read-only sanitization on parse.
- **Expected Behavior:** Persist cleaned cart back to `localStorage` when stale/corrupt entries were stripped.
- **Actual Behavior:** Corrupt entries stay inside `localStorage.getItem('supp_cart')` until next mutation.
- **Why the Issue Occurs:** `sanitizeStoredItems` discarded count isn't used inside `getCart()`.
- **Possible Consequences:** Repeated sanitization warnings/overhead on subsequent reads.
- **Dependencies:** None.
- **Recommended Solution:** In `getCart()`, if `rejectedCount > 0` (or duplicate IDs merged), call `saveCart(items)` or persist cleaned array cleanly.
- **How the Fix Should Be Tested:** Add test in `cartStorage.test.ts` verifying corrupt entries are cleaned out of `localStorage`.

### BUG-090: `feedbackUtils.ts` Production Logs & Zero-Rating Truthiness Check
- **Bug ID:** BUG-090
- **Category:** Utils & Services / Logging & Edge Cases
- **Severity:** LOW
- **Exact File Path:** `src/utils/feedbackUtils.ts` (L38, L67, L104, L112, L119)
- **Affected Function / Component:** `clearLocalFeedback`, `getFeedbackStats`, `feedbackConsoleCommands`
- **Detailed Explanation:** `getFeedbackStats` checks `if (f.rating)` instead of `typeof f.rating === 'number'` (ignoring `0` if ever stored), and console helpers emit logs unconditionally.
- **Root Cause:** Truthiness check and ungated `console.log`/`console.table`.
- **Expected Behavior:** Check `typeof f.rating === 'number' && Number.isFinite(f.rating)` and gate console commands cleanly.
- **Actual Behavior:** Rating `0` excluded from `withRatings` and `averageRating`.
- **Why the Issue Occurs:** JS truthiness filter `f => f.rating`.
- **Possible Consequences:** Inaccurate rating stats on edge `0` rating values.
- **Dependencies:** None.
- **Recommended Solution:** Check `typeof f.rating === 'number'` on L67 and gate production logs under `import.meta.env.DEV`.
- **How the Fix Should Be Tested:** Unit test `getFeedbackStats` with `rating: 0` entry.

### BUG-091: `LiveAccuracyMatcher` Weights Don't Renormalize When `useCosineSimilarity` Is `false`
- **Bug ID:** BUG-091
- **Category:** Utils & Services / Math
- **Severity:** LOW
- **Exact File Path:** `src/utils/liveAccuracyMatcher.ts` (L116-L117)
- **Affected Function / Component:** `calculateRawAccuracy`
- **Detailed Explanation:** When `useCosineSimilarity` is `false`, `overall = angleAccuracy * 0.6 + distanceAccuracy * 0.3`, capping maximum possible score at `90` instead of `100`!
- **Root Cause:** Missing weight sum normalization (`totalWeight = weights.angleAccuracy + weights.distanceAccuracy`).
- **Expected Behavior:** Divide by active weight sum (`0.9`) when cosine similarity is disabled (or remove dead `LiveAccuracyMatcher`).
- **Actual Behavior:** Max achievable `overall` score is `90%`.
- **Why the Issue Occurs:** Remaining `0.1` cosine weight simply dropped from sum.
- **Possible Consequences:** Artificially depressed accuracy scores when cosine mode is off.
- **Dependencies:** BUG-009.
- **Recommended Solution:** Normalize by active weight sum in `calculateRawAccuracy` (or remove dead `LiveAccuracyMatcher` cleanly).
- **How the Fix Should Be Tested:** Test or verify removal alongside BUG-009.

### BUG-092: `performanceUtils.ts` Production Logs & Un-cancellable `debounce`/`throttle`
- **Bug ID:** BUG-092
- **Category:** Utils & Services / Utilities
- **Severity:** LOW
- **Exact File Path:** `src/utils/performanceUtils.ts` (L88-L120, L274-L283)
- **Affected Function / Component:** `debounce`, `throttle`, `MemoryMonitor`
- **Detailed Explanation:** Generic `debounce`/`throttle` helpers do not expose a `.cancel()` method for unmount cleanup, and `MemoryMonitor` logs unconditionally if called directly.
- **Root Cause:** Minimal utility signatures and missing `DEV` log guard.
- **Expected Behavior:** Expose `.cancel()` on returned wrappers and gate `MemoryMonitor` console logs with `import.meta.env.DEV`.
- **Actual Behavior:** Callers using `debounce`/`throttle` cannot cancel pending timers on unmount.
- **Why the Issue Occurs:** Basic wrapper implementation.
- **Possible Consequences:** Late callbacks firing after unmount if `performanceUtils.debounce` is used in React code.
- **Dependencies:** None.
- **Recommended Solution:** Attach `.cancel()` to `debounce`/`throttle` return functions and guard logger output under `import.meta.env.DEV`.
- **How the Fix Should Be Tested:** Unit test `debounce(fn, 100).cancel()` prevents execution.

### BUG-093: `ErrorBoundary.tsx` Fallback Buttons Omit `type="button"`
- **Bug ID:** BUG-093
- **Category:** Components / Accessibility
- **Severity:** LOW
- **Exact File Path:** `src/components/ErrorBoundary.tsx` (L49, L52)
- **Affected Function / Component:** `ErrorBoundary.render`
- **Detailed Explanation:** `"Try Again"` and `"Reload Page"` `<Button>` elements lack explicit `type="button"`.
- **Root Cause:** Default button type omission.
- **Expected Behavior:** Add `type="button"` on all non-form-submit buttons.
- **Actual Behavior:** Implicit `type="submit"` if ever nested inside a form.
- **Why the Issue Occurs:** Attribute omitted in component JSX.
- **Possible Consequences:** Minor HTML semantics lint issue.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` to both `<Button>` instances.
- **How the Fix Should Be Tested:** Inspect rendered JSX / run `npm run typecheck`.

### BUG-094: `FeedbackModal.tsx` Uses Raw `<textarea>` & Lacks Focus Trap / Escape Dismissal
- **Bug ID:** BUG-094
- **Category:** Components / Accessibility & UI Consistency
- **Severity:** LOW
- **Exact File Path:** `src/components/FeedbackModal.tsx` (L177)
- **Affected Function / Component:** `FeedbackModal`
- **Detailed Explanation:** Uses an unstyled/raw `<textarea>` instead of `@/components/ui/textarea`, and custom fixed overlay lacks keyboard `Escape` dismissal and Radix Dialog focus trapping.
- **Root Cause:** Hand-rolled modal container instead of `@/components/ui/dialog`.
- **Expected Behavior:** Use `<Dialog>` + `<Textarea>` for consistent theme styling, `Escape` closing, and keyboard focus trapping.
- **Actual Behavior:** Focus can tab behind the modal overlay and `Escape` does not close it.
- **Why the Issue Occurs:** Custom `fixed inset-0` overlay div.
- **Possible Consequences:** Degraded keyboard accessibility in Feedback dialog.
- **Dependencies:** None.
- **Recommended Solution:** Migrate `FeedbackModal.tsx` overlay to shadcn `<Dialog>` / `<Textarea>`.
- **How the Fix Should Be Tested:** Open modal, press `Escape`, and confirm clean dismissal + tab trapping.

### BUG-095: `StarRating.tsx` Uses Light-Theme `text-gray-500` Class
- **Bug ID:** BUG-095
- **Category:** Components / UI Contrast
- **Severity:** LOW
- **Exact File Path:** `src/components/gym/StarRating.tsx` (L80, L98)
- **Affected Function / Component:** `StarRating`
- **Detailed Explanation:** Uses hardcoded `text-gray-500` rather than `text-muted-foreground`.
- **Root Cause:** Light-mode utility token left from initial design.
- **Expected Behavior:** Consistent `text-muted-foreground` token matching dark UI surfaces.
- **Actual Behavior:** Slightly dimmer fixed gray contrast regardless of theme tokens.
- **Why the Issue Occurs:** Non-semantic color utility.
- **Possible Consequences:** Minor theme inconsistency.
- **Dependencies:** None.
- **Recommended Solution:** Replace `text-gray-500` with `text-muted-foreground`.
- **How the Fix Should Be Tested:** Visually inspect `StarRating` in GymLocator.

### BUG-096: `GymInfoWindow.tsx` Uses Array Index Key & Un-typed Buttons
- **Bug ID:** BUG-096
- **Category:** Components / React Keys & HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/components/maps/GymInfoWindow.tsx` (L92, L104, L111)
- **Affected Function / Component:** `InfoWindowContent`
- **Detailed Explanation:** Maps photos with `key={index}` (L92) and omits `type="button"` on `"See Reviews"` and `"Directions"` buttons (L104, L111).
- **Root Cause:** Array index used as React key and default button type omitted.
- **Expected Behavior:** Use `key={photo}` (or `${photo}-${index}`) and `type="button"`.
- **Actual Behavior:** Index key on dynamic photo lists and implicit button types.
- **Why the Issue Occurs:** Quick JSX authoring.
- **Possible Consequences:** Minor React reconciliation / HTML semantics issue.
- **Dependencies:** None.
- **Recommended Solution:** Update L92 to `key={photo}` and add `type="button"` on L104/L111.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `npm run build`.

### BUG-097: `GymMarker.tsx` Effect Depends on `gym.location` Object Reference
- **Bug ID:** BUG-097
- **Category:** Components / Performance
- **Severity:** LOW
- **Exact File Path:** `src/components/maps/GymMarker.tsx` (L82-L86)
- **Affected Function / Component:** `useEffect` position sync
- **Detailed Explanation:** `[marker, gym.location]` runs `marker.setPosition(...)` on every parent render whenever `gym.location` is recreated as `{ lat, lng }`.
- **Root Cause:** Object reference in dependency array instead of primitive coordinates.
- **Expected Behavior:** Depend on `[marker, gym.location.lat, gym.location.lng]`.
- **Actual Behavior:** Unnecessary `google.maps.Marker.setPosition` calls when parent re-renders with fresh `location` object.
- **Why the Issue Occurs:** Non-primitive dependency in `useEffect`.
- **Possible Consequences:** Extra Google Maps DOM mutations on re-renders.
- **Dependencies:** None.
- **Recommended Solution:** Change dependency array to `[marker, gym.location.lat, gym.location.lng]`.
- **How the Fix Should Be Tested:** Re-render `GymMarker` with new `{ lat, lng }` object with identical numbers and confirm `setPosition` isn't re-invoked.

### BUG-098: `MapErrorBoundary.tsx` Calls Redundant `setState` in `componentDidCatch` & Omits `type="button"`
- **Bug ID:** BUG-098
- **Category:** Components / React Best Practices
- **Severity:** LOW
- **Exact File Path:** `src/components/maps/MapErrorBoundary.tsx` (L36-L39, L64)
- **Affected Function / Component:** `componentDidCatch`, fallback `<Button>`
- **Detailed Explanation:** `getDerivedStateFromError` already sets `hasError: true`, so calling `this.setState(...)` inside `componentDidCatch` triggers a redundant second error-boundary render; reset button omits `type="button"`.
- **Root Cause:** Redundant `setState` in lifecycle method.
- **Expected Behavior:** Keep `componentDidCatch` strictly for error logging (`errorInfo` in state if needed inside `getDerivedStateFromError` or logging) and add `type="button"`.
- **Actual Behavior:** Extra render pass during error capture.
- **Why the Issue Occurs:** Boilerplate React 16 pattern.
- **Possible Consequences:** Minor unnecessary double render on error.
- **Dependencies:** None.
- **Recommended Solution:** Remove redundant `this.setState` on L36-39 (or store `errorInfo` cleanly only if displayed) and add `type="button"`.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and `npm run build`.

### BUG-099: `MapErrorHandler.tsx` Uses Index Key & Missing `type="button"`
- **Bug ID:** BUG-099
- **Category:** Components / React Keys & HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/components/maps/MapErrorHandler.tsx` (L101, L102)
- **Affected Function / Component:** `MapErrorHandler`
- **Detailed Explanation:** `"Try Again"` button omits `type="button"` (L101) and suggestion `<li>` elements use `key={index}` (L102).
- **Root Cause:** Index key and default button type.
- **Expected Behavior:** Add `type="button"` and `key={suggestion}`.
- **Actual Behavior:** Minor semantics and key nitpick.
- **Why the Issue Occurs:** Quick JSX list rendering.
- **Possible Consequences:** Negligible; lint/code quality hygiene.
- **Dependencies:** None.
- **Recommended Solution:** Update L101–102 with `type="button"` and `key={suggestion}`.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-100: `MapWrapper.tsx` Reload Button Omits `type="button"`
- **Bug ID:** BUG-100
- **Category:** Components / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/components/maps/MapWrapper.tsx` (L38)
- **Affected Function / Component:** `render` (`Status.FAILURE`)
- **Detailed Explanation:** `"Reload Page"` `<Button>` omits `type="button"`.
- **Root Cause:** Omitted explicit button type.
- **Expected Behavior:** `<Button type="button" ...>`.
- **Actual Behavior:** Defaults to `type="submit"`.
- **Why the Issue Occurs:** Default HTML `<button>` behavior.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L38.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-101: `CategoryFilter.tsx` Filter Buttons Omit `type="button"`
- **Bug ID:** BUG-101
- **Category:** Components / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/components/supplements/CategoryFilter.tsx` (L24)
- **Affected Function / Component:** `CategoryFilter`
- **Detailed Explanation:** Category `<Button>` items omit `type="button"`.
- **Root Cause:** Omitted `type="button"` prop.
- **Expected Behavior:** Explicit `type="button"` on non-submit action buttons.
- **Actual Behavior:** Implicit `type="submit"`.
- **Why the Issue Occurs:** Omitted attribute.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L24.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-102: `ProductCard.tsx` Uses Array Index Key on Star List
- **Bug ID:** BUG-102
- **Category:** Components / React Keys
- **Severity:** LOW
- **Exact File Path:** `src/components/supplements/ProductCard.tsx` (L78)
- **Affected Function / Component:** `ProductCard`
- **Detailed Explanation:** Uses array index key (`key={i}`) on mapped star/feature list.
- **Root Cause:** Index key on fixed array map.
- **Expected Behavior:** Use semantic key (`key={`${product.id}-star-${i}`}` or feature string).
- **Actual Behavior:** Bare `key={i}`.
- **Why the Issue Occurs:** Standard `.map((_, i) => ...)` shorthand.
- **Possible Consequences:** Minor React key hygiene nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Use explicit semantic key cleanly.
- **How the Fix Should Be Tested:** Run `npm run build`.

### BUG-103: `SupplementsShoppingCart.tsx` Checkout Button Omits `type="button"`
- **Bug ID:** BUG-103
- **Category:** Components / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/components/supplements/SupplementsShoppingCart.tsx` (L152)
- **Affected Function / Component:** `SupplementsShoppingCart`
- **Detailed Explanation:** `"Checkout"` `<Button>` omits `type="button"`.
- **Root Cause:** Omitted `type="button"`.
- **Expected Behavior:** Explicit `type="button"`.
- **Actual Behavior:** Defaults to `type="submit"`.
- **Why the Issue Occurs:** Attribute omitted.
- **Possible Consequences:** Minor HTML semantics nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L152.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-104: `ConcurrentWebcamFeed.tsx` Production Logs & Missing `type="button"` / `aria-label`
- **Bug ID:** BUG-104
- **Category:** Components / Logging & Accessibility
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/ConcurrentWebcamFeed.tsx` (L45, L328, L372, L467, L479)
- **Affected Function / Component:** `ConcurrentWebcamFeed`
- **Detailed Explanation:** Emits production `console.log` calls (L45, L328), omits `type="button"` on Enable/Toggle/Stop `<button>` elements (L372, L467, L479), and omits `aria-label` on icon-only metrics toggle button (L467).
- **Root Cause:** Ungated debug logs and omitted HTML button accessibility attributes.
- **Expected Behavior:** Gate logs behind `import.meta.env.DEV`, add `type="button"`, and add `aria-label="Toggle advanced metrics"`.
- **Actual Behavior:** Noisy logs in prod and screen-reader unlabeled icon button.
- **Why the Issue Occurs:** Native `<button>` elements without accessible labels or DEV log gates.
- **Possible Consequences:** Console noise and screen-reader ambiguity.
- **Dependencies:** None.
- **Recommended Solution:** Gate `console.log` calls behind `import.meta.env.DEV` and add `type="button"` + `aria-label`.
- **How the Fix Should Be Tested:** Run `npm run typecheck` and verify attributes.

### BUG-105: `EnhancedOutputSystem.tsx` Missing `type="button"`, `aria-label` & Index Key
- **Bug ID:** BUG-105
- **Category:** Components / Accessibility & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/EnhancedOutputSystem.tsx` (L225, L237, L249, L376, L398)
- **Affected Function / Component:** `EnhancedOutputSystem`
- **Detailed Explanation:** Action/toggle buttons omit `type="button"` / `aria-label` (L225, L237, L249, L376) and mapped list uses `key={index}` (L398).
- **Root Cause:** Omitted button semantics and array index key.
- **Expected Behavior:** Add `type="button"`, descriptive `aria-label` attributes, and stable `key={item}` / `key={joint.jointName}`.
- **Actual Behavior:** Unlabeled icon buttons and index list keys.
- **Why the Issue Occurs:** Quick UI markup.
- **Possible Consequences:** Minor accessibility & React key hygiene gaps.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"`, `aria-label`, and stable key.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-106: `IdealPoseCanvas.tsx` Treats Speed `0` as `1` via `curSpeed || 1`
- **Bug ID:** BUG-106
- **Category:** Components / Edge Case
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/IdealPoseCanvas.tsx` (L542)
- **Affected Function / Component:** `IdealPoseCanvas` animation loop
- **Detailed Explanation:** `curSpeed || 1` treats explicit `speed={0}` as `1` instead of pausing animation advance cleanly (`curSpeed ?? 1`).
- **Root Cause:** Logical OR fallback (`||`) instead of nullish coalescing (`??`).
- **Expected Behavior:** `speed={0}` freezes cycle progression at `0` speed; undefined defaults to `1`.
- **Actual Behavior:** Passing `speed={0}` runs at `1x` speed.
- **Why the Issue Occurs:** `0` is falsy in JS.
- **Possible Consequences:** Cannot pause speed via `speed={0}` (must use `isPlaying={false}`).
- **Dependencies:** None.
- **Recommended Solution:** Replace `curSpeed || 1` with `curSpeed ?? 1`.
- **How the Fix Should Be Tested:** Add test case or verify `IdealPoseCanvas.test.tsx`.

### BUG-107: `MetricsPanel.tsx` Uses Array Index Key on Feedback List
- **Bug ID:** BUG-107
- **Category:** Components / React Keys
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/MetricsPanel.tsx` (L61)
- **Affected Function / Component:** `MetricsPanel`
- **Detailed Explanation:** Uses `key={i}` in region metrics list map instead of stable region/label key.
- **Root Cause:** Index key shorthand.
- **Expected Behavior:** Key by `metric.label` / `region`.
- **Actual Behavior:** Uses array index key.
- **Why the Issue Occurs:** Standard `.map((..., i) => ...)` index usage.
- **Possible Consequences:** Negligible React reconciliation nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Use `key={region}` / `key={item.name}`.
- **How the Fix Should Be Tested:** Run `npm run build`.

### BUG-108: `TrainerImageUpload.tsx` Upload Button Omits `type="button"`
- **Bug ID:** BUG-108
- **Category:** Components / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/TrainerImageUpload.tsx` (L74)
- **Affected Function / Component:** `TrainerImageUpload`
- **Detailed Explanation:** `"Choose Image"` `<button>` omits `type="button"`.
- **Root Cause:** Omitted button `type`.
- **Expected Behavior:** Explicit `type="button"`.
- **Actual Behavior:** Defaults to `type="submit"`.
- **Why the Issue Occurs:** Attribute omitted.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L74.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-109: `VideoSkeletonOverlay.tsx` Uses Array Index Keys on Bones & Keypoints
- **Bug ID:** BUG-109
- **Category:** Components / React Keys
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/VideoSkeletonOverlay.tsx` (L42, L61)
- **Affected Function / Component:** `VideoSkeletonOverlay`
- **Detailed Explanation:** Uses `key={`connection-${idx}`}` and `key={`keypoint-${idx}`}` instead of bone index pairs (`${startIdx}-${endIdx}`) and `kp.name ?? idx`.
- **Root Cause:** Generic index keys.
- **Expected Behavior:** Descriptive stable keys (`${startIdx}-${endIdx}` and `kp.name ?? idx`).
- **Actual Behavior:** Positional index keys.
- **Why the Issue Occurs:** Minimal key naming.
- **Possible Consequences:** Pure code hygiene nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Update keys cleanly on L33/L52 (`${startIdx}-${endIdx}` and `kp.name ?? idx`).
- **How the Fix Should Be Tested:** Run `npm run build`.

### BUG-110: `YouTubePlayer.tsx` (`poseMatch`) Unlabeled URL Input & Un-typed Buttons
- **Bug ID:** BUG-110
- **Category:** Components / Accessibility
- **Severity:** LOW
- **Exact File Path:** `src/components/poseMatch/YouTubePlayer.tsx` (L139, L191, L210)
- **Affected Function / Component:** `YouTubePlayer`
- **Detailed Explanation:** YouTube URL `<input>` lacks `aria-label` (L139) and capture/example buttons omit `type="button"` (L191, L210).
- **Root Cause:** Missing a11y/HTML attributes.
- **Expected Behavior:** Explicit `aria-label="YouTube video URL"` and `type="button"`.
- **Actual Behavior:** Screen-reader unlabeled text input and un-typed buttons.
- **Why the Issue Occurs:** Quick JSX markup.
- **Possible Consequences:** Accessibility audit flags on `PoseMatch`.
- **Dependencies:** None.
- **Recommended Solution:** Add `aria-label="YouTube video URL"` and `type="button"`.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-111: Seven `react-refresh/only-export-components` Warnings in `src/components/ui/*`
- **Bug ID:** BUG-111
- **Category:** UI Primitives / ESLint
- **Severity:** LOW
- **Exact File Path:** `src/components/ui/{badge.tsx:29, button.tsx:47, form.tsx:129, navigation-menu.tsx:111, sidebar.tsx:636, sonner.tsx:27, toggle.tsx:37}`
- **Affected Function / Component:** Non-component exports (`badgeVariants`, `buttonVariants`, `useFormField`, `navigationMenuTriggerStyle`, `useSidebar`, `toast`, `toggleVariants`)
- **Detailed Explanation:** These 7 shadcn/ui primitives produce all 7 remaining ESLint warnings across the entire repository because they co-export variant constants/hooks with React components.
- **Root Cause:** Standard shadcn/ui component-plus-variants file structure under Vite `react-refresh` rule.
- **Expected Behavior:** Zero ESLint warnings across `src/`.
- **Actual Behavior:** `eslint .` exits `0` with 7 `react-refresh/only-export-components` warnings.
- **Why the Issue Occurs:** `eslint-plugin-react-refresh` warns whenever files export non-component symbols alongside components.
- **Possible Consequences:** Slightly slower HMR fallback in dev when editing those 7 UI primitives.
- **Dependencies:** None.
- **Recommended Solution:** Move variant/hook exports into separate `.ts` helper files or disable `react-refresh/only-export-components` solely for `src/components/ui/**`.
- **How the Fix Should Be Tested:** Run `npm run lint` and verify `0 errors, 0 warnings`.

### BUG-112: `InputOTPSlot` Reads `inputOTPContext.slots[index]` Without Undefined Guard
- **Bug ID:** BUG-112
- **Category:** UI Primitives / Null Safety
- **Severity:** LOW
- **Exact File Path:** `src/components/ui/input-otp.tsx` (L29)
- **Affected Function / Component:** `InputOTPSlot`
- **Detailed Explanation:** Destructures `{ char, hasFakeCaret, isActive } = inputOTPContext.slots[index]` directly without guarding out-of-bounds `index` (throws if `slots[index]` is `undefined`).
- **Root Cause:** Direct array index destructuring without optional chaining / fallback.
- **Expected Behavior:** Safely guard `const slot = inputOTPContext.slots[index]; if (!slot) return null;`.
- **Actual Behavior:** Throws `TypeError` if `index >= maxLength`.
- **Why the Issue Occurs:** Stock shadcn `input-otp.tsx` assumes valid `index` matching `maxLength`.
- **Possible Consequences:** Crash if rendered with mismatched slot indices.
- **Dependencies:** None.
- **Recommended Solution:** Guard `const slot = inputOTPContext.slots[index];` before destructuring on L29.
- **How the Fix Should Be Tested:** Render `InputOTPSlot` with out-of-range index and confirm graceful render.

### BUG-113: `SidebarProvider` Sets Persistence Cookie Without `SameSite=Lax`
- **Bug ID:** BUG-113
- **Category:** UI Primitives / Browser Compatibility
- **Severity:** LOW
- **Exact File Path:** `src/components/ui/sidebar.tsx` (L68)
- **Affected Function / Component:** `SidebarProvider` (`setOpen`)
- **Detailed Explanation:** Writes `document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`` without `; SameSite=Lax`.
- **Root Cause:** Stock shadcn cookie string omitted `SameSite`.
- **Expected Behavior:** Include `; SameSite=Lax` explicitly on UI state cookies.
- **Actual Behavior:** Modern browsers emit devtools SameSite cookie warnings or default behavior notices.
- **Why the Issue Occurs:** Attribute omitted in cookie template string.
- **Possible Consequences:** DevTools console warnings when sidebar state persists.
- **Dependencies:** None.
- **Recommended Solution:** Append `; SameSite=Lax` on L68.
- **How the Fix Should Be Tested:** Check `document.cookie` format when toggling sidebar state.

### BUG-114: `sonner.tsx` Calls `useTheme()` Without `ThemeProvider`, Defaulting to `'system'`
- **Bug ID:** BUG-114
- **Category:** UI Primitives / Theme Consistency
- **Severity:** LOW
- **Exact File Path:** `src/components/ui/sonner.tsx` (L7)
- **Affected Function / Component:** `Toaster`
- **Detailed Explanation:** Calls `const { theme = "system" } = useTheme()` from `next-themes`, but no `<ThemeProvider>` is mounted in `App.tsx`, so users with OS light theme see light-styled Sonner toasts over a dark app!
- **Root Cause:** `next-themes` hook reads `"system"` when unmounted inside a fixed dark-themed app.
- **Expected Behavior:** Force `theme="dark"` on `<Sonner>` (or mount `<ThemeProvider defaultTheme="dark">` in `App.tsx`).
- **Actual Behavior:** OS light-mode users see light/white toast notifications clashing with dark UI.
- **Why the Issue Occurs:** Unused `next-themes` provider dependency.
- **Possible Consequences:** Visual toast mismatch for OS light-mode users.
- **Dependencies:** BUG-011.
- **Recommended Solution:** Pass `theme="dark"` (or mount `<ThemeProvider defaultTheme="dark">`) in `sonner.tsx` / `App.tsx`.
- **How the Fix Should Be Tested:** Inspect rendered Sonner `<ol data-sonner-toaster data-theme="dark">`.

### BUG-115: `Achievements.tsx` Un-typed Button & Array Index Keys
- **Bug ID:** BUG-115
- **Category:** Pages / HTML Semantics & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/Achievements.tsx` (L160, L215, L236)
- **Affected Function / Component:** `Achievements`
- **Detailed Explanation:** A `<Button>` omits `type="button"` (L160) and badge/achievement lists fall back to index keys (`key={i}` / `idx`) on L215 and L236.
- **Root Cause:** Missing button `type` and index keys.
- **Expected Behavior:** Add `type="button"` and key items by unique `id`/`slug`.
- **Actual Behavior:** Minor semantics and key nitpick.
- **Why the Issue Occurs:** Quick JSX list rendering.
- **Possible Consequences:** Minor React/HTML hygiene gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` and unique keys cleanly.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-116: `BMI.tsx` Header Navigation Buttons Omit `type="button"`
- **Bug ID:** BUG-116
- **Category:** Pages / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/pages/BMI.tsx` (L32-L33)
- **Affected Function / Component:** `BMIPage`
- **Detailed Explanation:** Progress and Achievements `<Button>` elements omit `type="button"`.
- **Root Cause:** Default button type omission.
- **Expected Behavior:** Explicit `type="button"`.
- **Actual Behavior:** Implicit `type="submit"`.
- **Why the Issue Occurs:** Omitted attribute.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L32–33.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-117: `Checkout.tsx` Misleading `"Payment failed"` Error Copy & Un-typed Buttons
- **Bug ID:** BUG-117
- **Category:** Pages / UX Copy & HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/pages/Checkout.tsx` (L198, L210, L223)
- **Affected Function / Component:** `Checkout` (`handlePay`, header/empty-cart buttons)
- **Detailed Explanation:** Catch block displays `"Payment failed. Please try again."` (L198) even though no payment gateway is integrated yet (`create_supplement_order` places the order directly), and `"Back to Store"` / `"Browse Supplements"` buttons omit `type="button"`.
- **Root Cause:** Leftover copy and omitted button type.
- **Expected Behavior:** Copy reads `"Failed to place order. Please try again."` and non-submit buttons specify `type="button"`.
- **Actual Behavior:** Misleading payment gateway error message and implicit button types.
- **Why the Issue Occurs:** Copy from earlier prototype.
- **Possible Consequences:** Confusing error text if network call throws.
- **Dependencies:** None.
- **Recommended Solution:** Update L198 toast text and add `type="button"` on L210 and L223.
- **How the Fix Should Be Tested:** Verify L198 copy and button props.

### BUG-118: `Dashboard.tsx` Header & Card Action Buttons Omit `type="button"`
- **Bug ID:** BUG-118
- **Category:** Pages / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/pages/Dashboard.tsx` (L183-L189, L252)
- **Affected Function / Component:** `Dashboard`
- **Detailed Explanation:** Progress, Achievements, Sign Out, and Start `<Button>` elements omit `type="button"`.
- **Root Cause:** Default button type omission.
- **Expected Behavior:** Explicit `type="button"` on all non-submit buttons.
- **Actual Behavior:** Implicit `type="submit"`.
- **Why the Issue Occurs:** Omitted attribute.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` to buttons on L183–189 and L252.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-119: `ExerciseFormAccuracy.tsx` Feedback List Uses Array Index Key
- **Bug ID:** BUG-119
- **Category:** Pages / React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/ExerciseFormAccuracy.tsx` (L524)
- **Affected Function / Component:** Issues/tips list
- **Detailed Explanation:** Uses array index key (`key={idx}`) when mapping rendered issues.
- **Root Cause:** Positional index key.
- **Expected Behavior:** Key by issue string (`key={issue}`).
- **Actual Behavior:** Positional index key.
- **Why the Issue Occurs:** Standard `.map((issue, idx) => ...)` shorthand.
- **Possible Consequences:** Pure React key hygiene nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Replace index key with `key={issue}`.
- **How the Fix Should Be Tested:** Run `npm run build`.

### BUG-120: `GymLocator.tsx` Un-typed Buttons & Array Index Keys
- **Bug ID:** BUG-120
- **Category:** Pages / HTML Semantics & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/GymLocator.tsx` (L181, L185, L189, L228, L296, L305, L330, L346)
- **Affected Function / Component:** `GymLocator`
- **Detailed Explanation:** Control/dialog `<Button>` elements omit `type="button"` and opening hours / reviews lists use `key={idx}` / `key={index}`.
- **Root Cause:** Omitted `type="button"` and positional index keys.
- **Expected Behavior:** Explicit `type="button"` and composite keys (`key={line}`, `key={`${review.author}-${review.time}`}`).
- **Actual Behavior:** Un-typed buttons and index keys.
- **Why the Issue Occurs:** Quick UI markup.
- **Possible Consequences:** Minor React/HTML hygiene nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` and stable composite keys cleanly.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-121: `Index.tsx` Un-typed Buttons & Array Index Keys
- **Bug ID:** BUG-121
- **Category:** Pages / HTML Semantics & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/Index.tsx` (L85, L92, L136, L144, L172, L241, L277)
- **Affected Function / Component:** `Index`
- **Detailed Explanation:** Header and hero/CTA buttons omit `type="button"` and mapped features/cards use `key={index}`.
- **Root Cause:** Omitted button types and index keys.
- **Expected Behavior:** Explicit `type="button"` and `key={feature.title}` / `key={step.title}`.
- **Actual Behavior:** Un-typed buttons and index keys.
- **Why the Issue Occurs:** Initial starter markup.
- **Possible Consequences:** Minor HTML/React hygiene nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` and unique string keys.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-122: `Membership.tsx` Back/Action Button Omits `type="button"`
- **Bug ID:** BUG-122
- **Category:** Pages / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/pages/Membership.tsx` (L101)
- **Affected Function / Component:** `Membership`
- **Detailed Explanation:** `<Button>` omits `type="button"`.
- **Root Cause:** Omitted prop.
- **Expected Behavior:** Explicit `type="button"`.
- **Actual Behavior:** Implicit `type="submit"`.
- **Why the Issue Occurs:** Attribute omitted.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L101.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-123: `MembershipDetails.tsx` Buttons Omit `type="button"`
- **Bug ID:** BUG-123
- **Category:** Pages / HTML Semantics
- **Severity:** LOW
- **Exact File Path:** `src/pages/MembershipDetails.tsx` (L278, L300)
- **Affected Function / Component:** `MembershipDetails`
- **Detailed Explanation:** `"Full Map View"` and `"Open Gym Locator"` `<Button>` elements omit `type="button"`.
- **Root Cause:** Omitted prop.
- **Expected Behavior:** Explicit `type="button"`.
- **Actual Behavior:** Implicit `type="submit"`.
- **Why the Issue Occurs:** Attribute omitted.
- **Possible Consequences:** Minor HTML semantics gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` on L278 and L300.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-124: `PoseMatch.tsx` Production Console Logs & Index Key
- **Bug ID:** BUG-124
- **Category:** Pages / Logging & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/PoseMatch.tsx` (L121, L211, L547)
- **Affected Function / Component:** `PoseMatch`
- **Detailed Explanation:** Production `console.log` calls on L121 & L211 and index key on L547.
- **Root Cause:** Ungated `console.log` and positional list key.
- **Expected Behavior:** Gate logs with `import.meta.env.DEV` and use stable key.
- **Actual Behavior:** Console clutter in production.
- **Why the Issue Occurs:** Debug statements left in page component.
- **Possible Consequences:** Minor console noise.
- **Dependencies:** None.
- **Recommended Solution:** Wrap `console.log` with `if (import.meta.env.DEV)` and replace L547 index key.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-125: `Progress.tsx` Un-typed Buttons & Index Key on Exercise List
- **Bug ID:** BUG-125
- **Category:** Pages / HTML Semantics & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/Progress.tsx` (L126, L146, L179)
- **Affected Function / Component:** `Progress`
- **Detailed Explanation:** Navigation/Back buttons omit `type="button"` (L126, L146) and list uses index key (L179).
- **Root Cause:** Omitted prop and index key.
- **Expected Behavior:** Explicit `type="button"` and key by `item.name`.
- **Actual Behavior:** Un-typed buttons and index key.
- **Why the Issue Occurs:** Quick JSX authoring.
- **Possible Consequences:** Minor React/HTML hygiene nitpick.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` and `key={d.name}` cleanly.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-126: `Supplements.tsx` Shipping Copy (`"over $50"` vs `$50+`), Missing Search `aria-label` & Un-synced Cross-Tab Cart
- **Bug ID:** BUG-126
- **Category:** Pages / Copy, A11y & Storage Sync
- **Severity:** LOW
- **Exact File Path:** `src/pages/Supplements.tsx` (L159, L173, L185, L214)
- **Affected Function / Component:** `Supplements`
- **Detailed Explanation:** Banner states `"Free shipping on orders over $50!"` while threshold is `>= $50` (`$50+`), search `<Input>` lacks `aria-label`, `"Shop Now"` / `"Filters"` buttons omit `type="button"`, and `cartItems` doesn't sync via `window` `'storage'` event across tabs.
- **Root Cause:** Copy mismatch after `>= 50` fix, missing `aria-label`/`type="button"`, and no `'storage'` listener.
- **Expected Behavior:** Copy reads `"Free shipping on orders $50+!"`, search input has `aria-label="Search supplements"`, buttons include `type="button"`, and cross-tab `'storage'` updates `cartItems`.
- **Actual Behavior:** Slightly inaccurate copy at `$50.00` and out-of-sync cart badge if another tab modifies `"supp_cart"`.
- **Why the Issue Occurs:** Copy not updated after PR 6 shipping threshold fix (`>` -> `>=`).
- **Possible Consequences:** Minor UX confusion and multi-tab cart drift.
- **Dependencies:** None.
- **Recommended Solution:** Update L173 copy, add `aria-label` & `type="button"`, and listen to `window.addEventListener('storage', ...)` on `CART_STORAGE_KEY`.
- **How the Fix Should Be Tested:** Simulate `storage` event on `CART_STORAGE_KEY` in multi-tab scenario / unit test.

### BUG-127: `SupplementsProductDetail.tsx` Copy (`"over $50"`), Index Keys & Un-typed Buttons
- **Bug ID:** BUG-127
- **Category:** Pages / Copy, A11y & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/SupplementsProductDetail.tsx` (L142, L146, L157, L194, L251, L259, L270, L283, L316, L352)
- **Affected Function / Component:** `SupplementsProductDetail`
- **Detailed Explanation:** Copies `"over $50"` instead of `"$50+"` (L283), uses index keys on stars/benefits (L194, L316, L352), and omits `type="button"` on header/quantity/cart buttons.
- **Root Cause:** Copy drift and missing button/key attributes.
- **Expected Behavior:** Explicit `type="button"`, semantic keys (`key={benefit}`), and `"$50+"` shipping copy.
- **Actual Behavior:** Un-typed buttons, index keys, and outdated `"over $50"` wording.
- **Why the Issue Occurs:** Template markup carried over.
- **Possible Consequences:** Minor copy inconsistency and a11y nitpicks.
- **Dependencies:** BUG-126.
- **Recommended Solution:** Add `type="button"`, use `key={benefit}`, and update L283 copy.
- **How the Fix Should Be Tested:** Inspect rendered JSX / `npm run build`.

### BUG-128: `Workout.tsx` Buttons Omit `type="button"` & Guide Lists Use Index Keys
- **Bug ID:** BUG-128
- **Category:** Pages / HTML Semantics & React Keys
- **Severity:** LOW
- **Exact File Path:** `src/pages/Workout.tsx` (L906, L922, L937, L965, L1005, L1091, L1106, L1116, L1128, L1298, L1316, L1366)
- **Affected Function / Component:** `Workout`
- **Detailed Explanation:** Multiple interactive `<Button>` elements omit `type="button"` and issues/suggestions lists use `key={idx}`.
- **Root Cause:** Omitted button `type` and index list keys.
- **Expected Behavior:** Explicit `type="button"` and `key={issue}` / `key={suggestion}`.
- **Actual Behavior:** Implicit `type="submit"` and index keys.
- **Why the Issue Occurs:** Standard JSX authoring.
- **Possible Consequences:** Minor React/HTML hygiene gap.
- **Dependencies:** None.
- **Recommended Solution:** Add `type="button"` and string keys cleanly.
- **How the Fix Should Be Tested:** Run `npm run typecheck`.

### BUG-129: `useVoiceCoach.test.ts` Does Not Cover `POSITIVE_COOLDOWN_MS` (12s) Gating
- **Bug ID:** BUG-129
- **Category:** Tests / Coverage Gap
- **Severity:** LOW
- **Exact File Path:** `src/hooks/__tests__/useVoiceCoach.test.ts` (L1-L342)
- **Affected Function / Component:** Positive reinforcement cooldown path (`GOOD_FORM_SUSTAIN_MS` / `POSITIVE_COOLDOWN_MS`)
- **Detailed Explanation:** Existing 7 tests verify mute, persistence, normal cooldowns, rep interruption, async `onend`, and plank 10s milestones, but never test sustained good form (`>= 85`, no cue for 1500ms) positive reinforcement and its 12000ms cooldown suppression.
- **Root Cause:** Missing test scenario for positive feedback branch in `processFrameFeedback`.
- **Expected Behavior:** Dedicated test verifying `"Good form"` / `"Keep it steady"` fires once after 1500ms sustained >=85 score and is suppressed for 12000ms.
- **Actual Behavior:** Positive reinforcement branch (`L305-L323` of `useVoiceCoach.ts`) lacks regression coverage.
- **Why the Issue Occurs:** Focused first on correction anti-spam and high-priority reps/milestones.
- **Possible Consequences:** Undetected regression if positive cooldown logic changes.
- **Dependencies:** BUG-010.
- **Recommended Solution:** Add a Vitest case in `useVoiceCoach.test.ts` advancing fake timers across 1500ms and 12000ms.
- **How the Fix Should Be Tested:** Run `npm test`.

### BUG-130: `cartStorage.test.ts` Mutates Shared `SUPPLEMENTS_BY_ID` Module Export During Test
- **Bug ID:** BUG-130
- **Category:** Tests / Test Isolation
- **Severity:** LOW
- **Exact File Path:** `src/utils/__tests__/cartStorage.test.ts` (L131-L146)
- **Affected Function / Component:** `"grants free shipping at exact $50.00 subtotal threshold"`
- **Detailed Explanation:** Temporarily inserts and deletes `"test-exact-25"` directly on the imported `SUPPLEMENTS_BY_ID` singleton object (instead of using existing catalog items or mocking), polluting shared state if concurrent/interleaved code reads `SUPPLEMENTS_BY_ID`.
- **Root Cause:** Direct mutation of imported catalog object to fabricate a `$25.00` test item (`1` + `2` = `$89.98`, whereas no single item is `$25.00`).
- **Expected Behavior:** Use `vi.spyOn` or keep catalog object immutable (note `"6"` at `$24.99` x 2 = `$49.98` is under `$50`, so mocking/copying or adding a non-mutating test helper avoids mutating exported catalog data).
- **Actual Behavior:** Mutates `SUPPLEMENTS_BY_ID` live during the test run.
- **Why the Issue Occurs:** Quick `try { ... } finally { delete ... }` shortcut.
- **Possible Consequences:** Fragile test isolation under shared-module/non-isolated test runners.
- **Dependencies:** None.
- **Recommended Solution:** Freeze `SUPPLEMENTS_BY_ID` or test exact `$50` boundary via a clean fixture/spy without mutating module exports.
- **How the Fix Should Be Tested:** Run `npm test`.

### BUG-131: `create_supplement_order` Raw `::INTEGER` Cast Throws SQL `22P02` Instead of Friendly Error on Non-Numeric Quantity
- **Bug ID:** BUG-131
- **Category:** Supabase & Backend / Input Validation
- **Severity:** LOW
- **Exact File Path:** `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L604)
- **Affected Function / Component:** `create_supplement_order`
- **Detailed Explanation:** Line 604 performs `SUM((elem->>'quantity')::INTEGER)::INTEGER` directly in SQL before checking `v_quantity`, throwing raw `22P02` invalid integer syntax (or `22003` numeric out-of-range on huge numbers) instead of controlled `22023` `'Invalid item quantity'`.
- **Root Cause:** Unchecked type cast directly on untrusted JSONB text value.
- **Expected Behavior:** Validate `elem->>'quantity' ~ '^\d{1,3}$'` (positive integer within safe digits) before casting to `INTEGER`, raising clean `ERRCODE = '22023'` otherwise.
- **Actual Behavior:** Malformed JSONB `{"quantity": "abc"}` or `{"quantity": "99999999999"}` raises raw Postgres cast/overflow exception.
- **Why the Issue Occurs:** Inline `(elem->>'quantity')::INTEGER` inside `GROUP BY` aggregate query.
- **Possible Consequences:** Unstructured SQL error codes returned to API clients on malformed RPC inputs.
- **Dependencies:** BUG-133.
- **Recommended Solution:** Validate regex `'^\d{1,3}$'` inside the loop / `CASE WHEN` guard before `::INTEGER` in a forward migration.
- **How the Fix Should Be Tested:** Call `create_supplement_order` with `"quantity": "abc"` and `"quantity": "99999999999"` and verify controlled `22023` validation exception.

---

## Phase 6: Independent Principal Engineer Re-Audit Findings

The independent re-audit verified all 131 issues above against the current codebase and identified **2 additional missed defects** plus **3 scope/audit observations**:

### Additional Bugs Discovered

### BUG-132: `update_system_stats()` Is `SECURITY DEFINER` With Default `PUBLIC` Execute Privileges
- **Bug ID:** BUG-132
- **Category:** Supabase & Backend / Security & DoS
- **Severity:** HIGH
- **Exact File Path:** `supabase/migrations/20261208000000_pr6_schema_triggers_and_orders_rpc.sql` (L442-L483)
- **Affected Function / Component:** `public.update_system_stats()`
- **Detailed Explanation:** Unlike `create_supplement_order` (L687), `update_system_stats()` is declared `SECURITY DEFINER` with no `REVOKE ALL ON FUNCTION public.update_system_stats() FROM PUBLIC`. In PostgreSQL, new functions grant `EXECUTE` to `PUBLIC` (`anon` and `authenticated`) automatically.
- **Root Cause:** Omitted `REVOKE ALL` statement in PR 6 migration for a maintenance/aggregation function.
- **Expected Behavior:** Only `service_role` / database triggers should execute `update_system_stats()`.
- **Actual Behavior:** Any anonymous holder of the public anon key can repeatedly call `supabase.rpc('update_system_stats')`, forcing 5 full-table aggregate queries and writes against `system_statistics`.
- **Why the Issue Occurs:** Postgres default `PUBLIC` grant on `CREATE FUNCTION`.
- **Possible Consequences:** Unauthenticated resource exhaustion / DoS amplification vector.
- **Dependencies:** BUG-002.
- **Recommended Solution:** Add `REVOKE ALL ON FUNCTION public.update_system_stats() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.update_system_stats() TO service_role;` in the next migration.
- **How the Fix Should Be Tested:** Attempt `supabase.rpc('update_system_stats')` as `anon` and `authenticated` and assert permission denied (`42501`).

### BUG-133: Obsolete `can_insert_order_item(uuid)` Remains Exposed Once Direct Order Inserts Are Removed
- **Bug ID:** BUG-133
- **Category:** Supabase & Backend / Cleanup & Attack Surface
- **Severity:** MEDIUM
- **Exact File Path:** `supabase/migrations/202510090115_create_orders.sql` (L49-L63); `supabase/migrations/20261206000000_reconcile_schema_and_harden_rls.sql` (L147-L161)
- **Affected Function / Component:** `public.can_insert_order_item(uuid)`
- **Detailed Explanation:** `can_insert_order_item(uuid)` (`SECURITY DEFINER`) was added to let `order_items_insert_by_order` verify guest order ownership during client-side inserts. Once BUG-001 drops `orders_insert_self` and `order_items_insert_by_order` in favor of `create_supplement_order`, leaving `can_insert_order_item(uuid)` granted to `anon, authenticated` lets callers probe whether arbitrary guest `order_id` UUIDs exist (returns `true`/`false` oracle).
- **Root Cause:** Leftover helper function superseded by `create_supplement_order`.
- **Expected Behavior:** Drop `can_insert_order_item(uuid)` (or revoke `EXECUTE` from `anon, authenticated`) in the same migration that drops the direct client insert policies.
- **Actual Behavior:** Leftover `SECURITY DEFINER` boolean oracle callable via PostgREST RPC.
- **Why the Issue Occurs:** PR 6 introduced `create_supplement_order` without retiring the earlier PR 2 helper and policies.
- **Possible Consequences:** Minor UUID existence oracle and unnecessary `SECURITY DEFINER` surface.
- **Dependencies:** BUG-001.
- **Recommended Solution:** Include `DROP FUNCTION IF EXISTS public.can_insert_order_item(uuid);` after dropping `order_items_insert_by_order`.
- **How the Fix Should Be Tested:** Verify `supabase.rpc('can_insert_order_item', ...)` fails and `pg_proc` no longer lists it.

### Audit Re-Verification Observations
1. **Verified Improvements Over Past Baseline:** Current automated checks confirm `npm test` **4/4 files, 31/31 tests passed**, `npm run typecheck` **0 errors** (with `strictNullChecks: true`), and `npm run lint` **0 errors, 7 warnings** (down from 71 warnings — only shadcn `src/components/ui/*` fast-refresh warnings remain!).
2. **Overlap Notes:** `BUG-019` (`usePlaces.ts` singleton mutation) and `BUG-088` (`PlacesService.ts` singleton architecture) share one fix cleanly; `BUG-070` (`CASE v_product_id` vs `supplements.ts`) has zero live price discrepancy right now (`"1"`–`"6"` prices match identically) and is an architectural maintainability safeguard.
3. **ESLint Suppression Observation (`BUG-062`):** `Workout.tsx:487-488, 499-500` disables `react-hooks/exhaustive-deps` explicitly, which explains why `eslint .` reports 0 warnings on `Workout.tsx`; removing those suppressions cleanly still requires stabilizing refs/callbacks.
