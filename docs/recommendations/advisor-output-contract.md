# Recommendation output for the advisor — issue 11 / issue 51

Local implementation reconciled with main `4302aa2`, December 1, 2026. This records the implemented consumer contract; it is ready for Alan/backend review and has not been posted as an approval on GitHub.

## One ranking service

The advisor's `get_recommendations` calls `recommendationsResponse(userId)`, the same service used by `GET /api/recommendations`. It does not rerank, reinterpret eligibility, save survey answers, dismiss courses or add them to a plan. The user id comes from the existing authenticated advisor route, not model arguments. Academic filtering remains in the shared engine.

The existing result is sufficient for the advisor's read-only fact selection with the following additive fields now projected directly from the scorer:

| API value | Advisor use |
| --- | --- |
| `rank`, `courseCode`, `title` | Preserve the returned order and course identity; at most the first five results are offered. |
| `score`, `adjustedScore` | Show the scorer's actual values, never probabilities or a newly computed score. |
| `components` | Weighted contributions from `row.components`, before normalization. Their sum need not equal `score`; they are not the unweighted `capture.features`. Optional for older consumers and fixtures. |
| `diversityPenalty` | Exact deduction from the scorer. `adjustedScore` remains the scorer's rounded result. Optional for older consumers and fixtures. |
| `reasons`, `slot`, `evidence`, `offering` | Preserve conditional eligibility, unknown requirement flags and historical offering. No seat/registration guarantee. Display labels replace interest IDs without changing the meaning. |
| `targetTerm`, `versions` | Keep target term, scoring, survey-schema, interest-list, tag, vector, engine, contract, catalog, data and record versions. Schema versions do not identify a particular survey submission. |
| `requestId`, `rank`, `capture` | Existing recommendation-card event capture. Student preferences/capture objects and request IDs are excluded from the model prompt. |

## Persistence and freshness

The existing feedback endpoint accepts `scoringVersion`, `surveyVersion`, `interestListVersion`, position and context. The existing frontend event builder remains responsible for its card-impression and feedback requests; this patch does not replace it.

Advisor recommendation facts are bracketed by academic/profile/catalog evidence plus hashes of the newest survey submission and persisted dismissal set. If evidence changes or cannot be read, the answer is refreshed through a checked fallback or withheld. These checks are not a transaction and depend on backend version discipline.

This read-only advisor tool does not log impressions for recommendations quoted in chat. If advisor exposure is to become training data, agree an explicit consumer/context contract and log only the courses actually displayed, after successful answer persistence/display. Do not log every candidate the model saw as an impression.

## Remaining acceptance

- Alan reviews input/scoring semantics and this consumer mapping; Shaun reviews academic flags/repeatability.
- Live signed-in advisor/recommendation checks require the approved development configuration.
- An elective-slot request variant is not added here; the shared endpoint remains discovery for its target term.
- The model lifecycle agreement is merged in #76. Artifact validation, serving controls, holdback, signed version/cohort propagation and the additive migration are implemented in this PR. Backend rollout, training-writer interoperability/export integration and promotion remain pending; see `docs/ml/model-serving.md`. No learned model has been promoted by this change.
- Publishing the patch, posting the contract confirmation and obtaining owner approval remain separate from local implementation.
