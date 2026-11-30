# Experiment runner (issue #11 step 13)

`ml/eval_runner.py` compares the deterministic baseline with one candidate model
on the same held-out requests, following [evaluation-design.md](./evaluation-design.md)
and [data-sufficiency.md](./data-sufficiency.md).

**Status:** mechanics only. No real data has been evaluated, no gate decision
exists, and nothing here is evidence of recommendation quality. The runner is
built against the ML prototypes in `ml/`; Alan's dataset handoff and Ryan's
review of the [open questions](#open-questions-for-the-ml-lead) are outstanding.

## Run it

Needs Python 3.12 and Node 22.18 or newer. `npm install` is not needed.

```bash
python -m venv <venv>
<venv>/bin/python -m pip install -r ml/requirements-synthetic.txt   # Windows: <venv>\Scripts\python
<venv>/bin/python -B ml/eval_runner.py --synthetic --out <dir>
<venv>/bin/python -B -m unittest discover -s ml -p "test_*.py"
```

Real data, once the gate passes:

```bash
python -B ml/eval_runner.py --events events.jsonl \
  --gate-decision gate.txt --dataset-version <version> \
  --cutoff 2027-01-15T00:00:00Z --out <dir>
```

The runner writes `report.md` and `report.json`. It exits 0 for a synthetic run
or a real comparison, and 2 when real-data evaluation is blocked. It reads only
the files named on the command line plus the repository's code; it opens no
network or database connection and needs no secrets. The export itself
(`scripts/export-events.mjs`) is run separately by whoever has access.

Keep real inputs and reports **out of the repository**. Reports show hashed
request IDs, course codes and reasons that name survey interests.

## Pieces

| File | Role |
|---|---|
| `ml/eval_runner.py` | Command line, metrics, report |
| `ml/eval_data.py` | Export and input parsing, gate, labels, filters, split |
| `ml/eval_synthetic.py` | Generated fixtures |
| `ml/eval_config.json` | Versioned k values, seed, label mapping, draft gate numbers |
| `ml/baseline_rank.ts` | Calls the real `rank()` in `lib/engines/recommendations/scoring.ts` |
| `ml/export_rows.mjs` | Calls the real `toExportRow()` with a stubbed database client |

Reused: `prepare()` and `split_user()` (leakage rules and holdout),
`synthetic_metrics` (NDCG, hit rate, MRR, paired-label check) and
`synthetic_training.build_model()` with its three features.

## Inputs

**Events:** the JSONL from `scripts/export-events.mjs`. The runner asks that
script which fields it produces and rejects a file that differs.

**Scorer inputs:** survey answers, tags, eligibility and features can't be
rebuilt later, so the page captures them with each "shown" event
(`context.snapshot`, `snapshot_v1`; no migration, it uses the existing column).
The export rebuilds that snapshot from closed vocabularies and drops it whole if
anything is unexpected. Without `--inputs`, the runner builds its inputs from
these snapshots. Two limits:

- The **candidate pool is only the courses shown** (at most 20, and only those
  that reached the screen), not everything that was ranked. The snapshot records
  the ranked count. Coverage, entropy, eligibility precision and cold-start
  lists therefore describe re-orderings of shown courses.
- The snapshot is sent by the browser, so a student can falsify their own rows.

Events from before this change have no snapshot; their requests are counted as
excluded.

Feedback is sent under its own `request_id`, with the list in `context.listId`.
The export carries that as `list_id` and the runner joins on it.

The snapshot includes the student's survey answers, so an export is student data.

`--inputs` still accepts a file in this form, for a fuller candidate pool:

```json
{
  "schema": "eval_inputs_provisional_v0",
  "data": "real",
  "tag_version": "tags_v1",
  "requests": [{
    "student": "<same pseudonym as the export>",
    "request_id": "<same request_id>",
    "survey": { "interests": ["ai_data"], "exploration_mode": "settled" },
    "courses": [{
      "course_code": "COP3530",
      "level": "advanced",
      "tags": [{ "interest": "programming_software", "source": "subject_default" }],
      "fills_requirement": true,
      "fills_major_slot": null,
      "eligibility": "eligible",
      "features": { "interest_overlap": 0, "fills_requirement": 1, "level_match": 0 }
    }]
  }]
}
```

`survey` is `{}` for a student who skipped it. `eligibility` is `eligible`,
`eligible_pending`, `ineligible` or `unknown`, from the academic engine.
`courses` is the whole candidate pool, including courses that were not shown.

**Gate decision:** a text file holding the block from data-sufficiency.md, with
every field filled in except optionally `Notes`.

## Gate behaviour

Real data is compared only when all of these hold: the recorded decision is
`PASS` for the same dataset version, the export and inputs are present, the
draft numbers are met (14 days of impressions, 50 users with an impression, 30
with explicit feedback), there are no duplicate event rows and nothing is marked
synthetic. Meeting the numbers never passes the gate without Ryan's decision.

Otherwise the report says real-data evaluation is **BLOCKED**, makes no quality
claim, trains no model and contains no ranking metrics. It lists the reasons and
data-volume counts. The remaining prerequisites and quality checks in
data-sufficiency.md (access, account deletion, tag coverage and so on) are not
machine-checked: Ryan's `PASS` asserts them.

A synthetic run prints metrics so the mechanics can be checked, labeled as
synthetic. `SYN` course codes mark fixtures.

## What is computed

- **Pre-rank filter, both rankers:** drop `ineligible` and `unknown` courses and
  courses the student's latest earlier word dismissed.
- **Split:** `sha256(pseudonym) mod 5 == 0` is held out. Train on other users'
  labels given before cutoff T; test held-out users' requests at or after T.
- **Labels:** `liked` is 1; `disliked` and `not_interested` are 0;
  `added_to_plan` and silence are unlabeled. Feedback must share the
  impression's `request_id`. Conflicting labels are dropped.
- **NDCG, hit rate, MRR @5 and @10:** over each request's **labeled** items in
  the order each ranker gave them. Requests with no positive are counted and left out.
- **Over the full top k:** eligibility precision (`eligible` only), coverage of
  the pooled candidates, Shannon entropy (bits) of tag interests by Q6 answer,
  and the share of courses with a reviewed lower-interest tag (Q2).
- **Safety:** dismissed or ineligible courses among served impressions, and
  whether each replayed baseline reason matches an input.
- **Cold start:** no survey, no earlier events, both, and warm, with ranking
  metrics, full-length lists and whether a requirement course reaches the top k.
- **Failure examples:** requests where a disliked course outranks a liked one.
- **Recorded:** configuration, cutoff, dataset, scoring, survey, interest-list,
  tag and model versions, hashes of inputs and scorer, exclusion counts.

Every dropped event or request is counted under "Excluded records".

## Open questions for the ML lead

Where the runner had to do something, the provisional behaviour is given. None
of these is decided.

### Blocking a real-data run

1. **Candidate pool:** impressions capture the ranker's inputs for shown courses
   only. Is that enough, or must the whole eligible pool be stored (a new table
   and migration)? *Provisional: shown courses only.*
2. **Candidate model and features** are not specified in the design.
   *Provisional: the prototype's logistic regression on three features, which
   ignores Q2, Q3, Q5 and Q6.*
3. **Feedback linkage:** the page sends feedback under a new `request_id`.
   *Provisional: join on `list_id` (from `context.listId`), else `request_id`.*
4. **Export schema version:** the gate asks for one; the export has none.
   *Provisional: the report records the field list; the decision's value is not checked.*
5. **Salt and split:** the holdout hashes the pseudonym, so a different
   `EXPORT_SALT` moves students between train and test. Must the salt be fixed
   per dataset version?

### Spec disagrees with the survey spec or code

6. **Q2:** the design calls it a hard filter on reviewed tags (penalty until
   they exist). `survey_v1` and `scoring_v2` say it never filters.
   *Provisional: follow the survey and code; penalty-only, never a violation.*
7. **Dislike:** the design says dislike and not-interested suppress a course.
   `dismissedCourses()` suppresses only not-interested, and a later like or
   add-to-plan restores it. *Provisional: follow the code.*
8. **Events:** the design lists "selection / open detail" as a weak positive. No
   such event exists; `added_to_plan` does and the design does not mention it.
   *Provisional: unlabeled, matching the prototype's explicit-feedback rule.*
9. **Cold start:** the baseline doc describes requirement-filling courses first,
   but the diversity step can lift others above them (see scoring-review.md).
   *Provisional: reported as a rate, not pass/fail.*

### Definitions the design leaves open

10. Binary or graded relevance? How should conflicting feedback resolve?
    *Provisional: binary; conflicts dropped.*
11. NDCG on labeled items only, or on the full list with unlabeled as 0? The
    first saturates when requests have few labels (hit rate@10 especially).
12. Which metric is **primary**, and what lift, uncertainty estimate or minimum
    number of held-out requests is needed? None is computed or assumed.
13. Cutoff T, holdout fraction, and whether held-out *sessions* of training users
    also count. *Provisional: T is required on the command line; one fifth of users.*
14. Is `eligible_pending` "eligible now"? *Provisional: rankable, not counted as eligible.*
15. Coverage over the candidate pool or the catalog? Entropy definition, and
    which group do skipped-Q6 and undeclared students belong to?
16. What counts as "useful" cold-start top k, and is there a popularity
    fallback? None is defined in code.
17. If served `scoring_version` differs from the current scorer, should the run
    block? *Provisional: both are recorded; the current scorer is replayed.*
18. Position bias: is a table of positive rate by served position enough? No IPS
    or other correction is applied.
19. Explanation alignment cannot be applied to a candidate that emits no
    reasons. Does that bar promotion? Only replayed reasons are checked, since
    displayed reasons are not logged.

### Gate numbers

20. The 14 / 50 / 30 targets are drafts. "Users with feedback" counts liked,
    disliked and not-interested. Impressions per scoring version and tag coverage
    have no target, so the first is only reported and the second is not measured.
21. Should a gate decision also pin the input file hashes? It pins only the
    dataset version name.
