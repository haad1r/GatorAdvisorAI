# Data sufficiency gate (real-data ML)

Defines when the team may treat **real user feedback** as sufficient for offline training comparison and for Ryan’s **model-quality recommendation** ([#11](https://github.com/haad1r/GatorAdvisorAI/issues/11) step 11). Also unblocks [#7](https://github.com/haad1r/GatorAdvisorAI/issues/7) “learned-model review” and Haadi’s experiment runner ([#11](https://github.com/haad1r/GatorAdvisorAI/issues/11) step 13) for **real-data** runs.

Until this gate passes, production serves the **deterministic baseline** only; synthetic experiments may run for plumbing only (see [evaluation-design.md](./evaluation-design.md)).

**Made by the team lead's delegate on 2026-11-30 in Ryan's absence; open to
Ryan's revision.** Ryan has not reviewed or approved them. This covers the numbers, the decision
block and the export schema version below.

**Gate owner:** Ryan documents criteria and records pass/fail. **Export owner:** Maria (TEAM-01 event export and development access).

---

## Prerequisites (access, not sufficiency)

All must be true before counting data toward the gate:

- [ ] TEAM-01 **event export** API or batch export documented with schema version (`events_export_v1`, `scripts/export-events.mjs`).
- [ ] Export includes: impressions (position, scoring/survey versions), feedback types (like, dislike, not-interested), selections (`added_to_plan`), and account deletion behavior verified.
- [ ] Development/staging access for Ryan and Haadi to run holdout eval **without** production PII in notebooks/repos.
- [ ] Alan’s offline pipeline can ingest the export format (`dataset_version` pinned).

Missing prerequisites → status **BLOCKED (access)**, not “insufficient data yet.”

---

## Sufficiency criteria

These allow a comparison to **run**. Promoting a model needs more
([evaluation-design.md](./evaluation-design.md#go--no-go-for-a-learned-model)).
Record the actual numbers in the gate decision.

| Dimension | Minimum |
|-----------|---------|
| Calendar span of impressions | 14 days |
| Users with at least 1 impression | 50 |
| Users with at least 1 label (like, dislike, not-interested, add to plan) | 30 |
| Impressions per scoring version | No target: the comparison replays one scorer. Report the counts |
| Tag coverage | No target: Q2 never filters. With no `description_reviewed` tags, say the comparison tells nothing about Q2 |

While a dataset is collected, leave `RECOMMENDATIONS_SEMANTIC_INTERESTS` in one
position and do not rebuild the course vectors. Changing the switch midway mixes
`features_v1` and `features_v3`, which the runner refuses. The switch is on by
default; data captured before that default changed is `features_v1`.

**Empty or synthetic-only event tables do not satisfy the gate.**

---

## Quality checks

Before **PASS**, confirm:

- [ ] **Idempotency:** repeated feedback does not duplicate training rows (per #11).
- [ ] **Deletion:** exported data respects account deletion within the 30 days in [model-lifecycle.md](model-lifecycle.md#training-data-deletion) (each run exports again; a served model expires 30 days after its snapshot).
- [ ] **Version fields:** `survey_version`, `interest_list_version`, `scoring_version` present on impressions where required.
- [ ] **No training on ineligible:** candidate pool in export matches pre-rank filters, or eval script re-applies engine rules.
- [ ] **Label integrity:** not-interested and dismissals reflected in labels used for ranking eval; the latest feedback is the label.

Failures → **FAIL** with remediation owner (usually Maria or Alan).

---

## Gate decision

Publish one short decision per attempt (issue comment or PR to this file):

```text
Gate decision: PASS | FAIL | BLOCKED (access)
Date:
Export schema version:
Dataset version:
Cutoff:
Events SHA-256:
Ryan:
Notes:
```

Add `Inputs SHA-256:` when an `--inputs` file is used. The runner prints both
hashes in a run without a decision, and refuses a decision for other files,
another cutoff or another export schema. Keep the export and its salt until the
comparison is reviewed, then delete the export and any student-level file built
from it. Keep the aggregate report, configuration and hashes
([model-lifecycle.md](model-lifecycle.md#training-data-deletion)).

The `Ryan:` line names who decided. While Ryan is unavailable, who may record a
decision is for the team lead to say; this document appoints nobody.

**Decided by the team lead on 2026-11-30:** while Ryan is unavailable, the team lead
(`haad1r`) records the gate decision and does the model review. Name `haad1r` on the
`Ryan:` line.

- **PASS:** Haadi may run real-data baseline vs candidate comparison; Ryan schedules real-data checkpoint per evaluation-design.md.
- **FAIL:** Document what is missing; deterministic baseline remains; do not cite partial real-data metrics as quality proof.
- **BLOCKED (access):** resolve with Maria before re-evaluating counts.

---

## After PASS (out of scope for gate doc)

- Ryan: one real-data comparison and written **deploy / do not deploy** recommendation.
- Sid: serving and model version only if promoted ([model-lifecycle.md](model-lifecycle.md), [model-artifact.md](model-artifact.md)).
- Manual retraining and expiry are in [model-lifecycle.md](model-lifecycle.md#retraining); scheduled retraining and production ML infra remain future scope unless explicitly opened.

---

## References

- [evaluation-design.md](./evaluation-design.md) — metrics, splits, checkpoints
- [`docs/recommendations/`](../recommendations/) — survey and interest versions (when merged)
