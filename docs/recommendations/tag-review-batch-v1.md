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
