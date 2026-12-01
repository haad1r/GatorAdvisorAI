# Recommendation evaluation design

ML evaluation contract for [issue #11](https://github.com/haad1r/GatorAdvisorAI/issues/11) (explainable course recommendations). Product survey and interest definitions live in [`docs/recommendations/`](../recommendations/) (`survey_v1`, `interests_v1`) once merged—this document does not duplicate them.

**Owners:** Ryan — evaluation design, checkpoint reviews, real-data quality recommendation; Alan — deterministic scorer, features, offline pipeline; Sid — API and advisor-facing explanations; Haadi — experiment runner per agreed spec (#11 step 13).

While Ryan is unavailable, the team lead (`haad1r`) does the model reviews and records the
gate decision (decided 2026-11-30).

**Made by the team lead's delegate on 2026-11-30 in Ryan's absence; open to
Ryan's revision.** Ryan has not reviewed or approved them. This covers every
definition and number added below on that date; the original design is Ryan's.

**Status:** Deterministic baseline is the production default until a learned model passes the [data sufficiency gate](./data-sufficiency.md) and promotion review. Synthetic runs validate pipeline mechanics only; they are not evidence of recommendation quality.

---

## Baseline (must beat)

The **baseline** is the **deterministic ranker** described in issue #11 step 5 and implemented from:

- Survey answers (`survey_v1`) — see recommendation docs for Q1–Q6 semantics, hard vs preference, and skip behavior.
- Course interest tags (`interests_v1`, `tags_v*`) with provenance (`subject_default` vs `description_reviewed`).
- Academic engine outputs when available (TEAM-02): eligibility filtering before rank, major-to-subject for Q3, requirement-slot progress for Q5.

The formula in code is [scoring-baseline.md](../recommendations/scoring-baseline.md) (`scoring.ts`), a **weighted combination** of:

| Component | Source | Notes |
|-----------|--------|--------|
| Interest match | Q1 + course tags | Normalized overlap score per survey spec; skipped Q1 → component omitted, not zero |
| Avoid topics | Q2 | A penalty on `description_reviewed` tags only; **never a filter** (`survey_v1`) |
| Major scope | Q3 | Requires major + major-to-subject map (TEAM-02) |
| Course level | Q4 | From catalog course number |
| Requirement progress | Q5 | TEAM-02 requirement-slot data |
| Exploration diversity | Q6 | Measurable via interest spread in top-*k* (define in eval reports) |

**Weights and tie-breaking** are versioned (`scoring_v9` from subject tags, `scoring_v10` when model similarity refines them); a change that can move a ranking bumps the version, which is logged with impressions. The current review of them is in [scoring-baseline.md section 6](../recommendations/scoring-baseline.md#6-review-of-weights-and-ranking-behaviour).

Any **learned model** is compared against this baseline on the **same** held-out examples and metrics below—not against an ad hoc or implicit ranker.

---

## Labels and training data (for offline / learned models)

When event persistence exists (TEAM-01):

| Event | Use |
|-------|-----|
| `shown` (course, position, request/scoring versions) | Exposure logging; position-aware metrics |
| `added_to_plan` (the selection event) | Positive |
| `liked` | Positive |
| `disliked` | Negative; the course may still be recommended |
| `not_interested` | Negative; suppressed until a later like or add-to-plan |

**Labels** are binary, from the table above. The latest feedback on a shown course wins; opposite feedback at one instant gives no label; silence is unlabeled, never negative. There is no "open detail" event and none is planned. Do not train on ineligible courses that should have been filtered pre-rank.

---

## Metrics

Report a **small fixed set** each run; add exploratory metrics in an appendix, not as go/no-go unless agreed.

### Pre-rank / safety (gate before ranking quality)

- **Eligibility precision:** share of top-*k* results that are eligible now (per engine rules).
- **Hard constraint violations:** must be **zero** for eligibility, completed and dismissed courses. Q2 is not one: track the share of results with a reviewed lower-interest tag.
- **Explanation alignment:** each displayed reason must map to inputs used in the score for that course (#11 acceptance).

### Ranking (offline, held-out)

**Primary (the only go/no-go number):** NDCG@5 over each request's labeled items, only for requests with both a positive and a negative label, averaged per held-out student and then over students, with a 95% bootstrap interval that resamples students. The rest are reported, not gating.

- **NDCG@k** (e.g. *k* = 5, 10) on labeled pairs from feedback.
- **MRR** or hit-rate@*k* for “any positive in top-*k*” if labels are sparse.
- **Coverage:** fraction of catalog (or candidate pool) appearing in recommendations across a eval user set.
- **Diversity (exploring users):** e.g. entropy of interest IDs in top-*k* when Q6 = exploring; compare to settled profiles.

### Cold start

- Users with **no survey** and **no behavioral history** must still receive a useful top-*k*: a full list, a requirement course in it whenever the pool has one, and nothing ineligible or dismissed. There is no popularity fallback.

### Comparison reports (Haadi / Alan)

Each report records: `dataset_version`, `scoring_version`, `survey_version`, `interest_list_version`, `tag_version`, split definition, metric table, and **failure examples** (courses ranked too high/low with reasons). A report kept after review holds nothing about one student: failure examples are per course and listed only when they come from at least 5 students; per-request examples stay in the working report, deleted with the export ([model-lifecycle.md](model-lifecycle.md#training-data-deletion)). Evaluation applies the arranged-course rule to each ranker's order before taking the top results, as serving does. Training and evaluation data leave out every exposure served by a learned model (`model` not null).

---

## Data splits

- **No random row splits** on impressions alone.
- Use **user-level** holdout: some students entirely in test.
- Hold out one fifth of students (`sha256(pseudonym) mod 5 == 0`, one export salt throughout). Train on the others' feedback before cutoff *T*; evaluate held-out students' requests at or after *T*.
- *T* is the first 00:00 UTC after two thirds of the impression span, recorded in the gate decision before the comparison.
- **Exposure bias:** report the positive rate by served position and state that nothing is corrected (no IPS). Only shown courses are stored, so a model is judged at re-ordering them.

---

## Candidate model

One candidate, `candidate_logistic_v1`: L2 logistic regression on standardized `interest_overlap`, `fills_requirement` and `level_match`. A dataset is either `features_v1` (`interest_overlap` is the share of picked tags) or `features_v3` (that share blended with model similarity, [on by default](../recommendations/scoring-baseline.md#model-based-interest-matching-scoring_v10-on-by-default); `features_v2`, similarity alone, is the earlier form), never both: requests with picked interests of both kinds make the run not evaluable. Requests with no picks fit either. Anything richer waits until a comparison shows the data can support it.

---

## Synthetic vs real data

| Data | Allowed use |
|------|-------------|
| Synthetic fixtures | Pipeline smoke tests, schema checks, runner correctness |
| Synthetic metrics in stakeholder updates | **Not allowed** as quality evidence |
| Real export (TEAM-01) after [data gate](./data-sufficiency.md) | Model comparison and deployment recommendation |

---

## Checkpoints (Ryan review)

1. **Design checkpoint (before heavy pipeline investment):** baseline formula/weights draft, label definition, metric list, split plan—aligned with `survey_v1` / `interests_v1`.
2. **Pipeline checkpoint:** Alan’s reproducible offline artifact (versioned dataset build, features, config, baseline metrics on synthetic **smoke** set only).
3. **Real-data checkpoint (after data gate):** one comparison baseline vs one candidate model; Ryan documents **deploy / do not deploy** with evidence.

Learned-model **promotion** on the advisor (#10) is a separate review; recommendation serving promotion follows thresholds agreed with Sid (see data sufficiency doc).

---

## Go / no-go for a learned model

Promotion requires **all** of the following. The runner checks the first group (`promotion` in `ml/eval_config.json`); it never decides.

- Data gate **passed** (see [data-sufficiency.md](./data-sufficiency.md)).
- At least 20 held-out students and 50 requests in the primary metric.
- Primary lift over the baseline of at least **0.05**, with the whole 95% interval above zero.
- No hard-constraint violations; eligibility precision@5 and @10 not lower than the baseline.
- At no-survey, no-history requests, a requirement course reaches the top *k* at least as often as with the baseline. Not measured counts as not met.
- Every shown reason matches an input of the score. `candidate_logistic_v1` emits no reasons, so **it cannot be served as it is**.

And, checked by people:

- Failure modes documented (cold start, sparse tags, Q2 having no reviewed tags).
- Rollback path: serve the deterministic `scoring_v*` baseline (Sid), with the switch, fallback and switch-off rules in [model-lifecycle.md](model-lifecycle.md#serving-fallback-and-version-propagation).
- A valid, compatible, unexpired artifact ([model-artifact.md](model-artifact.md)).
- The model review. Who gives it while Ryan is unavailable is for the team lead to decide.

A small pilot will probably not reach 20 held-out students. That outcome is "keep the baseline", not a reason to lower the bar after seeing results.

---

## References

- GitHub [#11](https://github.com/haad1r/GatorAdvisorAI/issues/11) — recommendations
- GitHub [#10](https://github.com/haad1r/GatorAdvisorAI/issues/10) — advisor (learned-model promotion review)
- GitHub [#7](https://github.com/haad1r/GatorAdvisorAI/issues/7) — waits on data-sufficiency gate for learned-model review
