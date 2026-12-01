# Model lifecycle: retraining, deletion, promotion, rollback

Issue #11 step 12, owned by Alan (`fanggs`) and Sid (`SidVal123`).

**Status: proposed by Alan, waiting for Sid.** Alan's decisions below were made
with AI at his request (2026-12-01). Sid's agreement closes the #51 item. Nothing
here is built: no learned model exists in the app, and the switch, model version
and checks in [What has to be built first](#what-has-to-be-built-first) are needed
before any model is served.

The thresholds and the deletion period were set by the team lead's delegate on
2026-11-30 in Ryan's absence. Ryan has not reviewed them and can revise them.

## What is served today

The deterministic ranker, `scoring_v*` (versions and rules in
[scoring-baseline.md](../recommendations/scoring-baseline.md)), with the course tags
and arranged-course list it names. There is no model artifact, no model loading
and no model version in the API. That ranker is the **baseline**: every model is
compared with it and every rollback returns to it.

## Who does what

| Step | Owner |
| --- | --- |
| Export, dataset version, training run, report | Alan |
| Experiment runner and comparison report | Haadi |
| Model review (while Ryan is unavailable) | Haadi, per #51 |
| Serving switch, model version in responses and events, rollback | Sid |
| Export salt (`EXPORT_SALT`) | Haadi, in the team's secret store only |

## Retraining

- **Manual and offline only.** Alan starts a run; scheduled production retraining
  is a separate future issue.
- A run starts only after a `PASS` under [data-sufficiency.md](data-sufficiency.md),
  from a fresh export, with a new `dataset_version`.
- **When:** after the scorer, tag set, arranged-course list, vector artifact,
  feature version or survey version changes, and at least every **30 days** while a
  model is served. A served model that misses its 30 days is switched off, not kept.
- Rows from different `feature_version` or `tag_version` values are not mixed
  without saying so in the report. Lists served by a model are labelled with its
  version and left out of that model's own retraining, so it doesn't learn from
  its own order.

## Training-data deletion

What already happens: deleting an account deletes the profile, and with it
`recommendation_events` (including the captured survey answers in their context)
and `survey_submissions` (`on delete cascade`). The export holds a keyed
pseudonym, never an account id.

What has to be procedure:

1. **Export files and reports never go in the repository** and are deleted from
   the machine that ran them once the run's report is written. Each run exports
   again, so deleted accounts drop out of the next dataset.
2. **A model trained before a deletion still reflects that student.** Because a
   served model is retrained every 30 days or switched off (above), a deleted
   account leaves the served model within **30 days**. Before any promotion, the
   model is retrained from a fresh export.
3. **Superseded model files are deleted** when their replacement is promoted or
   the model is switched off; only the version name stays in reports and events.
4. One student's rows can be found in an old export only with the salt, which only
   Haadi holds. If the salt leaks, it is replaced, and every export made with the
   old one is deleted.
5. Deleting a student's survey answers alone does not rewrite the snapshots in
   their earlier events; those go with the account.

## Promotion

A model is served to students only when **all** of these hold:

1. **The numbers.** The conditions in
   [evaluation-design.md](evaluation-design.md#go--no-go-for-a-learned-model):
   per-student NDCG@5 lift of at least 0.05 with its 95% interval above zero, on at
   least 20 held-out students and 50 requests, with no safety, eligibility or
   cold-start regression, and reasons that match the score.
2. **Reasons.** Every shown reason comes from an input that moved that course's
   score. `candidate_logistic_v1` emits no reasons, so it can be compared but not
   served.
3. **Sign-off.** The runner's report and the model review (Haadi) are linked in a
   PR that turns the model on, approved by Alan and Sid.

If a pilot is too small to reach 20 held-out students, the answer is "keep the
baseline", not a lower bar.

A pipeline limit: captured data holds only the courses shown, so a candidate is
compared at re-ordering them, not at choosing from the whole eligible pool.

## Rollback

- **The switch.** A server-side setting, `RECOMMENDATIONS_MODEL`: unset or `off`
  serves the baseline; a model version name serves that model. Changing it is a
  setting change and a redeploy of the same build, not new code. The baseline stays
  in the code and needs no data.
- **Automatic fallback.** If the model can't load, errors, or returns a list that
  differs from the engine's candidates, that request is served by the baseline and
  says so in its versions.
- **Switch off at once** when any of these is found:
  - a recommended course the engine marks ineligible, or any hard-constraint violation;
  - a shown reason that doesn't match an input of the score;
  - the 30-day retraining is missed.
- **Switch off after review** when a weekly check shows the model doing worse than
  the baseline on "not interested" or "added to plan" rates.
- Every response and event records the model version (or none), so lists from a bad
  version can be found and left out of later training.

## What has to be built first

None of these exist; they are needed before the first promotion, not before.

| What | Owner |
| --- | --- |
| `RECOMMENDATIONS_MODEL` switch and automatic fallback in `lib/server/recommendations.ts` | Sid |
| `versions.model` in the API response, and a `model_version` column on `recommendation_events` | Sid, with the back-end owner for the migration |
| Exclude a model's own lists from its retraining (`ml/eval_data.py`) | Alan |
| Weekly check of "not interested" / "added to plan" rates by served version | Alan |
| Reasons from the candidate model | Alan |
