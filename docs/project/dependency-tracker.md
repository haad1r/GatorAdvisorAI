# Dependency and access tracker (#7)

Owner: `haad1r`. Refreshed 2026-11-30 against GitHub and git (`main` at `64f1cd2`, after #55 to #57). "Unverified" means the repo and GitHub cannot show it. Never put secret values in this file.

"Feature-ready" and "access-ready" are separate: a delivered key does not mean the feature is finished.

## Repository state

- No open pull requests when checked after #56. CI and Supabase Preview passed on `main` at `78da425`; not rechecked after #57.
- Unmerged branches: `review/issue-11-course-tags` (draft tag proposals, awaiting a person), and the older `Zain`, `issue-8-uf-data-shaun` and `feat/issue-11-scoring-baseline` (whether they are superseded is unverified).

## Open issues

Details are in each issue; this is what each waits on.

| Issue | Waits on |
|---|---|
| #7 Coordination, QA, release | Project board, access handoffs, secret store, budgets and alerts, pilot (all unverified) |
| #11 Recommendations | Tag review (`fanggs`); output contract (`SidVal123`); dataset and pipeline handoff (`fanggs`); ML review (`RyanXi11`, unavailable); real feedback |
| #20 Hand-worked fixtures | `shaunalon`'s review of a sample |
| #49 Back-end | `zain-khan07`'s mismatch list (#40); `shaunalon`'s engine decisions; `@ufl.edu` restriction; owner review of #46 to #48; meeting-time and credit-limit sources |
| #50 Front-end | `Nav400`'s checks and accessibility review; design sign-off; `fanggs`'s survey wording review |
| #51 AI/ML | Advisor work (`SidVal123`); Gemini limits (`haad1r`); the #11 items above |

## Feature dependencies

| Waiting work | Needs | From |
|---|---|---|
| Real advisor use | Spend limit, billing alert, paid tier, a real-model run | `haad1r`, `SidVal123` |
| Model-based interest matching (on by default as a small refinement of the tags) | A person reviewing the matches and the judgement set | `fanggs` or another reviewer |
| Q2 ("interests you less") having any effect | Description-reviewed tags | `fanggs` |
| Real-data model evaluation | 14 days of pilot traffic, a recorded gate decision ([data sufficiency](../ml/data-sufficiency.md)) | Pilot users; gate owner |
| Schedule generation | Meeting-time data | No owner |
| Signed-in test of Recommendations and Advisor | Extending the journey; Gemini setup | `haad1r` |

## Access

| Service | Known | Unverified |
|---|---|---|
| GitHub | 10 collaborators with access on 2026-11-29 | |
| Project board | | Existence and contents |
| Clerk | Development keys work locally for the lead | Per-person access, billing, test users, domain restriction |
| Supabase | Schema and catalog loaded (`docs/database.md`); no backups on the current plan | Per-person access |
| Gemini | Key works locally for the lead (model list only) | Budget, alerts, paid tier |
| Hosting and domain | | Provider, owner, domain |
| Secret store | | Which one, who can rotate keys |

## Open decisions

- `entry_term` meaning, and the Gen Ed International, Diversity and Writing data gap (`shaunalon`)
- STA 3100 and the AP score rule (`shaunalon`)
- The `@ufl.edu` restriction (`haad1r`)
- Who reviews ML decisions and records the data gate while `RyanXi11` is unavailable (`haad1r`)
- Pilot scope: which of J1 to J7 in the [test plan](../qa/test-plan.md) ship (`haad1r`)
- Hosting provider and deployment owner (`haad1r`)
