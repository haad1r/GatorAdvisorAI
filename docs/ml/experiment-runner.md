# Experiment runner (issue #11 step 13)

`ml/eval_runner.py` compares the deterministic baseline with one candidate model
on the same held-out requests, following [evaluation-design.md](./evaluation-design.md)
and [data-sufficiency.md](./data-sufficiency.md).

**Status:** mechanics only. No real data has been evaluated, no gate decision
exists, and nothing here is evidence of recommendation quality. The runner is
built against the ML prototypes in `ml/`; Alan's dataset handoff is outstanding,
and Ryan has not reviewed the runner. The [decisions](#decisions) it follows were
made in Ryan's absence and are open to his revision.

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

Run it once without `--gate-decision` first: the blocked report gives the data
volume and the file hashes (`inputs_sha256`) that the decision must name.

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
| `ml/eval_config.json` | Versioned k values, seed, label mapping, gate and promotion numbers |
| `ml/baseline_rank.ts` | Calls the real `rank()` in `lib/engines/recommendations/scoring.ts` |
| `ml/export_rows.mjs` | Calls the real `toExportRow()` with a stubbed database client |

Reused: `prepare()` and `split_user()` (leakage rules and holdout),
`synthetic_metrics` (NDCG, hit rate, MRR, paired-label check) and
`synthetic_training.build_model()` with its three features.

## Inputs

**Events:** the JSONL from `scripts/export-events.mjs`. The runner asks that
script which fields it produces and rejects a file that differs. Every row also
names `export_schema_version` (`events_export_v2`); another value stops the run.

**Serving provenance (`events_export_v2`):** each row has `model_version`,
`model_fallback`, `experiment_id`, `cohort` and `provenance_verified`
([model-serving.md](model-serving.md)). By default (`exposures` in
`eval_config.json`, or `--exposures`) only lists the server verified as served by
the baseline are used: `model_version` null **and** `provenance_verified` true.
Lists served by a learned model are never used. Legacy unverified lists can be
opted in with `--exposures baseline_including_unverified`; they are never assumed
to be baseline from a null model. Every report counts lists by exposure and by
verified cohort, and fallback reasons, under `gate.measured.provenance`. Feedback
whose versions or cohort differ from its list's is dropped and counted.

**Similarity switch:** lists matched by a model also carry `vector_version` and
each course's `similarity` in the snapshot, and are replayed with it
(`scoring_v10`); the rest are replayed as `scoring_v9`. Data collected entirely
with the switch off, or entirely with it on, can be compared. Data from both is
not evaluable, because `interest_overlap` would mean two things.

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
`PASS` and names this export schema version, dataset version, cutoff and file
hashes, the export and inputs are present, the numbers are met (14 days of
impressions, 50 users with an impression, 30 with feedback), there are no
duplicate event rows and nothing is marked synthetic. Meeting the numbers never
passes the gate without a recorded decision.

Otherwise the report says real-data evaluation is **BLOCKED**, makes no quality
claim, trains no model and contains no ranking metrics. It lists the reasons and
data-volume counts. The remaining prerequisites and quality checks in
data-sufficiency.md (access, account deletion and so on) are not
machine-checked: the person recording `PASS` asserts them.

A synthetic run prints metrics so the mechanics can be checked, labeled as
synthetic. `SYN` course codes mark fixtures.

## What is computed

- **Pre-rank filter, both rankers:** drop `ineligible` and `unknown` courses and
  courses the student's latest earlier word dismissed.
- **Split:** `sha256(pseudonym) mod 5 == 0` is held out. Train on other users'
  labels given before cutoff T; test held-out users' requests at or after T.
- **Labels:** `liked` and `added_to_plan` are 1; `disliked` and
  `not_interested` are 0; silence is unlabeled. Feedback must name the
  impression's list. The latest feedback wins; opposite feedback at the same
  instant gives no label.
- **Primary metric:** NDCG@5 over requests with both a positive and a negative
  label, averaged per held-out student, with a 95% bootstrap interval over
  students, and the [promotion check](evaluation-design.md#go--no-go-for-a-learned-model).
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
  The kept `report.json` lists them **per course**, only for a course involved for
  at least 5 students, with no request ids. Per-request examples go to
  `working-examples.json`, which is deleted with the export after review.
- **Candidate replay as served:** the candidate's order gets the arranged-course
  rule (arranged courses last) before the top results, and each course gets the
  reasons the server would show: a true fact plus a contribution of at least
  `reasons.min_contribution`. The server falls back to the baseline order when any
  displayed course has none (`reasons.fallback: "whole_list"`), so **promotion
  metrics score the candidate as served**: the model's order where it would be
  served, the baseline's where it would fall back. `candidate_as_served` counts
  both. The model's own order on every list is reported separately under
  `model_only` and is never used for promotion. `"per_course"` replays the proposed
  alternative (the model's order always, baseline reasons where it has none); it is
  not the serving contract until serving and model-artifact.md change with it.
- **Recorded:** configuration, cutoff, dataset, scoring, survey, interest-list,
  tag and model versions, hashes of inputs and scorer, exclusion counts.

Every dropped event or request is counted under "Excluded records".

## Decisions

**Made by the team lead's delegate on 2026-11-30 in Ryan's absence; open to
Ryan's revision.** Ryan has not reviewed or approved them. They settle the runner's former open questions. Numbers are in
`ml/eval_config.json` (`eval_config_v3`).

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Candidate pool | Shown courses only; no new table | Only shown courses can be labeled. So a model is judged at re-ordering a list, never at choosing from the whole eligible pool |
| 2 | Candidate model and features | Logistic regression (L2, standardized) on `interest_overlap`, `fills_requirement`, `level_match`, from one feature version (`features_v1`, `features_v2` or `features_v3`) | Three coefficients are about what a first pilot's labels can support, and the features are already captured with each impression. It ignores Q2, Q3, Q5 and Q6 |
| 3 | Feedback linkage | `list_id`, else `request_id` | It is what the app sends |
| 4 | Export schema version | `events_export_v2` on every row; the runner and the gate decision check it | A changed format must not pass unnoticed |
| 5 | Salt and split | Keep one `EXPORT_SALT` for the whole evaluation, outside the repo | A new salt moves students between train and test. The pinned file hashes catch a swap |
| 6 | Q2 | A preference: it never filters and is never a violation | `survey_v1` and the scorer already say so; the student was told the same |
| 7 | Dislike | A negative label; does not suppress. Only not-interested suppresses, until a later like or add-to-plan | The page offers both buttons, so they mean different things |
| 8 | Selection events | No "open detail" event is added. `added_to_plan` is the selection and counts as positive | It is a deliberate choice, logged only after the plan saves. The report counts labels by event so its effect shows |
| 9 | Cold-start order | A requirement course must lead; the spreading step may lift others above later ones | See [scoring-baseline.md](../recommendations/scoring-baseline.md#6-review-of-weights-and-ranking-behaviour) |
| 10 | Relevance and conflicts | Binary; latest feedback wins | A student changing their mind is a correction. Grades would need weights nobody can justify yet |
| 11 | Unlabeled items | Left out of NDCG, hit rate and MRR | Silence is not dislike |
| 12 | Primary metric and bar | See [go / no-go](evaluation-design.md#go--no-go-for-a-learned-model) | |
| 13 | Cutoff, holdout | One fifth of students held out; their requests at or after T only; no held-out sessions of training students. T is the first 00:00 UTC after two thirds of the impression span, written in the gate decision before the comparison | Choosing T after seeing metrics would let the result be picked |
| 14 | `eligible_pending` | Rankable, not counted as eligible now | It depends on current courses being passed |
| 15 | Coverage and entropy | Over the candidate pool; entropy in bits over tag interests per list, by Q6, with skipped Q6 as its own group. Exploratory only | The export has no catalog pool or major |
| 16 | Useful cold start | Full list, a requirement course in the top k whenever the pool has one, nothing ineligible or dismissed. No popularity fallback | There is no popularity data |
| 17 | Served scorer differs from current | Do not block; record both and note it in the report | The model would replace the current scorer, so that is the baseline |
| 18 | Position bias | The positive-rate-by-position table, stated as uncorrected | IPS needs exposure probabilities the app does not record |
| 19 | Candidate without reasons | May be compared; cannot be promoted | Every shown reason must come from the score |
| 20 | Gate numbers | 14 days, 50 users shown, 30 with feedback, to run a comparison. No target for tag coverage or impressions per scoring version | Enough to run, not to promote; promotion has its own bar. Q2 never filters, and the replay uses one scorer |
| 21 | Pin input hashes | Yes: events, and the inputs file when one is used, plus the cutoff | Otherwise a `PASS` could be reused on other data |
| 22 | Similarity switch | Leave it in one position, with one vector artifact, while a dataset is collected. Mixed feature versions are refused; two artifacts are reported as a limitation | `interest_overlap` must mean one thing |
