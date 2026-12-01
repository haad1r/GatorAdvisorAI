# Model artifact format (`model_artifact_v1`)

The file a training run hands to serving, for issue #11 (training/serving handoff)
and [model-lifecycle.md](model-lifecycle.md). **Proposed, pending:** no code writes
or reads it yet. Alan's training run writes it; Sid's server validates it and serves
from it, or falls back to the baseline.

All values below are synthetic. No credentials or student-level data belong in an
artifact.

## Fields

One JSON file. Every field is required unless marked optional.

| Field | Meaning |
| --- | --- |
| `format` | Always `"model_artifact_v1"` |
| `model_version` | Immutable name, `model_<family>_<YYYYMMDD>_<12 hex of the artifact hash>`. Never reused or edited; a change is a new version |
| `created_at` | When training finished (ISO 8601, UTC) |
| `training_data_snapshot_at` | When the export it was trained on was taken. Expiry counts from here |
| `expires_at` | `training_data_snapshot_at` + 30 days, exactly. The server also checks it against the snapshot itself, so a later date is rejected |
| `dataset` | `dataset_version`, `export_schema_version`, `sha256` of the dataset file (the file itself is deleted after review) |
| `compatible_inputs` | The input versions it was trained with. See [below](#compatible-inputs) |
| `model` | Family, ordered features, preprocessing, parameters. See [below](#model-and-scoring) |
| `scoring` | Output range and how scores become an order |
| `reasons` | Which feature can support which shown reason. See [below](#reasons) |
| `evaluation` | `report_sha256` of the kept comparison report, and its `runner_version` |
| `approval` | Optional until promotion: the PR number that turned it on |
| `artifact_sha256` | Hash of the file with this field set to `""`. Its first 12 hex characters end `model_version` |

### Compatible inputs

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

### Model and scoring

- `model.family`: `"logistic_regression"` for v1. Another family needs a new format
  version.
- `model.features`: the **ordered** feature ids, each with its preprocessing
  (`"identity"`, or `"standardize"` with `mean` and a positive `std`). The ids are
  the ones `lib/engines/recommendations/features.ts` computes for `feature_version`.
  The server computes them in this order; an unknown id or a different order is
  rejected.
- `model.coefficients` (one per feature, same order) and `model.intercept`: finite
  numbers.
- `scoring.output`: `"probability"`, range `[0, 1]`: the sigmoid of
  `intercept + Σ coefficient × preprocessed value`.
- `scoring.order`: `"score_desc_then_course_code"`. The model only re-orders the
  engine's candidates, and the baseline's
  [arranged-course rule](../recommendations/scoring-baseline.md) still applies after it.

### Reasons

A model never writes reason text. `reasons` maps a feature to one of the server's
own reason ids, and the server shows that reason's existing wording:

```json
{ "feature": "fills_requirement", "reason_id": "counts_toward_requirement", "min_contribution": 0.1 }
```

A reason is shown for a course only when that feature's **contribution**,
`coefficient × preprocessed value`, is at least `min_contribution` (which must be
greater than 0). A feature can't support a reason through a negative or zero
contribution, and a reason id the server doesn't know is rejected.

## Validation (server, pending)

Reject the artifact, and serve the baseline, when any of these fails:

1. `format` is `model_artifact_v1`; every required field is present; no unknown field.
2. `model_version` has the pattern and ends with the first 12 hex of `artifact_sha256`, which matches the file.
3. `expires_at` = `training_data_snapshot_at` + 30 days, and now is before it.
4. Every `compatible_inputs` value equals the served one.
5. Features match `feature_version`'s ids, in order; preprocessing is valid (`std` > 0); every coefficient and the intercept are finite.
6. Every reason's feature is a model feature, its `reason_id` is known, and `min_contribution` > 0.
7. `dataset.sha256` and `evaluation.report_sha256` are 64 hex characters.

Per request, the lifecycle doc's
[fallback rules](model-lifecycle.md#serving-fallback-and-version-propagation) also
apply (missing or duplicate candidates, invalid scores, unsupported reasons,
errors).

## Example: valid (synthetic)

```json
{
  "format": "model_artifact_v1",
  "model_version": "model_logistic_20270301_3f9a1c0b7d2e",
  "created_at": "2027-03-01T15:04:00Z",
  "training_data_snapshot_at": "2027-03-01T12:00:00Z",
  "expires_at": "2027-03-31T12:00:00Z",
  "dataset": {
    "dataset_version": "dataset_v1_20270301",
    "export_schema_version": "events_export_v1",
    "sha256": "0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c"
  },
  "compatible_inputs": {
    "scoring_version": "scoring_v11",
    "feature_version": "features_v1",
    "tag_version": "tags_v2",
    "vector_version": null,
    "arranged_version": "arranged_v1",
    "survey_version": "survey_v1",
    "interest_list_version": "interests_v1",
    "catalog": { "catalog_year": "2026-2027", "data": "synthetic-data-hash" }
  },
  "model": {
    "family": "logistic_regression",
    "features": [
      { "id": "interest_overlap", "preprocessing": { "type": "identity" } },
      { "id": "fills_requirement", "preprocessing": { "type": "identity" } },
      { "id": "level_match", "preprocessing": { "type": "identity" } }
    ],
    "coefficients": [1.8, 0.9, 0.3],
    "intercept": -1.2
  },
  "scoring": { "output": "probability", "range": [0, 1], "order": "score_desc_then_course_code" },
  "reasons": [
    { "feature": "interest_overlap", "reason_id": "matches_interest", "min_contribution": 0.2 },
    { "feature": "fills_requirement", "reason_id": "counts_toward_requirement", "min_contribution": 0.1 },
    { "feature": "level_match", "reason_id": "matches_level", "min_contribution": 0.1 }
  ],
  "evaluation": {
    "runner_version": "eval_runner_v3",
    "report_sha256": "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b1a0f9e8d"
  },
  "approval": { "pr": 999 },
  "artifact_sha256": "3f9a1c0b7d2e…(64 hex)"
}
```

For a course with `interest_overlap` 0.5, `fills_requirement` 1, `level_match` 0:
the score is sigmoid(−1.2 + 0.9 + 0.9 + 0) ≈ 0.646. Shown reasons: "matches
interest" (contribution 0.9 ≥ 0.2) and "counts toward requirement" (0.9 ≥ 0.1). Not
"matches level": its contribution is 0.

## Examples: rejected (synthetic)

Each one changes the valid example as shown.

| Change | Rejected by | Why |
| --- | --- | --- |
| `"expires_at": "2027-05-01T12:00:00Z"` | Rule 3 | More than 30 days after the snapshot; a redeploy or edit can't extend expiry |
| Served on 2027-04-02 | Rule 3 | Expired |
| `"tag_version": "tags_v1"` while the server serves `tags_v2` | Rule 4 | Incompatible: trained on other tags |
| `"vector_version": "vectors_v2…"` while similarity is off | Rule 4 | Incompatible |
| Features in the order `fills_requirement, interest_overlap, level_match` | Rule 5 | Order differs from `features_v1` |
| `{ "id": "professor_rating" }` added | Rule 5 | Not a `features_v1` feature (and no rating data exists) |
| `"coefficients": [1.8, "NaN", 0.3]` | Rule 5 | Not finite |
| `{ "feature": "level_match", "reason_id": "great_professor" }` | Rule 6 | Unknown reason id |
| `"min_contribution": 0` | Rule 6 | A reason needs a positive contribution |
| `"model_version": "model_logistic_latest"` | Rule 2 | Not immutable, not tied to the file's hash |
| `"text": "You'll love this course!"` added to a reason | Rule 1 | Unknown field: models never write reason text |

## Open for later

- Where artifacts are stored and how the server loads them (a committed file, object
  storage, or a build step). Decided with the serving implementation.
- Reason ids are the server's; a small list for them is part of the serving work.
