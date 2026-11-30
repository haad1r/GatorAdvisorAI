# Model lifecycle: retraining, deletion, promotion, rollback

Issue #11 step 12. **Draft proposal.** Alan and Sid own it and have not agreed
it. No learned model exists in the app, and none of the automation below is
built.

The thresholds and the deletion period, which were Ryan's to review, are set
below. **Made by the team lead's delegate on 2026-11-30 in Ryan's absence; open to
Ryan's revision.** Ryan has not reviewed or approved them.

## What is served today

The deterministic ranker (`scoring_v9`) with `subject_default` tags (`tags_v1`).
With the similarity switch on (the default), lists for students with picked
interests are `scoring_v10`: tags first, model similarity as a small refinement.
There is no model artifact, no model loading and no model version in the API.

## Retraining (proposed)

- Manual and offline only; scheduled production retraining is a separate future
  issue.
- A run starts only after a `PASS` under [data-sufficiency.md](data-sufficiency.md),
  from a fresh export, with a new `dataset_version`.
- Retrain when the scorer, tag set, vector artifact, feature version or survey version changes,
  and at least every 30 days while a model is served. Rows from different
  `feature_version` or `tag_version` values are not mixed without saying so in
  the report.

## Training-data deletion

What exists: `recommendation_events` rows, including the captured survey answers,
are deleted with the profile (`on delete cascade`). The export holds a keyed
pseudonym, not an account id.

What is not automatic, and so must be procedure:

- Export files and reports stay out of the repository and are deleted after the
  run; each run exports again, so deleted accounts drop out.
- A model trained before a deletion still reflects that student. Retrain from a
  fresh export before any promotion; a served model is retrained at least every
  30 days or withdrawn, so a deleted account leaves it within 30 days.
- Because the file has pseudonyms only, one student's rows can be found in an old
  export only by someone holding the salt.
- Deleting a student's survey answers does not rewrite the snapshots in their
  earlier events; they go with the account.

## Promotion thresholds

All conditions and numbers are in
[evaluation-design.md](evaluation-design.md#go--no-go-for-a-learned-model):
per-student NDCG@5 lift of at least 0.05 with its 95% interval above zero, on at
least 20 held-out students and 50 requests, with no safety, eligibility or
cold-start regression, and reasons that match the score. The current candidate
gives no reasons, so it can be compared but not promoted.

A pipeline limit: captured data holds only the courses shown, so a candidate is
compared at re-ordering them, not at choosing from the whole eligible pool.

## Rollback (proposed, Sid)

Serve a model only behind a server-side switch whose off state is the
deterministic ranker, which stays in the code and needs no data. Record the model
version in each response and event, so lists served by a bad version can be
excluded from later training. Switching back must not need a deploy of new code.
