# Model lifecycle: retraining, deletion, promotion, rollback

Issue #11 step 12, owned by Alan (`fanggs`) and Sid (`SidVal123`).

**Status: agreed by Alan and Sid (2026-12-01).** Alan's decisions were made with
AI at his request; Sid reviewed three rounds and his changes are included. This
closes the lifecycle-agreement item in #51. Serving (#79) and the writer/export
integration (#86) are implemented; real-data validation and promotion remain
separate. The approved registry is empty and no learned model is enabled.

The promotion thresholds were set by the team lead's delegate on 2026-11-30 in
Ryan's absence. Ryan has not reviewed them and can revise them.

The model file itself is specified in [model-artifact.md](model-artifact.md).

## What is served today

The deterministic ranker, `scoring_v*` (versions and rules in
[scoring-baseline.md](../recommendations/scoring-baseline.md)), with the course tags
and arranged-course list it names. There is no model artifact, no model loading
and no model version in the API. That ranker is the **baseline**: every model is
compared with it and every fallback or rollback returns to it.

## Who does what

| Step | Owner |
| --- | --- |
| Export, dataset version, training run, model artifact | Alan |
| Experiment runner and comparison report | Haadi |
| Model review (while Ryan is unavailable) | Haadi, per #51 |
| Serving, fallback, rollback, model-version propagation | Sid, with the back-end owner for migrations |
| Weekly comparison while a model is served | Alan |
| Switching a model off | Sid; Haadi as backup (deploy access) |
| Export salt (`EXPORT_SALT`) | Haadi, in the team's secret store only |

## Retraining

- **Manual and offline only.** Alan starts a run; scheduled production retraining
  is a separate future issue.
- A run starts only after a `PASS` under [data-sufficiency.md](data-sufficiency.md),
  from a fresh export, with a new `dataset_version`.
- **When:** after any input version in the artifact's compatibility list changes
  (see [Compatibility](#compatibility)), and before the served model expires.
- **Expiry is 30 days from the training-data snapshot**, the moment the export was
  taken (`training_data_snapshot_at` in the artifact), not from training or
  deployment. A redeploy can't extend it. An expired model is not served: the server
  falls back to the baseline on its own (#79).
- **Training data excludes every exposure served by a learned model**, whatever its
  version: only lists ranked by the baseline (`model: null`) are used, mostly the
  holdback cohort's (below). The report gives the counts per cohort. This stays
  until the team agrees a way to correct for a model's own order.
- Rows from different `feature_version` or `tag_version` values are not mixed
  without saying so in the report.

## Training-data deletion

What already happens: deleting an account deletes the profile, and with it
`recommendation_events` (including the survey answers captured in their context)
and `survey_submissions` (`on delete cascade`). The export holds a keyed
pseudonym, never an account id.

What has to be procedure:

1. **Student-level files are deleted after review.** The export, any dataset built
   from it, and per-request working files never go in the repository, and are
   deleted from the machine that made them once the comparison is reviewed.
2. **Aggregate records are kept:** the comparison report, the training
   configuration, the artifact and its hashes (dataset, report, artifact), and the
   approval. These must hold nothing about one student (implemented in #86):
   - no request ids, pseudonyms or timestamps;
   - no per-request examples. Replacing ids isn't enough, since a combination of a
     student's details (program, survey answers, courses taken, term) can still
     point to one person. Failure examples in a kept report are **per course**
     ("CIS 4905 ranked too high in 7 requests from 5 students"), and a course is
     listed only when it comes from **at least 5 students**;
   - per-request examples are allowed only in the working report, which is deleted
     with the export (point 1).
3. **A model trained before a deletion still reflects that student.** Because a
   model expires 30 days after its snapshot, a deleted account leaves the served
   model within **30 days**. Before any promotion, the model is retrained from a
   fresh export.
4. **Superseded model files are deleted** when their replacement is promoted or the
   model is switched off; the manifest and hashes stay (point 2).
5. One student's rows can be found in an old export only with the salt, which only
   Haadi holds. If the salt leaks, it is replaced, and every export made with the
   old one is deleted.
6. Deleting a student's survey answers alone does not rewrite the snapshots in
   their earlier events; those go with the account.

## Promotion

A model is served to students only when **all** of these hold:

1. **The numbers.** The conditions in
   [evaluation-design.md](evaluation-design.md#go--no-go-for-a-learned-model):
   per-student NDCG@5 lift of at least 0.05 with its 95% interval above zero, on at
   least 20 held-out students and 50 requests, with no safety, eligibility or
   cold-start regression, and reasons that match the score.
2. **Reasons.** Every model ranking reason passes its server fact check and
   positive-contribution rule ([model-artifact.md](model-artifact.md#reasons)).
   A course without one shows separately labelled engine facts, never a claim
   explaining its model rank. Replay must use the same per-course policy.
3. **A valid, compatible, unexpired artifact** ([model-artifact.md](model-artifact.md)).
4. **Sign-off.** The comparison report and the model review (Haadi) are linked in a
   PR that turns the model on, approved by Alan and Sid.

If a pilot is too small to reach 20 held-out students, the answer is "keep the
baseline", not a lower bar.

A pipeline limit: captured data holds only the courses shown, so a candidate is
compared at re-ordering them, not at choosing from the whole eligible pool.

## Compatibility

An artifact lists the input versions it was trained and checked with. The server
compares them with what it serves now: **scorer, feature, tag, vector,
arranged-course, survey, interest-list and catalog** versions
([model-artifact.md](model-artifact.md#compatible-inputs)). Any mismatch means the
artifact is incompatible: every request falls back to the baseline until a model is
retrained on the new inputs and approved again.

## Serving, fallback and version propagation

Implemented by Sid in #79; per-course explanation policy is described below.

- **The switch.** A server-side setting, `RECOMMENDATIONS_MODEL`: unset or `off`
  serves the baseline; a model version name serves that model. Changing it is a
  setting change and a redeploy of the same build, not new code. The baseline stays
  in the code and needs no data.
- **Automatic fallback, per request.** The baseline serves the request, and says so,
  when the artifact:
  - is missing, can't be read, or fails validation;
  - has expired, or is incompatible with the current inputs;
  - returns a missing, extra or duplicate candidate, compared with the engine's list;
  - returns a score that isn't a finite number in its declared range;
  - errors or times out.
  Unsupported model reasons are omitted. A course with none shows checked course
  facts, labelled separately; it retains its model score and rank. This alone
  does not cause whole-list fallback ([model-artifact.md](model-artifact.md#reasons)).
- **Order before the cut.** The arranged-course rule (arranged courses after regular
  ones) is applied to the model's order **before** the displayed top results are
  taken, in serving and in evaluation alike.
- **Baseline holdback.** While a model is served, a fixed 20% of students keep the
  baseline. Assignment is **server-side and stable**: a hash of the account id with
  the experiment id, so a student stays in the same cohort for the whole experiment
  and the browser can't choose it.
- **Experiment and cohort.** Each experiment (one model being served with a
  holdback) has an id, recorded **separately from the model version**:
  `versions.experiment = { id, cohort }` with `cohort` = `model` or `holdback`, or
  `null` when no experiment runs. `model: null` alone can't tell holdback, switch
  off and fallback apart; the cohort can.

  | Situation | `versions.model` | `versions.experiment` |
  | --- | --- | --- |
  | Switch off, no experiment | `null` | `null` |
  | Experiment, holdback student | `null` | `{ id, cohort: "holdback" }` |
  | Experiment, model student, model served | model version | `{ id, cohort: "model" }` |
  | Experiment, model student, fallback | `null` (plus the fallback reason) | `{ id, cohort: "model" }` |
- **Version propagation.** The served model version and the experiment and cohort
  are carried through the response, the impression events, every later feedback
  event on that list (which keeps the values of the list it came from, even if the
  switch changed since), the export and the evaluation.

## Switching a model off

Expiry and incompatibility switch a model off automatically (above). People act on
the rest:

- **At once**, by Sid (or Haadi), when anyone finds:
  - a recommended course the engine marks ineligible, or any hard-constraint violation;
  - a shown reason that doesn't match an input of the score.

  Whoever finds it opens a GitHub issue and tells the team; the switch goes to
  `off` before the cause is investigated.
- **After review**, by the weekly comparison (Alan). It compares the **assigned
  cohorts**, not what was served: the `model` cohort includes its students' fallback
  lists. For each cohort:
  - the denominator is every assigned student who was shown at least one list,
    **including students who gave no feedback**;
  - each student's "not interested" and "added to plan" rates are per list shown,
    then averaged over students;
  - model failures (fallbacks, by reason) are reported separately and never dropped
    from the comparison.

  The model is switched off when its cohort's "not interested" rate is higher, or its
  "added to plan" rate lower, than the holdback's, with a 95% interval that excludes
  zero (student-level bootstrap, as in evaluation-design.md). A comparison needs,
  in each cohort, **at least 20 students shown a list and 200 impressions**; a week
  below that is pooled with the next, up to four weeks. Below the minimum after four
  weeks, no decision is made and the model stays on its 30-day expiry. A fallback
  rate above 5% in a week is investigated even when the rates look fine.

## What has to be built first

Serving controls are implemented (#79), and artifact/export/evaluation integration is merged (#86). The per-course explanation policy is documented in model-artifact.md. Live acceptance, real-data evaluation and separate promotion approvals remain required; the lifecycle agreement itself is complete.

| What | Owner |
| --- | --- |
| `RECOMMENDATIONS_MODEL` switch, artifact validation, expiry, compatibility check and per-request fallback | Sid |
| Stable server-side holdback assignment | Sid |
| `versions.model` and `versions.experiment`; `model_version`, `experiment_id` and `cohort` columns on `recommendation_events`; a list's values kept on its later feedback | Sid, with the back-end owner for the migration |
| The arranged-course rule after the model's order, before the top results | Sid (serving), Alan (evaluation replay) |
| `model_version`, `experiment_id` and `cohort` in the export (`scripts/export-events.mjs`), and leaving learned-model exposures out of training (`ml/eval_data.py`) | Alan: **done**, `events_export_v2` with `model_fallback`, `list_id` and `provenance_verified` too |
| Writing the artifact in the [model-artifact.md](model-artifact.md) format, including reasons | Alan: **done**, `ml/model_artifact.py` |
| RFC 8785 canonicalization in the training writer (Python) and the serving validator (TypeScript), with shared cross-language test cases that must produce identical bytes and digests: scientific notation (`1e-7`, `1e21`), integer-valued floats (`1.0` → `1`), negative zero (`-0.0` → `0`), and key ordering by UTF-16 code units | Alan (writer): **done**; Sid (validator): **done**. Shared cases in `ml/fixtures/canonical-json-cases.json` |
| Per-course, at-least-5-students failure examples in kept reports (`ml/eval_runner.py`) | Alan: **done**, per-request examples only in `working-examples.json` |
| Weekly comparison of assigned cohorts, with fallbacks reported | Alan: **done**, `ml/weekly_comparison.py` |


## Implementation handoff

Sid's serving controls are merged in #79. Alan's writer/export/evaluation and
shared cross-language tests are merged in #86. #80 records the live migration,
catalog reload and production signing-key setup. Per-course explanation fallback
keeps model scores/order and labels engine facts separately. Live-domain/Gemini
acceptance, the real-data gate and promotion approvals remain required. See
[model-serving.md](model-serving.md); the switch remains off and registry empty.
