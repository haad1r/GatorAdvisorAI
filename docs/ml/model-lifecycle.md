# Model lifecycle: retraining, deletion, promotion, rollback

Issue #11 step 12, owned by Alan (`fanggs`) and Sid (`SidVal123`).

**Status: wording under review by Alan and Sid.** Alan's decisions were made with
AI at his request (2026-12-01); Sid reviewed the first draft and his changes are
included. Agreeing this wording closes the #51 item. **Everything marked
_pending_ is not built**; the serving work is tracked separately (see
[What has to be built first](#what-has-to-be-built-first)). No learned model
exists in the app.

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
  falls back to the baseline on its own (_pending_).
- **Training data excludes every exposure served by a learned model**, whatever its
  version: only lists served by the baseline (`model: null`) are used, including
  the baseline holdback (below). This stays until the team agrees a way to correct
  for a model's own order.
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
   configuration, the artifact's manifest and hashes (dataset, report, artifact),
   and the approval. These must hold no student-level rows: failure examples in a
   kept report use report-local labels ("example 1"), not request ids or
   pseudonyms (_pending_ in the runner).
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
2. **Reasons.** Every shown reason is supported by the model's own inputs, as the
   artifact's reason rules define ([model-artifact.md](model-artifact.md#reasons)).
   `candidate_logistic_v1` emits no reasons, so it can be compared but not served.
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
retrained on the new inputs and approved again (_pending_).

## Serving, fallback and version propagation

All _pending_ (Sid).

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
  - would show a reason its reason rules don't support;
  - errors or times out.
- **Baseline holdback.** While a model is served, a fixed 20% of students (chosen by
  a stable hash of the account id) keep the baseline. Their lists are the
  comparison group for the weekly check and the training data for the next model.
- **Version propagation.** The version that actually served a list is carried
  through `versions.model` in the response, the impression events, every later
  feedback event on that list (which keeps the version of the list it came from,
  even if the switch changed since), the export and the evaluation. Baseline,
  holdback and fallback responses carry `model: null`.

## Switching a model off

Expiry and incompatibility switch a model off automatically (above). People act on
the rest:

- **At once**, by Sid (or Haadi), when anyone finds:
  - a recommended course the engine marks ineligible, or any hard-constraint violation;
  - a shown reason that doesn't match an input of the score.

  Whoever finds it opens a GitHub issue and tells the team; the switch goes to
  `off` before the cause is investigated.
- **After review**, by the weekly comparison (Alan): the model is switched off when,
  against the holdback, its students' "not interested" rate is higher or its
  "added to plan" rate is lower, with a 95% interval that excludes zero
  (student-level bootstrap, as in evaluation-design.md). A comparison needs, in each
  group, **at least 20 students with a label and 200 impressions**; a week below that
  is pooled with the next, up to four weeks. Below the minimum after four weeks, no
  decision is made and the model stays on its 30-day expiry.

## What has to be built first

Nothing below exists. It is needed before the first promotion, and is tracked
separately from this agreement.

| What | Owner |
| --- | --- |
| `RECOMMENDATIONS_MODEL` switch, artifact validation, expiry, compatibility check and per-request fallback | Sid |
| Baseline holdback assignment | Sid |
| `versions.model`, a `model_version` column on `recommendation_events`, and keeping a list's version on its later feedback | Sid, with the back-end owner for the migration |
| `model_version` in the export (`scripts/export-events.mjs`), and leaving learned-model exposures out of training (`ml/eval_data.py`) | Alan |
| Writing the artifact in the [model-artifact.md](model-artifact.md) format, including reasons | Alan |
| Report-local labels for failure examples in kept reports (`ml/eval_runner.py`) | Alan, with Haadi |
| Weekly comparison against the holdback | Alan |
