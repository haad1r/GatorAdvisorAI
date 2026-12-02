# Recommendation serving and step 3 handoff

Implements Sid's serving responsibilities from the agreed lifecycle in #76.
No model is promoted by this change. `RECOMMENDATIONS_MODEL` defaults to off and
`data/recommendations/model-registry.json` is intentionally empty.

## Runtime behavior

1. The existing engine and baseline scorer build the eligible, non-held,
   non-dismissed slate. The learned ranker can only permute the **same displayed
   baseline slate, at most 20 courses**. This matches the observed-exposure support
   of the offline evaluation; it never expands to unlogged candidates.
2. Unset/`off` serves the baseline. A configured version must have a reviewed entry
   in the committed registry. The entry pins artifact/report digests, promotion PR,
   Alan/Sid approval names, Haadi's model review, data-gate reference and a distinct
   experiment id. These fields record the reviewed deployment decision; they are
   not a substitute for actual PR approvals. An artifact's own `approval.pr` cannot
   authorize serving.
3. A stable server-side SHA-256 of `[experimentId, authenticatedUserId]`, first
   unsigned 32 bits modulo 5, assigns bucket 0 to holdback (20% expected), others to
   model. The same experiment keeps the same cohort; ids/hashes are not returned.
   Different models require distinct experiment ids. Holdback never loads a model.
4. The loader reads only `data/recommendations/models/<model_version>.json`, at
   most 128,000 bytes, with strict UTF-8, depth limits and duplicate-key rejection.
   Schema, canonical digest/name, registry hashes/PR, input versions and 30-day
   snapshot expiry are checked on each model request. No validity cache can extend
   expiry. No provider call or paid inference is used: v1 is local logistic scoring.
5. Scores must be finite and in [0,1]. Model ranking reasons need a true
   server-checked fact and positive contribution. A course with none keeps its
   model score/order and shows separately labelled engine course facts instead
   (`reasonSource: "course_facts"`); supported model reasons use `"model"`.
   The UI and advisor explicitly preserve that distinction. An artifact cannot
   provide prose. Baseline components/diversity deductions are removed.
6. Exact candidate-permutation checks run, then arranged courses are placed after
   regular ones before display. Ranks are reassigned. No eligibility, course,
   requirement or offering evidence is rewritten.
7. Failed approval/loading/validation/expiry/compatibility, missing/duplicate/extra
   candidates, bad features/predictions, exceptions, or an elapsed local
   50ms budget return the unchanged baseline. Work is bounded to one 128KB file
   and 20 courses; this is an elapsed budget, not a preemptive thread cancellation.

Every response has `versions.model` (actually served artifact or null),
`versions.experiment` (`{id, cohort}` or null), and `versions.modelFallback`
(sanitized reason or null). Assigned model students who fall back keep their model
cohort. With no signing configuration a configured model cannot activate; it
returns baseline with `provenance_unavailable` and no running experiment.

The registry and artifacts are deployed inputs. For emergency rollback, set
`RECOMMENDATIONS_MODEL=off` and redeploy the same build. No code or learned file
is needed to serve the baseline; its ordinary catalog/engine dependencies remain.
Sid owns rollback; Haadi is the deploy-access backup. Weekly monitoring is Alan's.

## Trusted list and feedback provenance

Set `RECOMMENDATIONS_PROVENANCE_KEY` to at least 32 random bytes through the secret
configuration, identical on all instances and separate from `EXPORT_SALT`.
The GET service adds an opaque HMAC-SHA256 receipt bound to the authenticated user,
original list id, original record/scoring/survey/interest/model/experiment/fallback
values, course positions, and hashes of the actual shown/feedback contexts. This
also prevents rewriting captured survey/features. It contains no user id or raw
survey answers. Only its owner can submit it.

`eventBatch` retains the receipt and original metadata on impressions, feedback,
add-to-plan and retries. POST verifies it **before any student-data read/write**;
changed signatures, owner, courses, positions, versions, contexts or impression
list ids are HTTP 400. Record version comes from the original receipt, even when
feedback arrives after the record or switch changed. Idempotency remains the
existing `(user_id, request_id, course_code, event)` unique key.

Receipts live 90 days so feedback can outlive a 30-day model. They do not authorize
serving the old model. A previous key may verify old receipts during rotation;
remove it immediately to revoke those receipts after a compromise. Expired or
revoked lists require refresh, never guessed provenance. Never export receipt
payloads/signatures or signing keys.

With no configured key, old baseline clients continue to work, but rows are
explicitly `provenance_verified=false`. With a key configured, unsigned batches
are rejected; clients with an old list must refresh. Legacy null-model rows must
not be silently relabelled as proven baseline exposures.

## Backend owner: migration and rollout

Apply `supabase/migrations/20261201150000_recommendation_model_provenance.sql`
**before deploying this PR's event handler**, in development first. It is additive
and preserves existing rows, RLS, cascades and idempotency. Columns:

| Column | Meaning |
| --- | --- |
| `model_version` | Actually served artifact, null for baseline/fallback/legacy |
| `model_fallback` | Sanitized per-request fallback reason, null otherwise |
| `experiment_id`, `cohort` | Assigned experiment/cohort; fallbacks stay in model cohort |
| `list_id` | Original signed list UUID, distinct from a feedback batch's request UUID |
| `provenance_verified` | True only after server verification; legacy defaults false |

Migration checks reject unpaired cohorts, learned models in holdback, simultaneous
model/fallback, and verified events without list ids. SQL behavior checks are
included in `supabase/tests/schema_checks.sql`; run the schema CI job on a
throwaway database, then record the migration deployment. No live migration was
applied by the coding agent.

Keep the switch off. Configure the signing key, refresh clients, then run the
signed-in recommendation/Advisor journey and owner/deletion checks. The signed-in
configuration disables Gemini; paid-answer evaluation is a separate test.

## Alan: artifact/export/evaluation handoff

- Write the artifact in `model_artifact_v1` using RFC 8785; run shared byte/digest
  fixtures against `canonicalJson` and `validateArtifact`. The TypeScript validator
  and raw-file loader now exist. Python writer interoperability and shared tests are merged in #86.
- Export the new provenance columns above (closed vocabulary), update the export
  schema/version and `ml/eval_data.py` together. Do not export receipts. Join later
  feedback to the original `list_id`, including its original versions/cohort.
- By default use only **verified baseline-served** exposures (`model_version is
  null`, `provenance_verified=true`) for training/offline comparison. Keep counts
  per cohort and identify legacy/unverified data separately; do not infer its
  origin from null model values. Learned exposures remain excluded as agreed.
- Offline replay permutes the same displayed baseline slate, applies arranged-last
  before top-k, and uses server-factual plus positive-contribution reasons.
- Weekly comparison uses assigned cohorts, includes fallbacks and students without
  feedback in the agreed denominators, and reports fallback reasons/rates. Receipt
  integrity does not make user feedback an objective quality label.
- Retained failure examples follow the at-least-five-students per-course rule;
  delete student-level working files after review as agreed.

### Status of Alan's handoff items (2026-12-01)

| Item | Where |
| --- | --- |
| Artifact writer, RFC 8785, refuses synthetic/short reports and the promotion folder | `ml/model_artifact.py` |
| Shared byte/digest cases, run by both languages; TypeScript validates a Python-written artifact | `ml/fixtures/canonical-json-cases.json`, `ml/test_model_artifact.py`, `lib/ai/recommendations/model-artifact.test.ts` |
| Provenance columns exported (`events_export_v2`), fallback vocabulary kept in step with the server, no receipts | `scripts/export-events.mjs`, `lib/server/export-events.test.ts` |
| Verified-baseline-only by default; legacy and learned lists counted separately; feedback must match its list's provenance | `ml/eval_data.py` |
| Replay: arranged-last, server-factual positive-contribution reasons, share of lists that would fall back | `ml/eval_runner.py` |
| Per-course (≥5 students) kept failure examples; per-request examples in a working file | `ml/eval_runner.py` |
| Weekly assigned-cohort comparison with fallback reasons and rates | `ml/weekly_comparison.py` |

**Per-course policy implemented.** Serving and `eval_config_v4` now use per-course
explanation fallback. Replay reports the course-fact count and unsupported-model-
reason coverage separately from actual whole-list fallback, and still uses only
as-served metrics for promotion. Model-only metrics remain diagnostic. The
historical `whole_list` mode is not a promotion configuration for this server.

**Rollout evidence:** #80 and docs/database.md record the migration applied live
and the catalog reloaded by Braydin. #80 records the provenance key configured in
Vercel Production; the agent has not inspected the secret or independently
verified deployment timing. #81 records the signed-in development journey with
Gemini disabled. Deployed-domain acceptance and real Gemini smoke checks remain
open. This checkout has no local live configuration; keys must be supplied
through the approved secure setup, never in handoff notes.

Still required before a model can be promoted: real feedback, the recorded gate
PASS, matching-policy evaluation, model review and Alan/Sid approval. The switch
remains off and the registry empty.

### Open explanation-coverage decision before first promotion

Alan approved the serving/replay/output contract in #89 and raised a non-blocking
follow-up: agree a maximum share of courses showing only course facts. No numeric
limit is agreed or enforced yet. `candidate_reasons_match_inputs` currently checks
alignment by construction; it is not a coverage limit.

The report already provides the numerator (`courses_shown_with_course_facts`)
and denominator (`safety.explanation_alignment.candidate.courses`). Alan, Sid and
the model reviewer should agree the maximum, evaluation population and acceptance
check before the first promotion. Keep that decision separate from the approved
per-course implementation. The synthetic 214/519 share (about 41%) verifies
mechanics and must not be used as evidence that a particular limit is acceptable.
The model remains off; the registry remains empty.

## First promotion (separate approval, not performed here)

After the real-data gate, compatible artifact, required metrics, reason checks,
shared writer tests, backend rollout and Haadi model review pass, Alan and Sid
approve a promotion PR. It adds the immutable artifact at the path above and a
registry entry with these keys: `artifact_sha256`, `report_sha256`, `promotion_pr`,
`experiment_id`, `approved_by: ["fanggs", "SidVal123"]`,
`model_review_by: "haad1r"`, `data_gate_decision`.

Only then may the deploy owner set `RECOMMENDATIONS_MODEL` to that exact approved
version. Do not activate the synthetic documentation fixture. Account deletion
still cascades all events; the learned artifact expires from its snapshot as
agreed. A source data change needs compatible retraining and a new approval.

## Verification for the implementation PR

Full unit suite: 890 passed, 12 skipped (live suites), one existing TODO. Types,
lint and production webpack build pass. Targeted tests exercise approved synthetic
serving, off/holdback, all fallback classes, candidate integrity, arranged ordering,
raw file bounds/duplicates/UTF-8, signature/context/owner tampering, key rotation,
original-version feedback through the real route, and legacy verification flags.
The SQL migration checks run in schema CI; no local Postgres or live database
migration has been run. No learned artifact is approved or enabled. Deployed-domain acceptance remains open; Alan's writer/export integration is merged in #86.

Final desktop/mobile mocked Advisor and Recommendations browser verification:
16 passed. Authentication was simulated only in a temporary copy; this does not
establish real signed-in or database acceptance. The artifact loader also rejects
symlinks and non-regular files; its final targeted run passed 89 tests. The earlier
broader mock-browser failures and Python environment limitation remain recorded
in the historical completion report.

### Per-course explanation verification (December 1 follow-up)

- 977 web unit tests pass, with 12 live-suite skips; the full rerun used two
  workers after an unrelated plan-breakdown test hit the default five-second
  timeout during the first run. Focused tests cover mixed/all-facts slates,
  conditional eligibility, unknown requirements, arranged ordering, UI/advisor
  labelling and the existing model/receipt failure paths.
- All 63 Python tests and the three synthetic training/comparison/replay commands
  pass. Exact pinned dependencies were installed in a temporary environment;
  SciPy 1.15.3 needed its macOS-12-compatible wheel because its macOS-14 wheel
  fails to load on this machine. Repository dependency pins are unchanged.
- Type generation, TypeScript, lint and the production webpack build pass.
- The synthetic replay keeps model order on all 44 held-out lists, labels 214 of
  519 courses with course facts, and has zero whole-list reason fallbacks.
  These numbers verify mechanics only; real-data evaluation remains BLOCKED and
  the synthetic report explicitly provides no promotion decision.
- No live account, provider call, secret or database was touched. The model is
  still off with an empty registry. No browser or live signed-in acceptance was
  rerun for this follow-up; the changed UI labels have static-render tests.
