# Recommendation output for the advisor — issue 11 / issue 51

Implementation reconciled with main `ddfd925`, December 1, 2026. This records the implemented consumer contract; it is ready for Alan/backend review and has not been posted as an approval on GitHub.

## One ranking service

The advisor's `get_recommendations` calls `recommendationsResponse(userId)`, the same service used by `GET /api/recommendations`. It does not rerank, reinterpret eligibility, save survey answers, dismiss courses or add them to a plan. The user id comes from the existing authenticated advisor route, not model arguments. Academic filtering remains in the shared engine.

The existing result is sufficient for the advisor's read-only fact selection with the following additive fields now projected directly from the scorer:

| API value | Advisor use |
| --- | --- |
| `rank`, `courseCode`, `title` | Preserve the returned order and course identity; at most the first five results are offered. |
| `score`, `adjustedScore` | Show the scorer's actual values, never probabilities or a newly computed score. |
| `components` | Weighted contributions from `row.components`, before normalization. Their sum need not equal `score`; they are not the unweighted `capture.features`. Optional for older consumers and fixtures. |
| `diversityPenalty` | Exact deduction from the scorer. `adjustedScore` remains the scorer's rounded result. Optional for older consumers and fixtures. |
| `reasonSource` | `model` means supported ranking reasons; `course_facts` means checked engine facts that do not explain model rank. Missing retains baseline/older-response behavior. Preserve this label in chat. |
| `reasons`, `slot`, `evidence`, `offering` | Preserve conditional eligibility, unknown requirement flags and historical offering. No seat/registration guarantee. Display labels replace interest IDs without changing the meaning. |
| `targetTerm`, `versions` | Keep target term, scoring, survey-schema, interest-list, tag, vector, engine, contract, catalog, data and record versions. Schema versions do not identify a particular survey submission. |
| `requestId`, `rank`, `capture` | Existing recommendation-card event capture. Student preferences/capture objects and request IDs are excluded from the model prompt. |

## Persistence and freshness

The existing feedback endpoint accepts `scoringVersion`, `surveyVersion`, `interestListVersion`, position and context. The existing frontend event builder remains responsible for its card-impression and feedback requests; this patch does not replace it.

Advisor recommendation facts are bracketed by academic/profile/catalog evidence plus hashes of the newest survey submission and persisted dismissal set. If evidence changes or cannot be read, the answer is refreshed through a checked fallback or withheld. These checks are not a transaction and depend on backend version discipline.

This read-only advisor tool does not log impressions for recommendations quoted in chat. If advisor exposure is to become training data, agree an explicit consumer/context contract and log only the courses actually displayed, after successful answer persistence/display. Do not log every candidate the model saw as an impression.

## Remaining acceptance

- Alan confirmed this consumer mapping, including `reasonSource`, in his APPROVED review of #89. The review was AI-assisted at Alan's request and approved by Alan, not a human line-by-line review. Shaun confirmed the current filtering/flag/unknown semantics in the owner handoff, with repeatable-credit and minimum-grade retake gaps below.
- The signed-in development journey with Gemini disabled is recorded in #81. Deployed-domain and real-Gemini acceptance remain open; this checkout has no local live configuration.
- An elective-slot request variant is not added here; the shared endpoint remains discovery for its target term.
- The model lifecycle agreement is merged in #76. Artifact validation, serving controls, holdback, signed version/cohort propagation and the additive migration are implemented in this PR. The migration/catalog rollout is recorded in #80; writer/export interoperability is merged in #86. Deployed acceptance, real-data evaluation and promotion remain pending; see `docs/ml/model-serving.md`. No learned model has been promoted by this change.
- #79 is merged; Alan's consumer-contract approval is recorded in #89. Shaun's review is recorded below; the identified academic gaps are not resolved by that review.


## Shaun's academic handoff: confirmed behavior and unresolved gaps

Shaun's supplied review confirms candidate-only scoring, exclusion of
`needs_check`, version consistency, audit-backed flags, major-section semantics,
and unknown-to-null scoring. Prose-only requirements remain caveats. W/E attempts
can be recommended again if prerequisites and offering checks permit them;
completed passing, in-progress and exam-credit holdings remain excluded, and
missing grades are not silently treated as passed.

Known gaps remain **open**, not accepted as complete academic behavior:

1. **Repeatable credit:** the catalog has no typed repeatability/credit-cap/topic
   contract. A prior pass excludes courses Shaun identified as repeatable
   (PSY4930, PSY4905, PSY4911, IDS4930). Do not hardcode these names as bypasses:
   repeat limits, topic distinctions and requirement counting need the engine
   owner's versioned data/contract and tests first.
2. **Minimum-grade retakes:** a D is treated as passed when the relevant minimum
   grade is absent. That can suppress a needed retake. The engine/data owner must
   supply the missing requirement/prerequisite minima and decide how filtering
   distinguishes earned credit from satisfaction of an open graded requirement.
   The recommender must not globally redefine D as failure.
3. **Regression coverage:** `synthetic-pipeline.test.ts` now exercises W/E retakes
   through the shared live pipeline, checks their still-open flags and eligibility
   evidence, and checks passed/in-progress/missing-grade exclusions. It also
   characterizes the currently blocked repeatable case. That last check records
   the gap; it does not assert that excluding a repeatable course is correct.

Next engine handoff: versioned repeatability metadata and repeat-counting rules,
reviewed grade minima and retake candidate semantics, plus owner tests for each.
After that, Sid can verify the shared pipeline and API end to end without a
parallel eligibility implementation. This handoff does not establish live or
real-model acceptance.
