# Model lifecycle: retraining, deletion, promotion, rollback

Issue #11 step 12. **Draft proposal, not agreed.** Alan and Sid own it and Ryan
reviews the thresholds. No learned model exists in the app, and none of the
automation below is built.

## What is served today

The deterministic ranker (`scoring_v2`) with `subject_default` tags (`tags_v1`).
There is no model artifact, no model loading and no model version in the API.

## Retraining (proposed)

- Manual and offline only; scheduled production retraining is a separate future
  issue.
- A run starts only after a `PASS` under [data-sufficiency.md](data-sufficiency.md),
  from a fresh export, with a new `dataset_version`.
- Retrain when the scorer, tag set, feature version or survey version changes, or
  on a cadence Ryan sets. Rows from different `feature_version` or `tag_version`
  values are not mixed without saying so in the report.

## Training-data deletion

What exists: `recommendation_events` rows, including the captured survey answers,
are deleted with the profile (`on delete cascade`). The export holds a keyed
pseudonym, not an account id.

What is not automatic, and so must be procedure:

- Export files and reports stay out of the repository and are deleted after the
  run; each run exports again, so deleted accounts drop out.
- A model trained before a deletion still reflects that student. Proposed: retrain
  from a fresh export before any promotion, and within a period the team sets
  (**TBD**) for a model already served.
- Because the file has pseudonyms only, one student's rows can be found in an old
  export only by someone holding the salt.
- Deleting a student's survey answers does not rewrite the snapshots in their
  earlier events; they go with the account.

## Promotion thresholds

Qualitative conditions are in [evaluation-design.md](evaluation-design.md)
("Go / no-go for learned model"). The numbers are **TBD, Ryan**: primary metric,
minimum lift, uncertainty estimate, minimum held-out requests. Proposed guards
that need no tuning: no ineligible or dismissed course in any list, no loss of
eligibility precision, and every shown reason still matches an input (a model
that gives no reasons cannot meet this today).

A pipeline limit for that decision: captured data holds only the courses shown,
so a candidate can be compared at re-ordering them, not at choosing from the
whole eligible pool.

## Rollback (proposed, Sid)

Serve a model only behind a server-side switch whose off state is the
deterministic ranker, which stays in the code and needs no data. Record the model
version in each response and event, so lists served by a bad version can be
excluded from later training. Switching back must not need a deploy of new code.
