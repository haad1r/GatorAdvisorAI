# API types vs. the real data (#40)

Checked 2026-12-02 against `main` (catalog year 2026-2027): `lib/api/types.ts`,
`docs/api-contracts.md`, the CSVs in `data/`, and the engine's loader
(`lib/engines/catalog/load.ts`). Zain's own list of the other five mismatches
was not available to me, so this is an independent pass; match it against his
list before closing #40.

## Fixed in this branch

1. **A schedule-only course showed "0 credits".** 4,848 courses are only in the
   Schedule of Courses (244 of them undergraduate), with no catalog credits.
   `creditsOf` in `lib/server/courses.ts` read credits from the sections in the
   two open terms and fell back to `{ min: 0, max: 0 }` when there were none, so
   `GET /api/courses/:id` said the course was worth 0 credits. Now
   `CourseSummary.credits` is `null` in that case and the pages print
   "Credits not listed" (`formatCredits`). The advisor's course search tool says
   "not listed". Test: `lib/server/courses.test.ts`.

## Not fixed, needs a decision

2. **Catalog credits and section credits disagree for 50 undergraduate
   courses.** Example: `als4937` is 3 in the catalog and 2 in its sections;
   `bms4905` is 0 to 3 in the catalog and 1 to 5 in its sections; `cot3502` is
   3 in the catalog and 4 in its sections. The API and the audit use the
   catalog figure. Which is right is for the data owner to say.
3. **Variable credits (707 catalog courses, for example `abe4905` is 1 to 4).**
   `CourseSummary.credits` handles a range. A student's own row
   (`CourseworkRow.credits`) is a single number. The import flags a UF row only
   when it falls outside the range. Nothing is wrong today.
4. **Zero-credit courses (11, for example `msl1001l`, `daa2800`).** Valid in the
   data and in the database (`credits >= 0`). Any code that divides by credits
   or treats 0 as "missing" would be wrong. None found today.
5. **Exam awards that name a course UF does not list (12 awards).** For example
   `ap-2-d-art-and-design-3-5` awards `art1201c`, `ap-music-theory-*` awards
   `mut1121`, DLPT Hindi awards `hin1130`, `hin1131`, `hin2200`, and three DSST
   awards. The courses are in neither the catalog nor the schedule. Credits are
   stated by the award, so totals are fine, but such a course can never satisfy
   a requirement or a prerequisite by name.
6. **One award gives less credit than its course.**
   `dsst-management-information-systems-400-400` grants 3 credits for `ism3004`,
   which is 4 credits in the catalog.
7. **Requirement lists and prerequisites name courses that are not in the
   catalog.** 151 course ids in `requirements.csv` are not in `courses.csv`; 121
   of them are schedule-only courses, leaving 30 UF does not list anywhere
   (for example `agr4268c`, `aom5431`, `daa3548`). 201 course ids inside
   prerequisite trees are unknown too (for example `rel2000`, `afs4260`). The
   engine reports these as `unknown_course`, which is the right answer; the
   API's course pages return 404 for them.
8. **74 of 2,967 requirement groups have no credit total.** The API already
   documents `credits.required` as `null`; the audit screen must keep showing
   "unknown", never 0.
9. **One course has two UF course ids.** `enc3254` is `022146|038804` in
   `data/soc/courses.csv` (a merged or cross-listed course). The loader keys on
   the course code, so it is one course in the engine. Nothing in the API
   exposes the UF id. No other cross-listing is recorded in the data.
10. **29 programs are `needs_review`, and one college (`UGCMN`) has no name.**
    `ProgramOption.status` and `college: null` already cover both.

## Checked and consistent

- Course ids: all 9,870 match `^[a-z]{3}\d{4}[a-z]?$`, and `code` is always the
  id spelled "ABC 1234X". The coursework form accepts `COP3502C` (uppercase, no
  space) and the converter lowercases it with the same rule as the scraper.
- Gen Ed values in the data (`composition`, `humanities`, `social`,
  `biological`, `physical`, `mathematics`, `international`) are exactly
  `GenEdArea`; Quest values are `quest1` to `quest3`; delivery codes are
  `PC`, `HB`, `PD`, `AD`.
- Term strings: coursework uses "Fall 2025" and the SOC uses codes (`2268`).
  `termOfCode` and `parseTerm` agree on spring (1), summer (5) and fall (8).
  UF summer sub-terms (A, B, C) are not distinguished anywhere.
- Credits are never fractional in the catalog; the largest is 18, and
  `min > max` never happens.
- Grades: the form, the database check and the engine's `Grade` list are the
  same list.
