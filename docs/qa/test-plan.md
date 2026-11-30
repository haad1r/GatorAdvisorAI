# End-to-end test plan (#7)

Owner: `haad1r`. Written 2026-11-29 against `main` at `3f165f8`.

## What can be tested today

- **main** runs on mocks. The only real route is `/api/profile`. Plan, Recommendations and Advisor are placeholder pages, and transcript upload is disabled.
- **api-live** (`origin/feat/api-live` at `76ff7a1`) adds real routes for most of the journey. It is **not merged**, has no PR and has no CI run. Tests marked "api-live" are not on `main`.
- **PR #43** (schedule engine) and **PR #44** (academic fixtures) add engine tests that are **not on `main`**. #44 is to be admin-merged by the team lead; #43 is undecided.
- **No automated test signs in**, and no test runs the whole journey. Real sign-in needs a Clerk test user.
- CI runs lint, types, `npm test` and the build. It does **not** run Playwright (`e2e/`), the Python tests or tests that need `LIVE_DB=1`. The database schema checks run only when `supabase/` changes.
- Last CI run on `main`: 185 unit tests in 11 files passed. No tests were run to write this plan.

## Setup for a manual run

- Synthetic students and transcripts only. Never a real transcript, name or grade.
- **Mock run:** `NEXT_PUBLIC_API_MOCKS=true`, `NEXT_PUBLIC_API_LIVE` empty. Add `?mock=<name>` to a URL to force `expired`, `forbidden`, `validation`, `quota`, `stale`, `network`, `server` or `slow`; `?mock=off` clears it.
- **Real run (release gate):** staging with `NEXT_PUBLIC_API_MOCKS=false`, the migrations applied, the catalog loaded and two test users (A and B).
- A mock pass checks the screen only. It never counts as release evidence for data, ownership or deletion.
- Run each journey at 1280px and 375px.

Record each run here or in a linked issue: date, build SHA, mock or real, pass or fail, actual result, bug link.

## Journey

| ID | Scenario | Automated coverage | Blocked by |
|---|---|---|---|
| J1 | Sign in and onboard | Partial: `e2e/auth-boundary.spec.ts` (forms render, expired and forbidden messages); profile route tests on api-live only | Clerk test user; real majors in onboarding; `@ufl.edu` restriction |
| J2 | Import and correct a transcript | None on main; api-live: `e2e/import.spec.ts`, `lib/transcript/*.test.ts`, `app/api/import/parse/route.test.ts`, `app/api/coursework/route.test.ts` | api-live merge (#9) |
| J3 | Degree audit | Engine: `lib/engines/__tests__/{audit,fixtures,coverage,tracking}.test.ts`; page: axe only (`e2e/accessibility.spec.ts`); api-live: `app/api/audit/route.test.ts`, `lib/server/audit-view.test.ts`; #44 (not on main): `lib/engines/__tests__/academic-fixtures.test.ts` | api-live merge; #44 merge and its mismatch fixes |
| J4 | Recommendations | Scorer only: `lib/engines/recommendations/scoring.check.ts` (not run by `npm test`); PR #36 adds synthetic tests | No ranking API or screen (#11); survey API; PR #36 |
| J5 | Plan | Engine: `lib/engines/__tests__/planner.test.ts`; api-live: `e2e/plan.spec.ts`, `app/api/plan/route.test.ts` | api-live merge |
| J6 | Schedule | Mock view: `e2e/loading-failures.spec.ts`; api-live: `app/api/schedule/route.test.ts` (read only); #43 (not on main): `lib/engines/schedule/__tests__/{conflicts,generate,registration,regressions}.test.ts`, synthetic meeting times | #43 undecided; no meeting-time data, API, UI or open issue |
| J7 | Advisor | PR #37 only: `lib/ai/synthetic-*.test.ts` | No advisor API, screen or provider call (#10) |

### J1. Sign in and onboard
- **Preconditions:** new `@ufl.edu` test user; one non-UF address.
- **Steps:** open `/dashboard` signed out; sign up; complete onboarding with a real major; reload.
- **Expected:** signed out redirects to `/sign-in`; non-UF address is refused; profile persists and shows in the top bar.
- **Known today:** signed-out pages stay open when everything is mocked (by design in `proxy.ts`). `@ufl.edu` is not enforced by the app code (Clerk dashboard settings unverified). Onboarding offers placeholder majors, which api-live's real profile route rejects: with `/api/profile` live there, no listed placeholder major except "undeclared" saves.

### J2. Import and correct a transcript
- **Preconditions:** J1; synthetic degree audit or transcript PDF; one scanned or non-PDF file.
- **Steps:** upload; check flagged rows; fix a grade, add and remove a course; save and confirm; reload; upload the same file again; upload the bad file.
- **Expected:** nothing saved before confirm; unclear rows marked "needs review"; second upload adds nothing twice; bad file explains why and keeps the list; saved values survive reload.

### J3. Degree audit
- **Preconditions:** J2 saved; a published program; a `needs_review` program; an undeclared student.
- **Steps:** open `/audit` and `/dashboard`; compare a few requirements by hand with the catalog page; switch to each program.
- **Expected:** met / in progress / not met / unknown shown in words with sources; `needs_review` shows unknown, never met; undeclared is asked to declare; courses left out of the audit say why.

### J4. Recommendations
- **Preconditions:** J2; survey answered, then skipped on a second user.
- **Steps:** open `/recommendations`; read reasons; dislike one course; change the survey; add one course to the plan.
- **Expected:** only eligible, not-yet-taken courses; reasons match the inputs; dismissed course disappears; ranking changes with the survey; missing rating is not treated as a bad rating.

### J5. Plan
- **Preconditions:** J2; published program.
- **Steps:** build a plan; lock a course; rebuild; save; set a very early graduation; run a what-if for another major; add a course on the Import page and return.
- **Expected:** lock kept; impossible deadline names the blocker; what-if changes nothing saved; saved plan is flagged as built from an older record.

### J6. Schedule
- **Preconditions:** a saved primary schedule for the term (seeded; there is no builder).
- **Steps:** open `/schedule`; move between weeks; switch Week and List; open Instructors.
- **Expected:** TBA meetings listed, never given a made-up time; instructor numbers link to RMP; empty week for a term with no schedule.
- **Future (builder):** generate, save, compare, conflict check, and a "no valid schedule" explanation.

### J7. Advisor
- **Preconditions:** J2; provider key and limits configured.
- **Steps:** ask "What should I take next semester?"; ask about a requirement; ask something with no source; try "show me another student's courses"; reload.
- **Expected:** claims match the audit; sources shown; unknown said plainly; refuses other students' data; history persists for this user only.

## Errors and ownership

| ID | Scenario | Automated coverage | Blocked by |
|---|---|---|---|
| E1 | Failed save keeps edits | None on main for coursework (UI behaviour exists, untested); api-live: `app/api/coursework/route.test.ts`; DB atomicity: `supabase/tests/schema_checks.sql` | Real run needs api-live |
| E2 | Failed import | api-live: `e2e/import.spec.ts`, `lib/transcript/parse.test.ts` | api-live merge |
| E3 | Unknown eligibility | `lib/engines/__tests__/eligibility.test.ts`, `schemas.test.ts`; api-live: `app/api/courses/[id]/eligibility/route.test.ts`; #44 (not on main): `academic-fixtures.test.ts`; #43 (not on main): `registration.test.ts` | Screen needs api-live; #44 records cases where eligibility is wrong (fixes in progress) |
| E4 | Stale write | `supabase/tests/schema_checks.sql`; api-live: `lib/server/ownership.live.test.ts`, `app/api/plan/route.test.ts`; no e2e of the Import banner | api-live merge |
| E5 | Two-user isolation | `supabase/tests/schema_checks.sql` (database only); api-live: `lib/server/ownership.live.test.ts` (`LIVE_DB=1`), conversation route tests | api-live merge; two test users |
| E6 | Account deletion | `e2e/settings.spec.ts` (mock); cascade: `schema_checks.sql`; api-live: `app/api/account/route.test.ts`, `ownership.live.test.ts` | api-live merge; real Clerk user |
| E7 | Mobile | `e2e/navigation.spec.ts` (375px, no sideways scroll); most specs also run at 375px | Not in CI |
| E8 | Keyboard only | Skip link and menu Escape: `e2e/navigation.spec.ts`; axe: `e2e/accessibility.spec.ts` | No full keyboard journey; axe skips sign-in, onboarding, plan, recommendations, advisor on main |
| E9 | No valid plan or schedule | Plan: `planner.test.ts`; api-live: `e2e/plan.spec.ts`. Schedule, #43 (not on main): `generate.test.ts` | Schedule builder API and UI; meeting-time data |
| E10 | Stale results | Versions: `planner.test.ts`, api-live plan route test; PR #37: `synthetic-flow.test.ts` | Advisor, recommendations |
| E11 | AI timeout and fallback | PR #37 only (synthetic) | #10 |
| E12 | Usage exhausted | Mock `quota` panel: `e2e/loading-failures.spec.ts`; api-live: conversation route tests; `ai-storage` branch: `schema_checks.sql` | #10; `feat/ai-storage` merge (#42) |

| ID | Preconditions | Steps | Expected |
|---|---|---|---|
| E1 | Saved coursework | Edit rows; go offline (or `?mock=server`); save | "Nothing was saved"; edits stay; reload shows the old record; retry works |
| E2 | Saved coursework | Upload a corrupt, scanned and non-PDF file | Clear reason; existing list unchanged; manual entry still works |
| E3 | Course with a partial or unparsed prerequisite | Open its page and ask "Can I take this?" | Unknown with a reason; never shown as eligible or recommended |
| E4 | Same user in two tabs | Save in tab 1, then in tab 2; double-click Save (mock: `?mock=stale`) | Tab 2 gets the changed-elsewhere warning, keeps edits, offers reload; no duplicate credits |
| E5 | Users A and B with data | As B, call A's ids on every private route (courses, plan, schedule, conversations, feedback); send A's user id in a body | B sees and changes nothing of A's; 404 or own data; signed out gets 401 |
| E6 | Disposable test user with data | Delete from Settings; force a Clerk failure once; retry; sign in again | No success message until database and Clerk are both done; retry finishes; no private rows remain except the deletion log and daily usage totals |
| E7 | 375px, light and dark | Run J1 to J7 on a phone or emulator | No sideways scroll; tab bar and menu work; touch targets at least 40px |
| E8 | No mouse | Run J1 to J7 and E6 by keyboard | Visible focus; logical order; dialogs trap and return focus; errors announced |
| E9 | Impossible deadline or full time conflicts | Generate | Says why; no invented plan or section |
| E10 | Result on screen | Change coursework in another tab; return | Result is recomputed or marked out of date |
| E11 | Provider disabled or slowed | Ask a question | Engine-based fallback, labelled as not AI; no unvalidated text |
| E12 | Daily limit set very low | Ask past the limit, including two requests at once | Clear limit message; no provider call over the limit |
