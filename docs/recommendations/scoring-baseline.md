# GatorAdvisor scoring baseline: scoring_v4 and scoring_v5 (preliminary)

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
| `scoring_v4` | Subject tags. What is served by default |
| `scoring_v5` | Model similarity, when [switched on](#model-based-interest-matching-scoring_v5-off-by-default) and the student picked interests |

`scoring_v2` (tags) and `scoring_v3` (similarity) are the previous pair, which
rescaled each course by what was known about it. Stored events may name them.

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
the vector artifact lacks falls back to its tags.) Unknown still differs from
"no": it is never treated as an `outside_major` match, and the engine's
`yes`/`no`/`unknown` stays `true`/`false`/`null`. When nothing applies and
nothing is deducted, the score is 0.

| Component | Survey question | Value |
|---|---|---|
| `interest` | Q1 `interests`, Q2 `lower_interest_topics` | share of the course's tags the student picked, minus the share marked "less". Can be negative. |
| `req` | Q5 `requirement_progress`, slot data | 1 if the course fills any open requirement slot, else 0 |
| `major` | Q3 `major_scope`, slot data | `inside_major`: 1 if it fills a major slot. `outside_major`: the reverse. `mix` or hidden: skipped. |
| `level` | Q4 `course_level` | 1 if it matches intro/advanced, else 0. `no_preference`: skipped. |

**Weights (configurable, versioned, unvalidated starting guesses)**

| Case | interest | req | major | level |
|---|---|---|---|---|
| Default | 0.50 | 0.25 | 0.15 | 0.10 |
| Q5 = yes, or Q1 skipped | 0.35 | 0.40 | 0.15 | 0.10 |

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
- **Spreading:** each already-chosen course sharing a tag lowers the next by 0.1.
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
| A: wants requirements, inside major | STA 3100 first, 0.725 = 0.35x0.5 + 0.40x1 + 0.15x1 + 0.10x0 |
| B: likes psychology, less interested in environment | CLP 3144 first (0.667). ANT 2402 (0) gets "Lowered: tagged environment_agriculture (description_reviewed)". |
| C: skipped everything | Requirement-filling courses first, then spread by interest |
| D: skipped Q1, filled Q2 only | ANT 2402 (0.563) ranks below STA 3100 (1.0), a requirement course with no lowered tag |

The script's eight checks pass, including determinism, Q2 lowering a score when
Q1 is skipped, subject-default tags never lowering a score, untagged courses,
and Q1/Q2 overlap being rejected.

## 5. Output contract (per course)

```json
{ "rank": 1, "code": "STA 3100", "score": 0.725,
  "components": { "interest": 0.175, "req": 0.4, "major": 0.15, "level": 0 },
  "reasons": ["Matches your interest in ai_data", "Counts toward a requirement", "Counts toward your major"],
  "diversity_penalty": 0, "adjusted_score": 0.725,
  "scoring_version": "scoring_v4" }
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
shape are unchanged. Sid must review the contract before it is exposed through
the advisor API.

Every reason corresponds to a component or adjustment used in ranking. Impressions should
log `scoring_version`, `survey_version`, and `interest_list_version`.

## Model-based interest matching (scoring_v5, off by default)

With `RECOMMENDATIONS_SEMANTIC_INTERESTS=true`, picked interests, and a vector
artifact that matches today's catalog and interest list, the positive part of the
interest component is embedding similarity instead of the share of picked tags.
Weights, eligibility, spreading, tie-breaks and Q2 are unchanged: a model match
is not a human review, so it never lowers a score. Such lists are
`scoring_v5` with `features_v2` (`interest_overlap` is the similarity) and name
the artifact in `versions.vectors`. Everything else is `scoring_v4` and
`features_v1`, including every list for a student with no picks.

- **Value:** each interest's cosine is calibrated against the whole catalog: 0 at
  or below the 90th percentile, 1 at or above the 99th, linear between. A course
  takes its best value over the picked interests. Starting guesses, not evaluated.
- **Reason:** "Model-based match (not reviewed) to your interest in ...", only
  when the value is above 0.
- **Fallback:** switch off, artifact missing, unreadable, partial, or built from
  another catalog or interest list: subject tags, exactly as before. A course
  the artifact doesn't know falls back to its tags.
- **Not reviewed.** The interest list asks for model-made matches to be reviewed
  before they reach students, so the switch stays off until someone has.

**Model:** [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5)
(MIT, 384 dimensions), the ONNX copy `Xenova/bge-small-en-v1.5` at a pinned
revision, run on the builder's CPU. No key, no cost, nothing sent anywhere. As
the model asks, interest labels carry its query instruction and course texts
("title. description") carry none. The vectors are committed, so the app, CI and
deployment never load the model; its runtime (`@huggingface/transformers`, about
480 MB installed) lives in its own package, `tools/embed`, outside the app's
dependencies.

Build and review it (from the repo root, Node 22.20 or newer):

```bash
npm ci --prefix tools/embed                      # once
node scripts/build-course-vectors.ts             # about a minute; first run downloads ~130 MB
node scripts/build-course-vectors.ts --check
node scripts/review-course-vectors.ts --top 15
```

Commit the artifact. Rebuild it after a catalog refresh or a reworded interest
(a test fails until you do). Changing the model means changing `COURSE_MODEL` in
`lib/engines/recommendations/vectors.ts` and judging the matches again.

**First look at the matches** (not a human review of the 22 lists): across the
catalog a cosine's median is about 0.52, the 90th percentile 0.55 to 0.63 and
the 99th 0.64 to 0.72, so the percentile mapping has room to work. Each interest
has about 50 courses at the full value of 1, so ties among the best matches are
still broken by course code. Weak spots seen: `health_medicine` favours
humanities courses about health, `languages_global` puts every "Overseas
Studies" listing on top, and `history_culture_philosophy` leans to religion.

## Live service

`lib/server/recommendations.ts` serves `GET /api/recommendations` through
`pipeline.ts` with these weights, using the student's newest survey and the
`subject_default` tags (`tags_v1`). No tag has been reviewed, so Q2 has no
effect, and nobody has reviewed recommendation quality.

A student with no survey gets requirement-filling courses first, then the 0.1
spreading step puts one course of each subject interest ahead of a second one.

## 6. Review of weights and ranking behaviour

**Made by the team lead's delegate on 2026-11-30 in Ryan's absence; open to
Ryan's revision.** Ryan has not reviewed these. They rest on code and synthetic
examples, not on student feedback.

| Question | Decision | Why |
|---|---|---|
| Weights 0.50/0.25/0.15/0.10 and 0.35/0.40/0.15/0.10 | Keep | No data favors other numbers; changing a guess for another guess gains nothing |
| Diversity step 0.1 | Keep | Same |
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

Not changed, found in the signed-in demo ([demo.md](../demo.md)) and visible in
the same check: individual study, practical work and co-op courses (for example
CIS 4905, CIS 4940, CIS 4949) can lead a list. They do fill requirements and
carry their subject's default tag, so they tie with ordinary courses and win on
course code. Demoting them needs a reviewed list or a catalog attribute, not a
guess from titles.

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
