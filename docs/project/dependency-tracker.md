# Dependency and access tracker (#7)

Owner: `haad1r`. Refreshed 2026-12-01 against GitHub and git (`main` at `209d7e9`, after #84). "Unverified" means the repo, GitHub and a public request to the site cannot show it. Never put secret values in this file.

"Feature-ready" and "access-ready" are separate: a delivered key does not mean the feature is finished.

## Repository state

- Reconciled through `ddfd925`: #85 (plan breakdown), #86 (artifact/export/evaluation), #87 (advisor robustness/smoke script) and #88 (tests/docs) are merged. #86 web and synthetic-ML CI passed. This branch adds per-course explanation fallback and matching replay; no model is promoted.
- Unmerged branches: `review/issue-11-course-tags` (draft tag proposals, awaiting a person), and the older `Zain`, `issue-8-uf-data-shaun` and `feat/issue-11-scoring-baseline` (whether they are superseded is unverified).

## Open issues

Details are in each issue; this is what each waits on.

| Issue | Waits on |
|---|---|
| #7 Coordination, QA, release | Access handoffs, secret store, budgets and alerts, pilot (all unverified); the board exists (see Access) |
| #80 Rollout of #79 | Open items: smoke tests on the deployed domain; Clerk dashboard settings and a real `@ufl.edu` sign-up; before real students, a Clerk production instance and a backup decision. Gemini stays on the free tier by decision (no billing); its quota is small and the advisor falls back to engine-only answers when it runs out. The migration and the catalog reload are done |
| #11 Recommendations | Tag review (`fanggs`); output contract (`SidVal123`); dataset and pipeline handoff (`fanggs`); ML review (`RyanXi11`, unavailable); real feedback |
| #20 Hand-worked fixtures | `shaunalon`'s review of a sample |
| #49 Back-end | `zain-khan07`'s mismatch list (#40); `shaunalon`'s engine decisions; `@ufl.edu` restriction; owner review of #46 to #48; meeting-time source; credit limit decided (UF maximum 18, over needs college approval) |
| #50 Front-end | `Nav400`'s checks and accessibility review; design sign-off; `fanggs`'s survey wording review |
| #51 AI/ML | Advisor work (`SidVal123`); Gemini limits (`haad1r`); the #11 items above |

## Feature dependencies

| Waiting work | Needs | From |
|---|---|---|
| Real advisor use | Run the merged scripted 15-question smoke check (#87) once the free quota allows. The 2026-12-02 run on the deployed site got Gemini 503 then 429, so all 15 fell back to engine facts and the model path is untested | `haad1r`, `SidVal123` |
| Model-based interest matching (on by default as a small refinement of the tags) | A person reviewing the matches and the judgement set | `fanggs` or another reviewer |
| Q2 ("interests you less") having any effect | Description-reviewed tags | `fanggs` |
| Real-data model evaluation | 14 days of pilot traffic, a recorded gate decision ([data sufficiency](../ml/data-sufficiency.md)) | Pilot users; gate owner |
| Schedule generation | Meeting-time data | No owner |
| Signed-in test of Recommendations and Advisor | Done against the development project with Gemini off (#81). Still open: a run on the deployed domain and a real Gemini answer | `haad1r`, `SidVal123` |

## Access

| Service | Known | Unverified |
|---|---|---|
| GitHub | 10 collaborators with access on 2026-11-29 | |
| Project board | <https://github.com/users/haad1r/projects/1> (private, "GatorAdvisor", 17 items, checked 2026-12-01) | Who can see it |
| Clerk | Development keys work locally for the lead. **The deployed site also runs on Development keys** (per #80; not visible from outside), so it is not for real students until a Clerk production instance exists | Per-person access, billing, test users, dashboard settings (password length, session claims, email verification, social logins off) |
| Supabase | Schema and catalog loaded (`docs/database.md`). Migration `20261201150000_recommendation_model_provenance` applied on 2026-12-01 and its six columns confirmed (#80). Catalog reloaded the same day (requisites, programs, requirement groups). **No backups** on the current plan, so deletion and mistakes are final | Per-person access, plan and billing |
| Gemini | Key works locally for the lead (model list only) | Free tier by decision (no billing, nothing can be charged). Quota exhausted on 2026-12-02 during the smoke run; unpaid-tier data terms apply |
| Hosting and domain | Vercel serves `https://gatoradvisorai.haadirattansi.dev` (response header `Server: Vercel`; `/sign-in` returns 200). The repo's homepage field points at `gator-advisor-ai.vercel.app`, which also answers. Checked 2026-12-02 from outside: `/` returns 404 when signed out, while the app should redirect to `/sign-in`; cause not found (#80) | Vercel account owner, billing, DNS owner, who deploys |
| Secret store | #80 ticks `RECOMMENDATIONS_PROVENANCE_KEY` as set in Vercel Production | Which store holds the rest, who can rotate keys |
| Model serving | **Off.** `RECOMMENDATIONS_MODEL` defaults to off, the model registry is empty and `.env.example` says `off`. #80 says to leave it unset | The value in Vercel (settings not visible) |

## Open decisions

- The Gen Ed International, Diversity and Writing data gap (`shaunalon`). `entry_term` is decided: the first UF term (docs/database.md)
- STA 3100 and the AP score rule (`shaunalon`)
- The `@ufl.edu` restriction (`haad1r`)
- Who reviews ML decisions and records the data gate while `RyanXi11` is unavailable (`haad1r`)
- Pilot scope: which of J1 to J7 in the [test plan](../qa/test-plan.md) ship (`haad1r`)
- Deployment owner, and the plan for Clerk production keys and backups before real students (`haad1r`)


### Shaun recommendation review follow-up

Shaun confirms current candidate/flag/unknown handling. His review identifies
missing repeatability metadata and requirement minimum-grade retake handling;
these remain engine/data work before full recommendation acceptance. Sid added
shared-pipeline W/E retake regression coverage and a characterization of the
current repeatable exclusion, without bypassing engine decisions. Alan's consumer
contract approval is recorded in #89; academic correctness of the two unresolved
cases is not implied by that approval.
