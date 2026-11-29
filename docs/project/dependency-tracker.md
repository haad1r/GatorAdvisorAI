# Dependency and access tracker (#7)

Owner: `haad1r`. Checked against GitHub and git on 2026-11-29, including PRs #43 to #45 (`main` at `3f165f8`). "Unverified" means the repo and GitHub cannot show it. Never put secret values in this file.

"Feature-ready" and "access-ready" are separate: a delivered key does not mean the feature is finished.

## Do first

1. **Supabase Preview fails on `main`:** "Remote migration versions not found in local migrations directory". Likely cause (unverified): the `feat/ai-storage` migrations were applied to the shared database before merging. Tracked in #42 (`BraydinPG`): run `supabase migration list`, bring the migrations to `main` in a PR, check Preview passes. Do not silence it with `supabase migration repair`.
2. **Open PRs for `feat/ai-storage`, then `feat/api-live` (#42).** Neither has an open PR, and `api-live` has never run in CI. Its usage-limit and feedback code needs the `ai-storage` migrations.
3. **Real majors in onboarding** before `/api/profile` goes live with `api-live`; placeholder majors are rejected.
4. **Give `zain-khan07` the Clerk development key** (PR #39 says they were still waiting).

## Open pull requests

| PR | Author | State | Waits on | Next step |
|---|---|---|---|---|
| #45 These three docs (#7) | `haad1r` | CI green, no review, merges cleanly | Nothing else | `haad1r` admin-merges |
| #44 Academic fixtures (part of #20) | `haad1r` | CI green, no review, merges cleanly | Its six engine/data mismatches are being fixed now (reported by `haad1r`; not on the PR at `de4da07`) | `haad1r` admin-merges; `shaunalon`'s review, requested in the PR, is still wanted |
| #43 Section schedule engine | `haad1r` | CI green, no review, merges cleanly; engine only, new files | **`haad1r` has not decided** | Decide whether to merge; no meeting-time data, API or UI yet |
| #39 Survey step (#19) | `zain-khan07` | CI green, changes requested, merges cleanly | 28px touch targets to 40px (no commit since the review) | Author fixes, `BraydinPG` re-reviews |
| #38 UI redesign | `Nav400` | CI green, conflicts with `main`, no formal review | Conflict fixes (3 files) and the bugs in `BraydinPG`'s comment; also conflicts with `api-live` | Author rebases; agree merge order with `api-live` |
| #37 Synthetic advisor (#10) | `rgons15` | Approved by `haad1r`, still draft, CI green | Marked ready | Author marks ready, `haad1r` merges |
| #36 Recommendation baseline (#11) | `rgons15` | Approved by `haad1r`, still draft, CI green | Marked ready; the PR says its `toScoringFlags` change needs engine owner review | `shaunalon` reviews that change, then merge |

`main` requires one approving review and the "Lint, types, tests, build" check. The planned admin merges of #44 and #45 skip the review.

## Unmerged branches without a PR

| Branch | Author | Contents | Next step |
|---|---|---|---|
| `feat/api-live` | `BraydinPG` | 18 commits: real routes, import parsing, plan page, eligibility, account deletion, `docs/api-contracts.md`; no survey, ranking or advisor | Open a PR after `ai-storage` (#42); add `LIVE_DB=1` evidence. Merges cleanly with `main` today; conflicts with #39 and #38 |
| `feat/ai-storage` | `BraydinPG` | Migrations for idempotent events and AI usage limits | Open a PR (#42) |
| `Ryan-Branch` | `RyanXi11` | `docs/ml/evaluation-design.md`, `docs/ml/data-sufficiency.md` (2026-10-18) | Open PR; #11 step 13 depends on this spec |
| `Zain` | `zain-khan07` | Early auth/onboarding work (2026-10-11) | Author confirms whether it is superseded (unverified) |

## Open issues

| Issue | Owner(s) | Status | Waits on | Next step |
|---|---|---|---|---|
| #6 Clerk, Supabase, privacy, deletion | `mariaden13`, `shaunalon` | Schema, RLS and profile route on `main`; other routes, deletion and ownership tests on `api-live` | `api-live` merge; `@ufl.edu` restriction; two test users | Owners confirm what remains; much of the code was authored by `BraydinPG` |
| #7 Coordination, QA, release | `haad1r` | Test plan, checklist and this tracker in #45 | Items below | Board, access, budget, pilot |
| #8 Data, audit, eligibility, planning | `mariaden13`, `shaunalon` | Engines merged (PR #30); database hookup on `api-live` | `api-live` merge; mismatches found by #44; second review of fixtures | Review the #44 fixes and `api-live`'s engine use |
| #9 Transcript import | `mariaden13`, `shaunalon` | Parser and upload on `api-live` only | `api-live` merge; synthetic layouts checked against real UF formats (unverified) | Review parser |
| #10 Grounded advisor | `SidVal123`, `fanggs`, `RyanXi11` | Synthetic slice in #37; storage on `ai-storage` and `api-live` (unmerged); no provider calls or screen | Gemini project and key; engine routes; history storage | Merge #37; agree the live tool contract |
| #11 Recommendations | `fanggs`, `SidVal123`, `RyanXi11`, `haad1r` | `scoring_v1` on `main` (preliminary); #36 open; no API or screen | Engine flags, event storage, survey API; real feedback for learned model | Merge #36 and `Ryan-Branch`; confirm the review asked for on 2026-11-04 |
| #12 Shared UI, API client, sign-in | `BraydinPG`, `zain-khan07` | Steps 1 to 7 checked | "Private data through the authenticated path" (only profile on `main`) | Close after `api-live`, or split the remainder |
| #19 Survey and transcript review | `BraydinPG`, `zain-khan07` | Survey in #39; transcript review on `main` (mocked) | #39; keyboard evidence | Merge #39, then check acceptance boxes |
| #20 Hand-worked fixtures | **Unassigned** | Fixtures 004 to 009 in #44 (under `lib/engines/examples/fixtures/`, not the issue's path); not on `main` | #44 merge; `shaunalon`'s sample review | Keep open after the merge until that review; assign an owner |
| #21 App design and page map | **Unassigned** | Shell and most pages on `main`; Plan, Recommendations and Advisor are placeholders (Plan is built on `api-live`) | #38; #10 and #11 screens | Assign an owner |
| #40 API types vs real data | `BraydinPG` | `api-live` handles the three listed cases | Other 5 mismatches from `zain-khan07` (no comment yet); `shaunalon`'s answer on current-term W | Post both on the issue before `api-live` merges |
| #42 Supabase Preview and missing PRs | `BraydinPG` | Open since 2026-11-29; no `ai-storage` or `api-live` PR open | `supabase migration list` result | Do the checklist on the issue |

## Feature dependencies

| Waiting work | Needs | From | Feature-ready |
|---|---|---|---|
| Live private screens (#12, #19) | Real routes | `api-live` | No |
| Survey saving | `/api/survey` | #39, then #6 owners | No (not built on any branch) |
| Recommendation screen | Ranking API | #11 owners | No |
| Advisor chat screen | Advisor API | #10 owners | No |
| Schedule builder and conflict check | Engine, meeting-time data, API, UI | #43 (engine only); **no open issue** (#5 was closed 2026-09-25) | No: decide on #43; open an issue for the rest or defer |
| Signed-in e2e tests | Clerk test user | #6 owners | No |
| Experiment runner (#11 step 13, `haad1r`) | Dataset/pipeline and evaluation spec | #36 (synthetic only), `Ryan-Branch` | Inputs drafted, unmerged |
| Real-data model evaluation | Event export and data-sufficiency review | `api-live`, `RyanXi11` | No |

## Access

| Service | Known | Unverified |
|---|---|---|
| GitHub | 10 collaborators with access (`haad1r` admin, 9 write); no pending invites | |
| Project board | | Existence and contents (the CLI token lacks `read:project`) |
| Clerk | A team development app is referred to in #38 | Per-person access, billing, test users, domain restriction |
| Supabase | Project exists; schema and catalog loaded 2026-11-19 (`docs/database.md`) | Per-person access, plan, backups, current migrations |
| Gemini | No key name in `.env.example` | Project, key, budget |
| Hosting and domain | No deployments listed on GitHub | Provider, owner, domain |
| Secret store | | Which one, who can rotate keys |

## Open decisions

- `entry_term`: first term at UF, or first term of college? (`shaunalon`, `docs/database.md`)
- Gen Ed International, Diversity and Writing data gap (`shaunalon`)
- Whether to merge #43 (`haad1r`)
- Pilot scope: which of J1 to J7 in the [test plan](../qa/test-plan.md) ship (`haad1r`)
- Merge order for `api-live`, #38 and #39 (`haad1r`, `BraydinPG`, `Nav400`, `zain-khan07`)
- Hosting provider and deployment owner (`haad1r`)
