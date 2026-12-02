# Section schedule engine

Meeting conflicts, schedule generation and registration validation for the
project README's "Schedule Builder" and "Registration Planner" (the scope of
issue #5 that is engine logic). Pure TypeScript over zod contracts, like the
rest of `lib/engines`: no UI, no network, no database, no clock.

## The data gap: there are no meeting times

**Nothing in `data/` says when a class meets.**
`data/soc/sections/<term>.csv` has these columns and no others:

```
term, class_number, course_id, uf_course_id, section, credits_min, credits_max,
career, delivery, categories, instructors, gen_ed, quest, elal, ai, topic,
dept_name, source_url, fetched_at
```

`scraper/scraper/soc.py` says meeting times, rooms and seats are deliberately
not collected, and that meeting times need a signed-in UF session.
`docs/database.md` accordingly has students enter them
(`public.schedule_meetings`).

So **meetings are an input** of this engine. It never derives a time from a
delivery code or anything else, and a section without meeting data is
`unknown`, never conflict-free. All meeting times in the tests are made up
(`__tests__/fixtures.ts`). The engine has never run on real UF meeting times.

For the engine to work from scraped data, the scraper (or another source)
would need, per section:

| needed | engine field |
|---|---|
| every meeting period, with its weekdays and begin and end time | `meetings[].time` (one meeting per weekday) |
| which periods are lecture, lab, discussion | `meetings[].kind` |
| an explicit "no set meeting time" marker, apart from "TBA" | `meetings[].asynchronous` |
| building and room, online flag | `location`, `online` |
| session start and end dates (summer A/B/C, half-term courses) | `startDate`, `endDate` |
| exam dates and times | `meetings[]` of kind `exam`, with `examDate` |
| which sections must be taken together, if UF ever has separately registered linked components | not modelled |
| restrictions, seats, waitlist | not modelled (caveats) |

UF periods ("period 3") would have to be converted to clock times by whoever
collects them. This work didn't run the scraper or contact UF, so what UF's
API actually returns for these has not been checked.

## The API

```ts
import { checkRegistration, generateSchedules } from "@/lib/engines/schedule";
import { loadCatalog } from "@/lib/engines/catalog/load"; // Node only

const catalog = loadCatalog("data");

checkRegistration(catalog, record, {
  term: { season: "spring", year: 2027 },
  sections,            // Section[]: the chosen ones
  blocked,             // BlockedTime[], optional
  creditLimit: 18,     // optional; no default. UF_MAX_CREDITS is 18 (catalog: over 18 needs college approval)
  chosenCredits: {},   // hours for variable-credit courses
});                    // -> RegistrationCheck

const end = Date.now() + 500;
generateSchedules(catalog, record, sections /* the pool */, {
  term: { season: "spring", year: 2027 },
  courses: [{ course: "PHI 2010" }, { course: "AMH 2020", classNumber: "..." }],
  blocked,
  creditLimit: 15,
  requireKnownTimes: false,
  preferences: { earliestStart: "09:00", latestEnd: "17:00", daysOff: ["FRI"], minimizeGaps: true },
  maxResults: 20,
  maxSteps: 100_000,
}, { shouldStop: () => Date.now() > end });   // -> ScheduleGeneration
```

Malformed input throws a `ZodError`; results are schema-checked before they
are returned. `record` is the engine's `AcademicRecord`.

## Sections and meetings

A `Section` is one class number in a term. Its lecture, lab and discussion
periods are all meetings of that section, which is how the data and
`schedule_sections` / `schedule_meetings` model it. There is no link between
sections: a separate lab **course** (CHM 2045L) is requested as its own
course, and its corequisite rule is applied by the eligibility engine.

Neither a `ScheduleMeeting` nor a database row parses as a `Meeting` as it is
(both carry other keys, and a row is flat). Convert them with
`meetingFromScheduleMeeting` or `meetingFromRow`. A row whose `exam_date`
contradicts it (not an exam, wrong weekday, unreadable) becomes a meeting with
an unknown time. There is no adapter for sections; build them as below.
`classNumber` and `section` may be null, as in `schedule_sections`; there, the
term comes from `schedules.term` and `courseId` from `course_code`.

| field | from |
|---|---|
| `term`, `classNumber`, `courseId`, `section` | `term`, `class_number`, `course_id`, `section` |
| `creditsMin`, `creditsMax` | `credits_min`, `credits_max` |
| `delivery`, `instructors` | `delivery`, `instructors` (split on `\|`) |
| `meetings[].kind`, `location`, `online` | `schedule_meetings`, `ScheduleMeeting` |
| `meetings[].time` | `ScheduleMeeting.time`; from the table, `{day, start_time, end_time}` or null ("HH:MM:00" is accepted) |
| `meetings[].examDate` | `schedule_meetings.exam_date` |

`asynchronous`, `startDate` and `endDate` have no column or API field yet.
Without `asynchronous`, an online meeting with no time is unknown.

## Conflicts

Two meetings conflict when they share a weekday, a minute and a date.

- Back-to-back (one ends as the other starts) is not a conflict. Travel time
  isn't judged.
- Different terms never conflict. Within a term, `startDate`/`endDate` (the
  meeting's, else the section's) limit when it runs; without them it is taken
  to run the whole term.
- In summer, which has sub-sessions, two sections that overlap in time where
  either has no dates give `unknown` (`possible_conflict`), and generation
  keeps them. Against an undated blocked time, which is every week, it is
  still a conflict. Fall and spring half-term sections need their dates;
  without them they count as the whole term.
- A time that is TBA, or a section with no class meeting (none at all, or only
  exams), is `unknown` against anything it could collide with. A definite
  overlap still wins.
- An exam with `examDate` counts only on that date. Against a class with no
  dates it is `unknown`, because the class may have ended by then. An exam
  with no date and no date range is also `unknown`.
- Meetings of one section aren't compared with each other.

## Registration check

`status` is `fail` (any error), `unknown` (no error, something undecided) or
`pass`. `timeStatus` reports overlaps alone and is never `no_conflict` while
any chosen section has an unknown time. `pass` means nothing was found in what
was checked; show `caveats` with it (seats, holds, restrictions, unverified
meeting data, travel time, and the credit limit when none was given). When the limit is `UF_MAX_CREDITS` (18), `credit_cap` says over 18 needs college approval (petition) and some colleges differ, and a `credit_limit_college_may_differ` caveat is added.

| check | error | unknown | warning |
|---|---|---|---|
| term | `term_mismatch`, `term_out_of_range` (a term that has ended; the current term is checked as drop/add, with the current registrations set aside) | | |
| courses | `duplicate_course`, `unknown_course`, `not_offered` | `offering_unconfirmed` (not seen) | `offering_unconfirmed` (historical), `already_held` |
| eligibility (`evaluateEligibility`, other chosen courses concurrent) | `not_eligible` | `eligibility_unknown` | `eligibility_pending` |
| times | `time_conflict`, `blocked_time` | `meeting_time_unknown`, `possible_conflict` | |
| credits | `credit_cap`, `credits_out_of_range` | `credits_unknown` | |

Hours come from the student's choice, else the section, else the catalog;
when none says, the total is null. Nothing is guessed. Chosen hours are held
to the section's range, else the catalog's; when neither states one, the
choice is `credits_unknown` and the total is null.

## Generation

Backtracking over one section per course (at most 12 courses), the course with
fewest sections first. Every result carries the shared validator's `check`,
and the schema rejects a result whose check is `fail`.

- **Hard:** no definite conflict between sections or with blocked times,
  credit limit, pinned class numbers, chosen hours, eligibility and offering,
  and `requireKnownTimes`.
- **Not hard:** unknown times, unknown eligibility and possible exam
  conflicts. Those schedules are returned with `check.status: "unknown"`.
- **Soft** (order only), compared in this order: sections with unknown times,
  possible conflicts, meetings on `daysOff`, minutes outside `earliestStart`-`latestEnd`, gap
  minutes (with `minimizeGaps`), then class numbers. Exams don't count, and
  gaps ignore date ranges.
- **Deterministic:** the pool's order doesn't matter. A time limit is the
  exception, since it depends on the caller's clock.

| `status` | meaning |
|---|---|
| `complete` | Every feasible schedule is returned. |
| `truncated` | `truncation` has `result_cap` (more exist) or `step_limit`. |
| `timed_out` | `shouldStop` returned true. |
| `infeasible` | No schedule exists among the sections supplied; `reasons` say why. |
| `unknown` | Sections for a course weren't supplied, so nothing was decided. |

After a step or time limit, the results are the best of those **seen**, not of
all. With none seen, the reason is `search_incomplete`, which doesn't mean
none exists. The pair-of-courses check that runs before the search isn't
counted against either limit.

`no_sections` has severity `unknown`. If another reason is a definite error,
the status is still `infeasible`.

Reasons for an empty result: `term_out_of_range`, `unknown_course`,
`duplicate_course`, `not_offered`, `not_eligible`, `no_sections`,
`pinned_section_unavailable`, `credits_out_of_range`, `blocked_time`,
`unknown_times_excluded`, `credit_cap`, `courses_always_conflict` (names the
two), `no_combination` (every pair fits, the whole set doesn't; it doesn't
single out the minimal set at fault) and `search_incomplete`.

## Not done

- No meeting-time source, section snapshots or refresh, or snapshot age
  (issue #5 steps 1-4). `versions.dataVersion` covers the catalog, **not** the
  supplied sections, so a caller that stores results must track those itself.
- No API routes, persistence, revalidation of saved schedules or UI, and no
  loader from the CSVs or database rows to `Section`.
- Critical Tracking impact isn't part of the check; call
  `engine.validatePlan` for that.
- No suggested fixes beyond what the messages say.
- Registering twice for a rotating-topics course is reported as a duplicate.
- Requirement progress and professor ratings don't affect the ranking.
- Not exported from `createAcademicEngine`; import from
  `@/lib/engines/schedule`.
