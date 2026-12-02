# End-to-end test plan (#7)

Owner: `haad1r`. Coverage refreshed 2026-12-01 against `main` at `209d7e9` by reading the test files; the manual steps below have not been run for this refresh.

## What can be tested today

- Every screen has a real route on `main`: profile, import, coursework, audit, plan (and add to plan), schedule builder and registration check, survey, recommendations, advisor, account deletion.
- **Signed-in journey** (`e2e/signed-in/journey.spec.ts`, `npm run test:e2e:signed-in`): sign in, onboarding with survey, settings, import, audit, plan, dashboard, schedule, account deletion. Reported passing on the #56 branch ([demo](../demo.md)). Since #81 it also records Recommendations feedback and asks one Advisor question with Gemini blanked, against the development project. It has not been run on the deployed domain, which uses Clerk Development keys.
- The advisor's answer model has never made a real Gemini call; its embedding model has ([setup](../advisor/setup.md)). #79's reliance on `usage.total_tokens` in Gemini's answer is untested against the live service (#80).
- Model serving is off (`RECOMMENDATIONS_MODEL` unset or `off`), so J4 tests the baseline ranking only. Recommendation feedback now records provenance columns (migration `20261201150000`, applied 2026-12-01).
- Model-based interest matching (`RECOMMENDATIONS_SEMANTIC_INTERESTS`) is on by default and its matches are not reviewed. In J4, check that the page says so, and repeat with it set to `false`.
- CI runs `next typegen`, lint, types, `npm test` and the build. It does **not** run Playwright (`e2e/`) or tests that need `LIVE_DB=1`. A separate workflow runs the synthetic ML tests in `ml/`; the Python tests in `tools/` and `scraper/` are not in CI. The database schema checks run only when `supabase/` changes.
- `npm test` is meant to pass with vitest's default 5 s timeout. Tests that load the catalog warm it in a `beforeAll` hook (`lib/server/__tests__/warm-engine.ts`); the symlink step in `lib/server/recommendation-model.test.ts` is skipped where the OS refuses symlinks (Windows without Developer Mode) and runs on Linux CI.
- `LIVE_DB=1` ownership (9/9) and catalog (3/3) tests were reported passing on the #55 branch (comment on #49).

## Setup for a manual run

- Synthetic students and transcripts only. Never a real transcript, name or grade.
- **Mock run:** `NEXT_PUBLIC_API_MOCKS=true`, `NEXT_PUBLIC_API_LIVE` empty. Add `?mock=<name>` to a URL to force `expired`, `forbidden`, `validation`, `quota`, `stale`, `network`, `server` or `slow`; `?mock=off` clears it.
- **Real run (release gate):** staging with `NEXT_PUBLIC_API_MOCKS=false`, the migrations applied, the catalog loaded and two test users (A and B). The deployed domain `gatoradvisorai.haadirattansi.dev` uses Clerk Development keys, so it can serve as staging but not as the real-student release.
- A mock pass checks the screen only. It never counts as release evidence for data, ownership or deletion.
- Run each journey at 1280px and 375px.

Record each run here or in a linked issue: date, build SHA, mock or real, pass or fail, actual result, bug link.

## Journey

| ID | Scenario | Automated coverage | Blocked by or missing |
|---|---|---|---|
| J1 | Sign in and onboard | `e2e/auth-boundary.spec.ts`, signed-in journey, `app/api/profile/route.test.ts` | `@ufl.edu` restriction |
| J2 | Import and correct a transcript | `e2e/import.spec.ts`, signed-in journey, `lib/transcript/*.test.ts`, `app/api/import/parse/route.test.ts`, `app/api/coursework/route.test.ts`, `lib/server/pdf*.test.ts` | Check against de-identified real UF layouts |
| J3 | Degree audit | `lib/engines/__tests__/{audit,fixtures,academic-fixtures,coverage,tracking}.test.ts`, `app/api/audit/route.test.ts`, `lib/server/audit-view.test.ts`, signed-in journey | Review of hand-worked answers (#20); two `it.fails` cases |
| J4 | Recommendations | `e2e/recommendations.spec.ts` (mock), `app/api/recommendations/**/*.test.ts`, `app/api/plan/add/route.test.ts`, `lib/engines/recommendations/*.test.ts` (including vector matching) | No run on the deployed domain; no person has judged result quality; tags are AI-reviewed, not human-reviewed |
| J5 | Plan | `lib/engines/__tests__/planner.test.ts`, `e2e/plan.spec.ts`, `app/api/plan/route.test.ts`, signed-in journey | Credit defaults unconfirmed |
| J6 | Schedule | `e2e/schedule-builder.spec.ts`, `lib/engines/schedule/__tests__/*.test.ts`, `lib/schedules.test.ts`, `app/api/schedules/**/*.test.ts`, signed-in journey | No meeting-time source; credit limit is UF's 18-credit maximum, not the college's |
| J7 | Advisor | `e2e/advisor.spec.ts` (mock), `lib/ai/advisor/{select,retrieval}.test.ts`, `app/api/conversations/**/*.test.ts` | A real Gemini answer run (free tier; quota-limited) |

### J1. Sign in and onboard
- **Preconditions:** new `@ufl.edu` test user; one non-UF address.
- **Steps:** open `/dashboard` signed out; sign up; complete onboarding with a real major; reload.
- **Expected:** signed out redirects to `/sign-in`; non-UF address is refused; profile persists and shows in the top bar.
- **Known today:** signed-out pages stay open when everything is mocked (by design in `proxy.ts`). `@ufl.edu` is not enforced by the app code (Clerk dashboard settings unverified).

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
- **Steps:** open `/recommendations`; read reasons; dislike one course; mark another "Not interested"; change the survey; add one course to the plan.
- **Expected:** only eligible (or conditionally eligible, labelled), not-yet-taken courses; reasons match the inputs; the not-interested course disappears and the disliked one stays; ranking changes with the survey; an add the planner can't place saves nothing and says why.

### J5. Plan
- **Preconditions:** J2; published program.
- **Steps:** build a plan; lock a course; rebuild; save; set a very early graduation; run a what-if for another major; add a course on the Import page and return.
- **Expected:** lock kept; impossible deadline names the blocker; what-if changes nothing saved; saved plan is flagged as built from an older record.

### J6. Schedule
- **Preconditions:** J2.
- **Steps:** build a schedule at `/schedule/build`; type meeting times; add a blocked time; save, duplicate, compare, set primary; run the registration check; open `/schedule` in Week and List view.
- **Expected:** TBA meetings listed, never given a made-up time; instructor numbers link to RMP; conflicts named; the check says when overlaps can't be ruled on, flags over 18 credits as needing college approval, and says some colleges differ.

### J7. Advisor
- **Preconditions:** J2; provider key and limits configured.
- **Steps:** ask "What should I take next semester?"; ask about a requirement; ask something with no source; try "show me another student's courses"; reload.
- **Expected:** claims match the audit; sources shown; unknown said plainly; refuses other students' data; history persists for this user only.

## Errors and ownership

| ID | Scenario | Automated coverage | Blocked by or missing |
|---|---|---|---|
| E1 | Failed save keeps edits | `e2e/import.spec.ts`, `app/api/coursework/route.test.ts`; database atomicity: `supabase/tests/schema_checks.sql` | |
| E2 | Failed import | `e2e/import.spec.ts`, `lib/transcript/parse.test.ts`, `lib/server/pdf-limits.test.ts` | |
| E3 | Unknown eligibility | `lib/engines/__tests__/eligibility.test.ts`, `app/api/courses/[id]/eligibility/route.test.ts` | Known wrong case: STA 3100 with AP score 3 (`it.fails`) |
| E4 | Stale write | `schema_checks.sql`, `lib/server/ownership.live.test.ts`, `e2e/import.spec.ts` | |
| E5 | Two-user isolation | `schema_checks.sql`, `lib/server/ownership.live.test.ts` (`LIVE_DB=1`) | Rerun on the release build |
| E6 | Account deletion | `e2e/settings.spec.ts` (mock), `app/api/account/route.test.ts`, `ownership.live.test.ts`, signed-in journey | Forced Clerk failure only in route tests |
| E7 | Mobile | Mocked specs run at 1280px and 375px | Not in CI; no real phone check |
| E8 | Keyboard only | `e2e/navigation.spec.ts`, `e2e/import.spec.ts`, `e2e/accessibility.spec.ts` (axe on app pages) | No full keyboard journey; accessibility review (#50) |
| E9 | No valid plan or schedule | `planner.test.ts`, `e2e/plan.spec.ts`, `lib/engines/schedule/__tests__/generate.test.ts` | Schedule generation is unused without meeting times |
| E10 | Stale results | `planner.test.ts`, `app/api/plan/route.test.ts` | |
| E11 | AI timeout and fallback | `lib/ai/advisor/select.test.ts`, conversation route tests (mocked provider) | A real provider run |
| E12 | Usage exhausted | `e2e/loading-failures.spec.ts`, conversation route tests | A real provider run |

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
