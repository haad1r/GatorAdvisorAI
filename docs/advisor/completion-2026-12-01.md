# Reconciliation and verification — December 1, 2026

Historical verification snapshot taken before publication, kept as written. It is **not** the current state. Since then #79 (model serving, off by default) and #81 merged, migration `20261201150000` was applied and the catalog reloaded (2026-12-01, #80), and the unit tests no longer need the extended timeouts described below. See `docs/ml/model-serving.md`, `docs/qa/test-plan.md` and #80 for the current state.

Base: `4302aa2e71c3c993f96bb02705c81fb72418a3be` (main, merge #77). Rechecked GitHub after implementation; main was unchanged. Work is in `completion-2026-12-01`, preserving all older dirty checkouts. Nothing was committed, pushed, posted or promoted. No live database writes, account creation or paid model calls occurred.

## Completed locally

- Reconciled course search, saved-schedule reads and shared-service recommendations with merged tags_v2, scoring_v11/v12, engine 0.3.0, the plan redesign, and A7–A9 fixes. No duplicate ranking, authentication or storage service was introduced.
- Added bounded A10 enforcement: literally named requirement titles and primary names before parenthetical acronyms cannot be omitted. Synonyms and acronym-only matching remain unsupported. Eligibility requirements from main's explicit markers are preserved; mandatory selection overflow uses fallback.
- Retained fail-closed academic/profile/catalog/provider checks. Plan freshness now hashes all authorized plan headers, including primary flags; a primary-plan switch invalidates an in-flight answer even when versions do not change. Checks bracket reads, not a transaction; a later edit is still possible.
- Preserved exact recommendation score components and diversity deduction; updated Q2 caveat for the newly reviewed tags. Contract confirmation is prepared in `docs/recommendations/advisor-output-contract.md`, not posted to GitHub.
- Implemented and tested the model-artifact validation/scoring foundation from #76: RFC 8785 encoding for parsed I-JSON, strict schema, immutable identity, timestamps and expiry, input compatibility, feature order/preprocessing, reason mappings, numeric bounds, and engine-fact plus contribution checks. The committed valid fixture passes. This module is not a serving switch, loader, promotion approval or full writer/validator interoperability test.
- Fixed a newly merged build regression: the optional `Request` on `GET /api/plan` violates Next.js generated route types. The handler now requires `Request`; unit/live-test callers pass one. Existing plan-id parsing and owner checks are retained.
- Prepared signed-in journey steps for recommendation impressions/likes, advisor history after reload, and deletion cleanup of their rows. The signed-in config explicitly disables Gemini. Test discovery, types and lint pass; these new steps have not run against real services.

## Verification and limits

- Merged baseline: **795 passed, 12 skipped, one TODO**.
- Reconciled full unit run: **853 passed, 12 skipped, one TODO**, no expected failures remain. Serial run used `--maxWorkers=1 --testTimeout=60000 --hookTimeout=60000`. Earlier parallel runs timed out in unrelated cases; their logs remain. The final Q2 wording change then passed its nine targeted tests.
- Next type generation, final TypeScript, full ESLint, and production webpack build pass. Initial font downloads needed network access. The build uncovered the plan handler error above; the corrected final build passes.
- Offline broad browser run: **211 passed, 24 failed, 11 skipped**, two widths. Six failed auth cases reflect the deliberately incomplete temporary Clerk shim (sign-in heading and null sign-up object). Other failures included timeouts across multiple screens. Full-suite browser acceptance is not claimed.
- Focused serial advisor/recommendation/plan rerun: **44 passed, two intentional skips**, desktop and phone widths. Mock API/browser checks do not prove real invocation of the three new tools; route/service tests cover those with fake storage/provider inputs.
- Captured 12 mock screenshots: advisor/recommendations/plan, 1280 and 375 pixels, light and dark. Automated horizontal-overflow checks were false in all 12; representative screenshots were visually inspected. These do not constitute human accessibility/design sign-off.
- Python: **13 dependency-free ML tests passed** (six metrics, seven dataset). Full ML suite is blocked by an existing SciPy dynamic-library load failure in the prior temporary environment; the failure also occurs outside the sandbox. System/bundled Python lacks scikit-learn; pytest is absent, so scraper pytest was not run. No Python dependencies were installed or altered.
- No non-template `.env` files were found in the project; Clerk/Supabase/Gemini settings are absent from the process. Signed-in storage, owner isolation against the real DB, real-answer-model smoke/adversarial evaluation, and usage measurement were not run. `--list` confirms the extended signed-in journey is discoverable only.

Evidence: `evidence/completion-2026-12-01/`. Browser source/auth substitutions/configs and raw results are kept with the evidence bundle. Authentication substitutions exist only in the temporary browser copy, never this repository's source.

## Remaining work

| Item | Outcome and remaining work |
| --- | --- |
| Lifecycle agreement | Complete on main (#76). Do not reopen the agreement merely because implementation remains. |
| Advisor tools / A10 / freshness / provider bounds | Locally implemented and tested within the limits above. Review, publish and run live acceptance. |
| Model serving | Artifact validator/scoring foundation complete locally. Still build trusted artifact loading/approval, switch, fallback wrapper, stable holdback, version/cohort/event propagation and migration, export integration with Alan, and shared Python/TypeScript canonicalization tests. Duplicate raw JSON keys must be rejected by the future bounded loader. A self-declared `approval.pr` cannot authorize promotion. |
| AI explanations / streaming | Unimplemented. Need structured explanation claims, validation and adversarial evaluation. Streaming stays conditional on independently validated chunks; do not expose unvalidated prose. |
| OpenAI provider | Unimplemented; implement and verify or obtain an explicit scope-removal decision. |
| Policies | Seven-page coverage remains; add approved sources/catalog-year applicability and settle course-description retrieval. Fetch dates are not catalog-year evidence. |
| Live acceptance / usage | Needs approved development configuration, budget/tier confirmation and real runs; measure before finalizing limits. Prepared signed-in tests remain unrun. |
| Reviews / integration | Remaining academic/input/scoring reviews, live catalog reload and sufficient real feedback/model gate still belong to their named owners. Reconfirm latest owner status before live acceptance. |
| Publication / handoff | Local review bundle only; no commit, push or PR publication. Integrated acceptance and handoff are still pending. |

There is remaining implementation Sid can do; the role is not finished and the remaining work is not entirely waiting on others.
