# Pilot release and rollback checklist (#7)

Release decision: `haad1r`. Deployment owner: **not named yet**. Hosting: Vercel, on the custom domain `https://gatoradvisorai.haadirattansi.dev` (the site answers with `Server: Vercel`). It runs on **Clerk Development keys** (per #80), so it is **not for real students** until a production Clerk instance exists.

Written 2026-11-29; refreshed 2026-12-01 against `main` at `209d7e9` and GitHub. Dashboard settings (Vercel, Clerk, Supabase, Cloudflare) were not checked and cannot be seen from the repo.

## Release record

Fill in for each candidate: build SHA, date, deployment URL, deployment owner, previous good SHA, link to QA results.

## Before release

**Code**
- [ ] In-scope PRs merged; deferred ones listed with an owner (see [dependency tracker](../project/dependency-tracker.md))
- [ ] CI green on the release SHA
- [ ] `npm run check`, `npm test`, `npm run test:e2e` pass (e2e is not in CI)
- [ ] `LIVE_DB=1` tests pass (they write and delete rows in the real database)
- [ ] [Test plan](test-plan.md) run on staging with real routes and synthetic users; E4, E5 and E6 pass
- [ ] No release-blocking bugs open

**Database**
- [ ] Every file in `supabase/migrations/` is applied to the target project, and no extra versions exist there
- [ ] Supabase Preview check on `main` is green (the Database schema workflow passed at `61197e6`)
- [ ] `catalog` schema exposed in the API settings
- [ ] Catalog loaded with `tools/db/load_catalog.py`; load dates are in `docs/database.md` (reloaded 2026-12-01 after #69, #74 and #78; migration `20261201150000` applied the same day, per #80)
- [ ] Backups: the project has none on its current plan (Supabase Pro adds them), so deletion and mistakes are final (`docs/api-contracts.md`); accept this or change plan. Check each migration file before `db push`

**Auth and secrets**
- [ ] Production and development use separate Clerk and Supabase credentials. **Not true today:** the deployed site uses Clerk Development keys; create a Clerk production instance with test mode off before real students
- [ ] Deployed URL added to Clerk's allowed origins and redirects
- [ ] `@ufl.edu` restriction on and tested (not enforced by app code)
- [ ] `NEXT_PUBLIC_API_MOCKS=false` and `NEXT_PUBLIC_API_LIVE` empty
- [ ] Server-only values have no `NEXT_PUBLIC_` prefix; none are in git, issues or screenshots

**Cost and policy**
- [ ] Budget and alerts set for Supabase, Clerk, hosting and Gemini; recipients and key rotators named (all unverified)
- [ ] AI limits set and tested, if the advisor ships
- [ ] RMP decision rechecked (see limitations)
- [ ] Pilot users told the coverage and limitations below

## Environment variables (names only)

| Name | Scope | Source |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Public | `.env.example` on main |
| `CLERK_SECRET_KEY` | Secret | main |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Public | main |
| `NEXT_PUBLIC_API_MOCKS`, `NEXT_PUBLIC_API_LIVE` | Public | main |
| `NEXT_PUBLIC_SHOW_RMP` | Public | main |
| `SUPABASE_URL` | Server | main |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret, full database access | main |
| `GEMINI_API_KEY` | Secret | main; without it the advisor picks answers by keyword |
| `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS` | Server, optional | `docs/advisor/setup.md` |
| `RECOMMENDATIONS_MODEL` | Server, optional. Leave unset or `off`: model serving is off and the registry is empty. Setting it without the key below fails every feedback save | `docs/ml/model-serving.md`; #80 |
| `RECOMMENDATIONS_PROVENANCE_KEY` | Secret, identical on every server | `.env.example`; #80 |
| `AI_DAILY_REQUESTS_PER_STUDENT`, `AI_DAILY_TOKENS_PER_STUDENT`, `AI_DAILY_TOKENS_OVERALL` | Server, optional | `docs/advisor/setup.md` |
| `ADVISOR_MIN_SIMILARITY` | Server, optional | `docs/advisor/setup.md` |
| `RECOMMENDATIONS_SEMANTIC_INTERESTS` | Server, optional, on unless set (use `false` to turn off) | `docs/recommendations/scoring-baseline.md` |
| `EXPORT_SALT` | Secret, export script only | `scripts/export-events.mjs` |

`NEXT_PUBLIC_*` values are fixed at build time, so rebuild after changing them.

## Release

1. Record the previous good SHA.
2. Merge migrations first and confirm they applied. #79's migration was applied by hand with `supabase db push` before the merge; never paste SQL into the dashboard, because it leaves no history and the GitHub integration then fails on re-run.
3. Deploy the release SHA.
4. Smoke test with a synthetic user: sign in, save profile, save one course, open the audit, delete the account.
5. Watch server errors and provider usage for the first day.

## Rollback

Trigger: any cross-user data exposure, lost or corrupted student data, false "deleted" message, sign-in failure, or runaway cost.

| Problem | Action |
|---|---|
| App bug | Redeploy the previous good build; revert on `main` through a PR |
| Bad migration | Code revert does **not** undo it. Add a new corrective migration; never edit an applied one |
| Bad catalog data | Check out the previous `data/` and rerun the loader (it upserts and removes rows no longer in the CSV) |
| RMP problem | `NEXT_PUBLIC_SHOW_RMP=false`, rebuild |
| Leaked key or runaway cost | Rotate or disable it in the provider dashboard, then redeploy |
| Data exposure | Take the app offline first, then rotate keys and tell the team lead |

Do **not** roll back by turning mocks on in production: students would see synthetic data as their own, and signed-out visitors could open the pages.

## Data coverage

| Data | Count | Fetched |
|---|---|---|
| Catalog year | 2026-2027 only | |
| Catalog courses / requisite rows | 5,022 / 4,474 | 2026-10-03 (database reloaded 2026-12-01) |
| Prerequisites: complete / partial / unparsed | 3,280 / 663 / 312 | |
| Corequisites: complete / partial / unparsed | 199 / 8 / 12 | |
| Programs: published / needs review | 454 / 29 of 483 | 2026-10-04 to 10-12 |
| Needs review by kind | majors 2, minors 13, certificates 14 | |
| Exam credit awards | 444 (59 with assumed credit values) | 2026-10-04 |
| Schedule of courses | 17 terms, Fall 2021 to Spring 2027; Spring 2027 has 10,759 sections | 2026-10-04 |
| RMP professors | 6,630; 1,852 of 5,551 UF instructor names matched | 2026-11-18 |

Source: `data/*/manifest.json`, `data/soc/terms.csv`, `data/rmp/instructor_ratings.csv`. Counts were not rechecked on 2026-12-01 (#69, #74 and #78 changed catalog data since). No scheduled refresh job exists in `.github/workflows/`.

## Known limitations

**Data**
- Fall 2026 and Spring 2027 were still open when fetched, so sections may have changed. Spring 2022 is incomplete.
- No meeting times or rooms; students type them in.
- 244 undergraduate schedule courses are not in the catalog (#40).
- Gen Ed has no International group, and possibly no Diversity or Writing Requirement (open question in `docs/database.md`).
- Some course interest tags (`tags_v2`) were reviewed by an AI model and approved by `fanggs`; no person has reviewed any, and other courses use subject defaults.

**Engines** (`lib/engines/README.md`, "Known limitations")
- 45% of 6,742 courses with requisites evaluate unknown for the synthetic test student.
- Only UF cumulative GPA is computed; 1,036 of 2,625 tracking GPA rules are not checked.
- Residency, upper-division and other prose rules are not checked. Requirement minimum grades are not in the data.
- The planner is greedy, plans requirement courses only, and its credit defaults are unconfirmed against UF policy.
- Fixtures have not had the second-person review the engine notes ask for.
- Two engine cases still disagree with the catalog (`it.fails` in `academic-fixtures.test.ts`): STA 3100 with AP score 3, and CS electives shown as not met where unknown.

**Product**
- The advisor's answer model has never made a real Gemini call. Policy questions are answered only by quoting seven academic-regulation pages, else "unknown".
- Model-based interest matching (`RECOMMENDATIONS_SEMANTIC_INTERESTS`) is on unless set to `false`; no person has reviewed its matches.
- The learned recommendation model is off and nothing is registered for serving; ranking is the baseline.
- Recommendation weights are unvalidated; no student feedback has been evaluated.
- The registration check uses UF's 18-credit university maximum, not the student's college limit (some colleges differ; over 18 needs college approval), and cannot rule on overlaps without typed meeting times.

**Policy**
- RMP numbers come from a private API against RMP's terms and robots.txt; the team accepted the risk on 2026-11-18 (README).
- Not an official UF service; students should confirm with an advisor.

## After release
- [ ] Pilot task list and feedback form sent (no transcripts or credentials collected)
- [ ] Feedback triaged into issues with owners
- [ ] Deferred work listed; close #7 after triage
