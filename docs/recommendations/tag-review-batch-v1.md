# Starter course-interest tag review

[`tag-review-batch-v1.json`](../../data/recommendations/tag-review-batch-v1.json)
contains 63 model-assisted proposals for 62 catalog courses from 2026–2027.
Each includes an exact excerpt of the committed catalog description; look up
the matching `id` in `data/catalog/courses.csv` for the full description and
source URL. The accompanying test checks IDs, catalog year, interest IDs,
duplicate pairs and evidence excerpts against that file.

**Status: pending human review.** These are proposals, not `tags_v1` records,
not `description_reviewed` tags, and not input to the scorer. No human
reviewer has approved them. They are a small, nonrepresentative starter batch;
do not infer catalog-wide coverage or recommendation quality from it.

For each proposal, a human reviewer should inspect the full description and
source, accept, revise or reject the proposed interest, and record their name
and review decision. Once the team agrees on a dataset and version, accepted
records can be converted to the documented tag contract with the catalog's
display course code (e.g. `CAP 4621`), `description_reviewed`, the reviewer,
the agreed tag version, and `interests_v1`. Validate the converted records and
check current catalog evidence before use. A changed description requires a
new review. Do not invent reviewer identities or treat this batch as complete.

`lib/engines/recommendations/tag-review.ts` provides a local preparation helper:
it accepts an explicit reviewer decision and the description fingerprint the
reviewer checked, verifies the course, evidence, catalog year and official host,
then returns a scorer-compatible tag and its review evidence. It writes nothing
and cannot authenticate a reviewer or prove a review happened. The team still
needs an agreed review process and storage format; do not treat a supplied name
alone as approval.

## Batch 2

[`tag-review-batch-v2.json`](../../data/recommendations/tag-review-batch-v2.json)
adds 50 model-assisted proposals for 47 courses (levels 1000-4000), each for an
interest the course's subject default does not give: mostly AI, data and
programming courses taught outside those subjects. **Status: pending human
review**, under the same rules as batch 1. They were picked by searching
descriptions for obvious terms, so they are not a sample and say nothing about
how often subject defaults miss. Neither batch proposes removing a default tag,
which a review should also consider.

Once reviewed tags exist, the loader (`lib/engines/recommendations/course-tags.ts`)
needs to put them over the subject defaults, one tag per course and interest,
under a new tag version. That is also what switches Q2 on.

## Review decisions (tags_v2)

On 2026-11-30 the #11 owner (`fanggs`) delegated the review of both batches (113
proposals) to an AI model (Claude) and approved its decisions. **This is an AI
review, not a human review**, and is labelled that way in every file:
`review_method: "ai_review_delegated"`, reviewer "Claude (AI review), approved by fanggs".

| | Count |
| --- | --- |
| Accepted | 110 |
| Revised | 1: SPM 3703 Programming → AI & Data Science (R is the tool; the topic is sport analytics) |
| Rejected | 2: ESI 4610 and GLY 4870 as Programming (Python is only named as the tool; AI & Data covers them) |
| Tags produced | 111 |

- Decisions, each with a reason: [`tag-review-decisions-v1.json`](../../data/recommendations/tag-review-decisions-v1.json)
- Built tags: [`course-tags-reviewed-v2.json`](../../data/recommendations/course-tags-reviewed-v2.json),
  from `node scripts/build-reviewed-tags.ts` (`--check` fails if stale). The script refuses
  a decision whose catalog description, catalog year or evidence no longer matches what
  was reviewed, and the tests run every tag through `prepareReviewedTag`.
- `lib/engines/recommendations/course-tags.ts` puts them over the subject defaults as
  `tags_v2`. A reviewed tag replaces the default for the same interest or adds a
  missing one. This switches Q2 on for those courses.

Noted during the review, not changed (subject defaults that look wrong): MET courses
default to Society & Social Sciences (meteorology), LIT 2000 to History, SDS 3482 to
Education, IDS 1703 to Biology. The batches still propose no removals.

The proposal files themselves stay `pending_human_review`: they are the unchanged
input, and the decisions file is the review. Anyone on the team can overrule a
decision by editing the decisions file and rebuilding.
