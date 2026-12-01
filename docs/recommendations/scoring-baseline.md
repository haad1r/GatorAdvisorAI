# GatorAdvisor scoring baseline: scoring_v11 and scoring_v12 (preliminary)

Issue #11, step 5. Follows [survey.md](survey.md) (`survey_v1`) and
[interest-list.md](interest-list.md) (`interests_v1`).

**Status: preliminary.** The code is `lib/engines/recommendations/scoring.ts`, with
checks in `scoring.check.ts` and `scoring.test.ts`. It is served by
`GET /api/recommendations` (see [Live service](#live-service)). The weights are
unvalidated: the checks establish behavior, not recommendation quality.

The ranking loop tracks diversity overlaps incrementally and selects by a scan.
It remains quadratic in pool size; full-catalog latency has not been measured.

Run the checks from the repo root:

```bash
node lib/engines/recommendations/scoring.check.ts
```

## 1. Pipeline

```
all courses
  -> HARD FILTERS (not part of scoring, done by other services):
       academic eligibility, already completed, explicitly dismissed
  -> SCORE the remaining courses, all against the same components
  -> SORT by score, break ties by course code
  -> if exploring or Q1 skipped: spread the list across interests
  -> RETURN ranked list with components and reasons
```

All six survey answers are preferences. None removes a course.

## 2. The score

| Version | Interest matching |
|---|---|
| `scoring_v12` | Subject tags, refined by [model similarity](#model-based-interest-matching-scoring_v10-on-by-default). What is served by default when the student picked interests |
| `scoring_v11` | Subject tags alone: no picks, the switch off, or no usable vectors |

`scoring_v11` and `scoring_v12` score exactly like `scoring_v9` and `scoring_v10`;
the only change is the order of [individually arranged courses](#individually-arranged-courses-scoring_v11-and-scoring_v12).
Where this document says v9 or v10 about scores, the same holds for v11 or v12.

Earlier versions, which stored events may name: `scoring_v7` (tags) and
`scoring_v8` (blend) had a diversity step of 0.1; `scoring_v4` and `scoring_v6`
also had [other weights](#6-review-of-weights-and-ranking-behaviour);
`scoring_v2` (tags), `scoring_v3` and `scoring_v5` (similarity alone) are older.

```
score = ( w_interest*interest + w_req*req + w_major*major + w_level*level )
        / (sum of the weights of the components that apply to this list)
```

A component **applies to a list** when the answers call for it and at least one
candidate has the data:

| Component | Applies when |
|---|---|
| `interest` | Q1 is answered |
| `req` | some candidate has a known requirement flag (not so without a declared major) |
| `major` | Q3 is `inside_major` or `outside_major`, and some candidate has a known major flag |
| `level` | Q4 is `intro` or `advanced` |

A component that does not apply is dropped for every course and the remaining
weights are rescaled. A course with no evidence for a component that applies (no
tags, or an unknown flag) earns nothing for it and gets no reason for it, so
knowing less about a course never raises its score. (With similarity on, a course
the vector artifact lacks keeps its tags and earns nothing for similarity.) Unknown still differs from
"no": it is never treated as an `outside_major` match, and the engine's
`yes`/`no`/`unknown` stays `true`/`false`/`null`. When nothing applies and
nothing is deducted, the score is 0.

| Component | Survey question | Value |
|---|---|---|
| `interest` | Q1 `interests`, Q2 `lower_interest_topics` | share of the course's tags the student picked (in `scoring_v10`, 0.85 of that share plus 0.15 of the similarity), minus the share marked "less". Can be negative. |
| `req` | Q5 `requirement_progress`, slot data | 1 if the course fills any open requirement slot, else 0 |
| `major` | Q3 `major_scope`, slot data | `inside_major`: 1 if it fills a major slot. `outside_major`: the reverse. `mix` or hidden: skipped. |
| `level` | Q4 `course_level` | 1 if it matches intro/advanced, else 0. `no_preference`: skipped. |

**Weights (configurable, versioned; the team lead's decision, not validated)**

| Case | interest | req | major | level |
|---|---|---|---|---|
| Default | 0.17 | 0.50 | 0.25 | 0.08 |
| Q5 = yes, or Q1 skipped | 0.12 | 0.60 | 0.20 | 0.08 |

## 3. Decisions made (and why)

- **Q2 counts only `description_reviewed` tags.** Subject-level tags are too
  broad for a negative signal (matches the merged survey).
- **Q2 is not clamped at 0.** Otherwise "interest you less" would do nothing to a
  course with no Q1 match.
- **Q1 skipped, Q2 filled:** Q2 still applies as a penalty, and the student gets
  the cold-start fallback. Ignoring a filled answer would break the rule that
  every question must change a result. It is a deduction only: courses without a
  matching description-reviewed tag score exactly as they would without Q2. If no
  other component applies, the deducted share is the whole (negative) score.
- **Cold-start fallback (Q1 skipped):** requirement-filling courses first, then
  the list is spread across interests. Avoids an alphabetical list. The first
  course is always a requirement-filling one when the pool has one; further down,
  spreading can lift other courses above later requirement courses (accepted).
- **Spreading:** each already-chosen course sharing a tag lowers the next by 0.03.
- **Course with no tags:** no interest evidence, so with Q1 answered it ties
  with a tagged course that matches nothing.
- **Duplicate course-interest tags:** rejected before scoring; description
  review overrides the subject default rather than adding a second copy.
- **Tie-break:** course code, so the order never reshuffles. Kept: no data says
  which of two courses with identical evidence is better, and the page says that
  ties are listed by course code.
- **Q1 and Q2 overlap is rejected** before scoring.

## 4. Test run (synthetic)

| Student | Result |
|---|---|
| A: wants requirements, inside major | STA 3100 first, 0.86 = 0.12x0.5 + 0.60x1 + 0.20x1 + 0.08x0 |
| B: likes psychology, less interested in environment | STA 3100, a requirement course, first (0.746). ANT 2402 (0.619) gets "Lowered: tagged environment_agriculture (description_reviewed)". CLP 3144, the interest match that fills nothing, scores 0.254. |
| C: skipped everything | Requirement-filling courses first, then spread by interest |
| D: skipped Q1, filled Q2 only | ANT 2402 (0.9) ranks below STA 3100 (1.0), a requirement course with no lowered tag |

The script's eight checks pass, including determinism, Q2 lowering a score when
Q1 is skipped, subject-default tags never lowering a score, untagged courses,
and Q1/Q2 overlap being rejected.

## 5. Output contract (per course)

```json
{ "rank": 1, "code": "STA 3100", "score": 0.86,
  "components": { "interest": 0.06, "req": 0.6, "major": 0.2, "level": 0 },
  "reasons": ["Matches your interest in ai_data", "Counts toward a requirement", "Counts toward your major"],
  "diversity_penalty": 0, "adjusted_score": 0.86,
  "scoring_version": "scoring_v9" }
```

`score` remains the normalized base score. `diversity_penalty` is the adjustment
at the moment this course is selected, and `adjusted_score` is the base score
minus that penalty. A nonzero penalty also adds a reason. Adjusted scores are
selection-time values: penalties for remaining courses can grow on later picks.
Components are weighted contributions before normalization. Version 2 changes
the explanation contract and corrects Q2-only missing-evidence normalization;
the scoring weights and diversity ranking algorithm are unchanged. It
also adds reasons for matching level and outside-major preferences. Version 3
added model similarity. Versions 4 and 5 change which weights a score is divided
by (section 2), without and with similarity; weights, reasons and the output
shape are unchanged. Version 6 replaces version 5: tags decide and similarity
refines, so a list matched by the model keeps the tag reasons and adds "Small
boost from a model-based match (not reviewed) to your interest in ...". Versions
7 and 8 are versions 4 and 6 with the weights above; 9 and 10 are 7 and 8 with a
diversity step of 0.03. Sid must review the contract before it is exposed through
the advisor API.

Every reason corresponds to a component or adjustment used in ranking. Impressions should
log `scoring_version`, `survey_version`, and `interest_list_version`.

## Model-based interest matching (scoring_v10, on by default)

**Switched on by the team lead's instruction, with no person having reviewed the
matches.** `RECOMMENDATIONS_SEMANTIC_INTERESTS` unset, empty or `true` is on;
anything else (use `false`) turns it off. With it on, picked interests, and a
vector artifact that matches today's catalog and queries, the positive part of
the interest component is

```
0.85 * (share of the course's tags the student picked) + 0.15 * similarity
```

- **Tags decide.** A course with a matching tag (up to five tags) beats any
  course without one on this component, whatever the model says. Similarity
  orders courses the tags tie: among the tagged, and among the untagged.
- **A small say.** At most 0.0255 of a score under the default weights (0.018 when
  requirements are weighted up), before rescaling, less than any other component's weight and less
  than one diversity step.
- **Never negative.** Q2 still needs a description-reviewed tag. A course the
  artifact lacks earns nothing for similarity, so missing data never helps.
- **Same as tags alone:** top-level weights, eligibility, spreading and tie-breaks.
- **Reasons:** the tag reason as before, plus "Small boost from a model-based
  match (not reviewed) to your interest in ..." when the similarity is above 0.
- **Versions:** such lists are `scoring_v10` with `features_v3`
  (`interest_overlap` is the blend above) and name the artifact in
  `versions.vectors`. Everything else is `scoring_v9` and `features_v1`,
  including every list for a student with no picks.
- **Fallback:** switch off, artifact missing, unreadable, partial, or built from
  another catalog or set of queries: subject tags alone.

**Similarity value:** each interest has a few short queries
([`interest-queries.ts`](../../lib/engines/recommendations/interest-queries.ts),
written from the subject appendix of [interest-list.md](interest-list.md) by an AI
assistant, not reviewed). For each query a cosine is calibrated against the whole
catalog: 0 at or below the 90th percentile, 1 for the closest course, linear
between. A course takes its best query, then its best picked interest.

**Model:** [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5)
(MIT, 384 dimensions), the ONNX copy `Xenova/bge-small-en-v1.5` at a pinned
revision, run on the builder's CPU. No key, no cost, nothing sent anywhere. As
the model asks, queries carry its query instruction and course texts
("title. description") carry none. The vectors are committed, so the app, CI and
deployment never load the model; its runtime (`@huggingface/transformers`, about
480 MB installed) lives in its own package, `tools/embed`, outside the app's
dependencies.

Build, measure and review it (from the repo root, Node 22.20 or newer):

```bash
npm ci --prefix tools/embed                      # once
node scripts/build-course-vectors.ts             # about a minute; first run downloads ~130 MB
node scripts/build-course-vectors.ts --check
node scripts/evaluate-course-vectors.ts
node scripts/review-course-vectors.ts --top 15
```

Commit the artifact. Rebuild it after a catalog refresh or a changed query (a
test fails until you do). Changing the model means changing `COURSE_MODEL` in
`lib/engines/recommendations/vectors.ts` and measuring again.

### What was measured

[`interest-judgements-v1.json`](../../data/recommendations/interest-judgements-v1.json)
holds 15 obviously relevant and 8 obviously irrelevant courses per interest. **An
AI assistant wrote it from course titles; no person has reviewed it.** It was
committed before the queries were tried. Means over the 22 interests, ranking the
whole catalog, ties averaged:

| Ordering | Relevant in top 20 | in top 100 | Median rank of a relevant course | Courses tied first |
|---|---|---|---|---|
| Subject tags alone (`scoring_v9`) | 0.12 | 0.54 | 223 | 217 |
| Similarity before: label query, 99th-percentile ceiling (`scoring_v5`) | 0.16 | 0.59 | 207 | 51 |
| Similarity now | 0.33 | 0.74 | 56 | 4 |
| Blend with the old similarity | 0.25 | 0.72 | 68 | 29 |
| **Blend now** (`scoring_v10`) | **0.35** | **0.78** | **45** | **3** |

No irrelevant course reached the top 100 under any of them, so those only guard
against gross failure. With 15 relevant courses an interest, and relevant pools of
hundreds, these numbers compare orderings; they are not precision or recall of the
catalog.

**How much to trust it.** The same set chose among seven ways of combining
queries and calibrating, and five small models (bge-base-en-v1.5,
snowflake-arctic-embed-s, e5-small-v2 and gte-small did not clearly beat
bge-small with several queries, so the model stayed). The gain is therefore
somewhat optimistic. Most relevant courses were picked from the interest's own
departments, which favours the tags. It says nothing about what students like.

**Still weak:** `languages_global` (about a quarter of its judged courses reach
the top 100) and `environment_agriculture` (under half). By similarity alone,
`animals_wildlife` and `writing_literature` did slightly worse than before.
`health_medicine` still puts a medical humanities course among the first, and
`history_culture_philosophy` leads with classics, modern Europe, modern
philosophy and religion; United States survey courses (AMH 2010 and 2020) moved
from about rank 400 by similarity to 48 and 11.

## Live service

`lib/server/recommendations.ts` serves `GET /api/recommendations` through
`pipeline.ts` with these weights, using the student's newest survey and the
`subject_default` tags with 111 `description_reviewed` tags on top (`tags_v2`,
see [tag-review-batch-v1.md](tag-review-batch-v1.md#review-decisions-tags_v2)).
Those tags were reviewed by AI at the #11 owner's request, not by a person.
Q2 lowers only courses with one of them. Nobody has reviewed recommendation quality.

A student with no survey gets requirement-filling courses first, then the 0.03
spreading step puts one course of each subject interest ahead of a second one.

## 6. Review of weights and ranking behaviour

### Weights set by the team lead (2026-11-30, `scoring_v7` and `scoring_v8`)

**The team lead's decision.** It replaces the "keep the weights" row below.
Requirements and the major now lead and interests follow; asking for requirement
progress, or picking no interest, never weighs requirements less than the default.

| Case | before (interest/req/major/level) | now |
|---|---|---|
| Default | 0.50/0.25/0.15/0.10 | 0.17/0.50/0.25/0.08 |
| Q5 = yes, or Q1 skipped | 0.35/0.40/0.15/0.10 | 0.12/0.60/0.20/0.08 |

Nothing else changed: components that don't apply still rescale, and
eligibility, Q2, the similarity blend, spreading and tie-breaks were left as they
were.
Not validated against student feedback.

Smaller effects: Q2 deducts less (its deduction uses the interest weight), and
the similarity refinement spans fewer rounded score values, so more courses tie
and are listed by course code.

### Diversity step lowered to 0.03 (2026-11-30, `scoring_v9` and `scoring_v10`)

**The team lead's decision.** With the weights above, a step of 0.1 was 39% to
83% of what a full tag match is worth, so an `exploring` list kept only two or
three matches and filled up with unrelated courses. At 0.03 it is 12% to 25%.

On the committed catalog with one fixture student, `exploring`, matches of the
picked interest in the top 20 (AI and data, health, history, finance):

| Surveys | step 0.1 | step 0.03 | `settled` (no spreading) |
|---|---|---|---|
| Interest only | 3, 3, 3, 3 | 7, 7, 8, 6 | 7, 17, 17, 12 |
| With major and level answered | 2, 2, 2, 2 | 3, 5, 6, 4 | 7, 14, 17, 12 |
| Also asking for requirement progress | 2, 2, 2, 2 | 2, 4, 4, 4 | 7, 14, 17, 12 |

Topics still spread: the interest-only lists show 11 to 15 subject tags at 0.03
(3 to 11 when `settled`). With three interests picked and nothing else answered,
18 of 20 are matches, shared 6/6/6 between them (5/7/6 when `settled`), so there
the step balances the picks rather than bringing in other subjects. A cold start
showed the same subjects as before. 0.05 kept about five matches, 0.02 came close
to `settled` for health, and a step scaled to the interest weight (0.15 of it)
behaved much like 0.03 while being harder to explain, so the fixed 0.03 was
chosen. Not validated against student feedback.

### Earlier review

**Made by the team lead's delegate on 2026-11-30 in Ryan's absence; open to
Ryan's revision.** Ryan has not reviewed these. They rest on code and synthetic
examples, not on student feedback.

| Question | Decision | Why |
|---|---|---|
| Weights 0.50/0.25/0.15/0.10 and 0.35/0.40/0.15/0.10 (since replaced, above) | Keep | No data favors other numbers; changing a guess for another guess gains nothing |
| Diversity step 0.1 (since lowered to 0.03, above) | Keep | Same |
| Cold-start fallback | Keep | A requirement course always leads; no popularity data exists to add |
| Untagged courses outranked tagged non-matches | Changed in `scoring_v4` and `scoring_v5` | Missing a tag was rewarded over a tag that doesn't match |
| Unknown requirement flags could score 1.0 | Changed in `scoring_v4` and `scoring_v5` | Not knowing outranked a matching course known to fill nothing; unknown must not read as good |
| Ties listed by course code | Keep | Deterministic and disclosed; any other signal would be an unvalidated preference |
| No level or popularity signal at cold start | Keep | There is no popularity data, and Q4 unanswered means no level preference |

Known costs of the change: unknown flags now tie with "no" (the card still says
unknown), and untagged courses (military science, program labels) sink to the
bottom for a student who picked interests unless they fill a requirement.

Checked on the committed catalog with two synthetic fixture students (002, 004)
and three surveys each, comparing the top 20 of `scoring_v2` and `scoring_v4`:
the only changes were untagged courses leaving the top 20 when interests were
picked. With no survey the two were identical. With similarity on (the committed
vector artifact, the same two students, three surveys with interests),
`scoring_v3` and `scoring_v5` gave the same top 20: every candidate had a vector
and a known requirement flag, so there was no missing evidence to treat
differently.

Found in the signed-in demo ([demo.md](../demo.md)) and visible in the same
check: individual study, practical work and co-op courses (for example CIS 4905,
CIS 4940, CIS 4949) could lead a list. They fill requirements and carry their
subject's default tag, so they tied with ordinary courses and won on course code.
Fixed in `scoring_v11` and `scoring_v12`, below.

### Individually arranged courses (scoring_v11 and scoring_v12)

Independent study, supervised research and theses, internships, practicums and
co-ops are listed **after every regular course**. Within each group the order is
unchanged (score, spreading, then course code). Their scores are not changed and
they are never hidden; their card gives the reason ("Listed after regular courses:
arranged individually with an instructor, placement or employer").

Why order instead of a score penalty: a student can't simply register for these, so
they shouldn't compete with regular courses at all, and a penalty would be one more
unvalidated number.

The catalog has no attribute for them, so `scripts/build-arranged-courses.ts` builds
`data/recommendations/arranged-courses-v1.json` (`arranged_v1`, 442 courses) from
the catalog with two rules:

1. **Title** names arranged work (for example "Individual Study", "Undergraduate
   Research", "Honors Thesis", "Internship", "Practicum", "Co-op").
2. **Course-number ending** used for arranged work at UF (x905, x906, x910–x918,
   x940–x949, x970, x971), only when the course also has variable credits or S/U
   grading, because some of those numbers hold ordinary design or seminar classes.

Seminars, ensembles and fixed-credit lab (L) or combined (C) sections are left out
even when their title says "practicum" (for example ANS 3246L, SUR 4940C): they
are scheduled classes. The rules and list were reviewed by AI at the #11 owner's
request, not by a person. Run the script with `--check` after a catalog refresh.
The list version is returned as `versions.arranged`.

Seen with the real catalog and a synthetic student under `scoring_v2`: with one
interest picked and `settled`, many courses tie at the top and are listed by
course code. At a cold start the course picked for each topic is simply the
lowest code. Both remain.

## 7. Open questions

1. Survey owner: confirm that Q1 skipped plus Q2 filled behaves as in section 3.
2. Academic engine (TEAM-02): confirm the handoff and smoke checks for the published
   candidate filter and requirement flags.
3. Advisor (#10): is the output in section 5 enough for the recommendation tool?
4. Where should scoring code live long term? It is in `lib/engines/recommendations/`
   because the README proposes `lib/engines/`; move it if the team prefers elsewhere.
