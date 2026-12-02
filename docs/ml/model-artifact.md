# Model artifact format (`model_artifact_v1`)

The file a training run hands to serving, for issue #11 (training/serving handoff)
and [model-lifecycle.md](model-lifecycle.md). Alan's training run writes it
(`ml/model_artifact.py`); Sid's server validates it and serves from it, or falls
back to the baseline. See the [implementation status](#december-1-implementation-status).

All values are synthetic. No credentials or student-level data belong in an
artifact. A complete, verifiable example is
[`examples/model-artifact-valid.json`](examples/model-artifact-valid.json).

## Fields

One JSON object. Every field is required unless marked optional; no other field is
allowed.

| Field | Meaning |
| --- | --- |
| `format` | Always `"model_artifact_v1"` |
| `created_at` | When training finished (ISO 8601, UTC, `Z`) |
| `training_data_snapshot_at` | When the export it was trained on was taken (same format). Expiry counts from here |
| `expires_at` | `training_data_snapshot_at` + exactly 30 days |
| `dataset` | `dataset_version`, `export_schema_version`, and `sha256` of the dataset file (the file itself is deleted after review) |
| `compatible_inputs` | The input versions it was trained with. See [below](#compatible-inputs) |
| `model` | Family, ordered features, preprocessing, parameters. See [below](#model-and-scoring) |
| `scoring` | Output range and how scores become an order |
| `reasons` | Which feature can support which shown reason. See [below](#reasons) |
| `evaluation` | `report_sha256` of the kept comparison report, and its `runner_version` |
| `approval` | Optional until promotion: `{ "pr": <number> }`, the PR that turned it on |
| `artifact_sha256` | Derived: see [Identity](#identity) |
| `model_version` | Derived: see [Identity](#identity) |

## Identity

`model_version` and `artifact_sha256` are both derived from one digest, so neither
depends on the other.

1. **Payload:** the artifact object with `model_version` and `artifact_sha256`
   removed.
2. **Canonical form:** the payload serialized with the
   [JSON Canonicalization Scheme (RFC 8785)](https://www.rfc-editor.org/rfc/rfc8785):
   object keys sorted by their UTF-16 code units at every level, no whitespace,
   strings and numbers serialized as RFC 8785 specifies (ECMAScript number
   formatting), encoded as UTF-8. **Both the training writer and the serving
   validator must use an RFC 8785 implementation**, not a language's ordinary JSON
   output.
3. **Digest:** SHA-256 of those bytes, as 64 lowercase hex characters.
4. `artifact_sha256` = the digest.
5. `model_version` = `model_<family>_<YYYYMMDD of created_at>_<first 12 hex of the digest>`,
   where `<family>` is `logistic` for `logistic_regression`.

The name is never reused and the file is never edited: any change gives a new digest
and so a new version.

Ordinary JSON output is **not** RFC 8785 in general. Numbers are where it differs:

| Value | RFC 8785 | Python `json.dumps` |
| --- | --- | --- |
| 1e-7 | `1e-7` | `1e-07` |
| 1.0 | `1` | `1.0` |
| −0.0 | `0` | `-0.0` |

A writer and a validator that disagree on one number produce different digests, and
the artifact is rejected. Cross-language tests for these cases are part of the
implementation (implemented in #86).

**Check of this fixture only.** The fixture's numbers (`1.8`, `0.9`, `0.3`, `-1.2`,
`0.2`, `0.1`, `0`, `1`, `999`) are written the same way by Python and RFC 8785, so
this one-line check works for it. It is not a general RFC 8785 implementation and
must not be used as the validator:

```bash
python3 -c "import json,hashlib; a=json.load(open('docs/ml/examples/model-artifact-valid.json')); p={k:v for k,v in a.items() if k not in ('model_version','artifact_sha256')}; d=hashlib.sha256(json.dumps(p,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()).hexdigest(); print(d==a['artifact_sha256'], a['model_version'].endswith(d[:12]))"
```

It prints `True True`.

## Compatible inputs

The server serves the artifact only if **every** value equals what it serves now.
One mismatch makes the artifact incompatible, and every request falls back.

| Key | Compared with |
| --- | --- |
| `scoring_version` | The baseline scorer version the features were computed with (`scoring_v*`) |
| `feature_version` | `features_v*` |
| `tag_version` | `tags_v*` |
| `vector_version` | The vector artifact, or `null` when trained without similarity |
| `arranged_version` | `arranged_v*` |
| `survey_version` | `survey_v*` |
| `interest_list_version` | `interests_v*` |
| `catalog` | `{ "catalog_year", "data" }`, the engine's catalog year and data version |

## Model and scoring

- `model.family`: `"logistic_regression"` for v1. Another family needs a new format
  version.
- `model.features`: the **ordered** feature ids, each with its preprocessing
  (`{"type": "identity"}`, or `{"type": "standardize", "mean": m, "std": s}` with
  `s` > 0). The ids are the ones `lib/engines/recommendations/features.ts` computes
  for `feature_version`. The server computes them in this order; an unknown id or a
  different order is rejected.
- `model.coefficients` (one per feature, same order) and `model.intercept`: finite
  numbers.
- `scoring.output`: `"probability"`, `scoring.range`: `[0, 1]`. The score is the
  sigmoid of `intercept + Σ coefficient × preprocessed value`.
- `scoring.order`: `"score_desc_then_course_code"`. The model only re-orders the
  engine's candidates. The baseline's
  [arranged-course rule](../recommendations/scoring-baseline.md) is then applied
  (arranged courses after regular ones, order otherwise kept), **before** the
  displayed top results are taken. Evaluation replays it the same way.

## Reasons

A model never writes reason text. `reasons` maps a feature to one of the server's
own reason ids; the server shows that reason's existing wording.

A **model ranking reason** is shown for a course only when **both** hold:

1. **The fact is true**, checked by the server from the engine and the survey, not
   from the model. Unknown never qualifies.
2. **The model used it:** that feature's contribution,
   `coefficient × preprocessed value`, is at least `min_contribution` (> 0).

Point 1 matters because a positive contribution can come from a value that means
"no": with standardization, or a negative coefficient, `fills_requirement = 0` can
contribute positively.

| `reason_id` | Feature | Fact required (server) | Wording |
| --- | --- | --- | --- |
| `matches_interest` | `interest_overlap` | The course has a tag for an interest the student picked | "Matches your interest in …" |
| `counts_toward_requirement` | `fills_requirement` | The engine's flag is **yes** (not no, not unknown) | "Counts toward a requirement" |
| `matches_level` | `level_match` | The student picked intro or advanced, and the course is that level | "Matches your preferred … course level" |

A reason id outside this table is rejected. Adding one means adding its fact check
to the server first.

### Per-course explanation fallback

A missing model ranking reason does not invalidate a finite prediction or change
its order. The server sets the course's `reasonSource` to `course_facts` and
rebuilds factual text from the engine: the eligibility check (including its
current-course condition), plus requirement contribution only when the flag is
**yes**. It does not copy arbitrary baseline scoring text. The UI labels this
**Course facts** and says these facts do not explain the model rank; the advisor
preserves that distinction. Rows with model-supported ranking reasons have
`reasonSource: "model"`. The arranged-course notice remains a separate ordering
rule in either case.

This is explanation fallback, not per-course score blending. Scores, ordering,
`versions.model` and the assigned cohort still identify the learned model.
`modelFallback` remains null. Whole-list fallback still applies to invalid
artifacts, features, scores, candidate sets, exceptions and timeouts. Training
must therefore continue excluding these learned-served lists even when every
course shows course facts. No new event columns or export schema are required.

Replay defaults to `reasons.fallback: "per_course"` (`eval_config_v4`), reports
courses shown with course facts separately, and uses as-served metrics for
promotion. `whole_list` is retained only for historical comparisons. A report
using that historical policy cannot authorize promotion of the per-course server.

## Validation (server)

Reject the artifact, and serve the baseline, when any of these fails. `now` is the
server's clock.

1. `format` is `model_artifact_v1`; every required field is present; no unknown
   field anywhere.
2. `artifact_sha256` equals the digest of the canonical payload, and
   `model_version` equals the name derived from it ([Identity](#identity)).
3. Timestamps parse, and `training_data_snapshot_at` ≤ `created_at` ≤ `now`. A
   snapshot or creation time in the future is rejected.
4. `expires_at` = `training_data_snapshot_at` + 30 days exactly, and `now` <
   `expires_at`.
5. Every `compatible_inputs` value equals the served one.
6. Features match `feature_version`'s ids, in order; preprocessing is valid
   (`std` > 0); every coefficient and the intercept are finite.
7. Every reason's feature is a model feature, its `reason_id` is in the
   [table](#reasons) and paired with that table's feature, and `min_contribution` > 0.
8. `dataset.sha256` and `evaluation.report_sha256` are 64 lowercase hex characters.

Per request, the lifecycle doc's
[fallback rules](model-lifecycle.md#serving-fallback-and-version-propagation) also
apply (missing or duplicate candidates, invalid scores, errors). Unsupported model reasons use the per-course facts
policy above.

## Example: valid

[`examples/model-artifact-valid.json`](examples/model-artifact-valid.json), complete
and verifiable with the command above. Its digest is
`e95d7e59be885e54cc316e6ea9b7573e38567773484c6aa2be92ca150c1a37f9`, so its version is
`model_logistic_20270301_e95d7e59be88`. It was trained on a snapshot of
2027-03-01T12:00Z, so it is valid from its `created_at` (15:04Z that day) until
2027-03-31T12:00Z, if every compatible input matches.

A course with `interest_overlap` 0.5, `fills_requirement` 1 and `level_match` 0
scores sigmoid(−1.2 + 0.9 + 0.9 + 0) = sigmoid(0.6) ≈ 0.646. Contributions are 0.9,
0.9 and 0, so:

- "Matches your interest": shown if the course has a picked-interest tag (0.9 ≥ 0.2).
- "Counts toward a requirement": shown if the engine's flag is yes (0.9 ≥ 0.1).
- "Matches your preferred level": not shown (contribution 0).

## Examples: rejected

Each one changes the valid fixture as shown. Any change except the last two in the
table also changes the digest; those rows assume the file was re-hashed, so the rule
named is the one that rejects it.

| Change | Rule | Why |
| --- | --- | --- |
| One coefficient edited, hash and name left as they were | 2 | Digest no longer matches: the file was edited |
| `model_version` set to `model_logistic_latest` | 2 | Not the derived name |
| `training_data_snapshot_at` later than `created_at` | 3 | Trained before its data existed |
| `created_at` in the future | 3 | Future timestamp |
| `expires_at` set to 2027-05-01T12:00:00Z | 4 | More than 30 days after the snapshot; editing can't extend expiry |
| Served on 2027-04-02 | 4 | Expired |
| `tag_version` is `tags_v1` while the server serves `tags_v2` | 5 | Incompatible: trained on other tags |
| `vector_version` set while similarity is off | 5 | Incompatible |
| Features in the order `fills_requirement, interest_overlap, level_match` | 6 | Order differs from `features_v1` |
| A `professor_rating` feature added | 6 | Not a `features_v1` feature (and no rating data exists) |
| `standardize` with `std: 0` | 6 | Invalid preprocessing |
| A reason with `reason_id: "great_professor"` | 7 | Not in the reasons table |
| `matches_level` paired with `fills_requirement` | 7 | Wrong feature for that reason |
| `min_contribution: 0` | 7 | Must be positive |
| A `"text"` field added to a reason | 1 | Unknown field: models never write reason text |

And one that passes validation but must not show a reason: a course whose engine
requirement flag is unknown never gets "Counts toward a requirement", however large
its contribution (Reasons, point 1).

## Open for later

- Where artifacts are stored and how the server loads them (a committed file,
  object storage, or a build step). Decided with the serving implementation.


## December 1 implementation status

The validator, RFC 8785 encoder, duplicate-key/size/UTF-8-bounded loader, scoring and factual reason checks are implemented and tested. They are wired into the server-side switch, approved registry, holdback and fallback path. See [model-serving.md](model-serving.md) for activation, signed event provenance and the step 3 owner handoff. The registry is empty; no model is promoted.

**Writer (Python):** `ml/model_artifact.py` writes this format from a comparison
report, with its own RFC 8785 encoder (standard library only). It refuses a report
that is synthetic (unless `--allow-synthetic`, for tests) or short of any promotion
criterion, checks the claimed input versions against the ones the report
evaluated, and never writes into `data/recommendations/models/`.

**Shared tests:** `ml/fixtures/canonical-json-cases.json` holds byte-exact cases
(numbers, UTF-16 key order, escapes, invalid Unicode, nesting) that both
`ml/test_model_artifact.py` and `lib/ai/recommendations/model-artifact.test.ts`
must reproduce. The Python test also compares 7,000 random doubles with Node's
output, and the TypeScript test validates an artifact the Python writer produces
from deliberately awkward numbers. The example file above was rewritten by the
Python writer for `events_export_v2`, which the validator now requires.
