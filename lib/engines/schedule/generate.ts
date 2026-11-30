import { z } from "zod";
import { evaluateEligibility } from "../eligibility";
import { CourseHistory, displayCode } from "../history";
import { offeringOf } from "../offering";
import { compareTerms, parseCourseId, termCode } from "../schemas/common";
import type { Catalog } from "../schemas/catalog";
import { AcademicRecord } from "../schemas/record";
import { termName } from "../validate";
import { resultVersions } from "../versions";
import { compareSections, compareWithBlocked, slotsOf, timesKnown, toMinutes } from "./conflicts";
import { checkRegistration, creditRange, offeredCredits, scheduleCaveats } from "./registration";
import {
  type BlockedTime,
  GenerationRequest,
  type Preferences,
  ScheduleGeneration,
  type ScheduleIssue,
  type ScheduleScore,
  Section,
  type Truncation,
} from "./schemas";

/**
 * Bounded backtracking over one section per requested course.
 *
 * Hard constraints (never broken): no definite time conflict, no definite
 * overlap with a blocked time, the credit limit, pinned sections, and what
 * the shared validator rejects (eligibility, offering). A possible conflict
 * (TBA, undated exam) doesn't remove a schedule, but its check says
 * "unknown". Soft preferences only order the results.
 *
 * Deterministic: the order of `sections` doesn't matter. The only clock is
 * the caller's `shouldStop`.
 */

export type GenerateRuntime = {
  /** Asked before each step; true ends the search ("timed_out"). For a time
   *  limit: `const end = Date.now() + 500; () => Date.now() > end`. */
  shouldStop?: () => boolean;
};

const SectionPool = z.array(Section).refine((all) => {
  const numbered = all.filter((s) => s.classNumber !== null);
  return new Set(numbered.map((s) => `${s.term}/${s.classNumber}`)).size === numbered.length;
}, "a class number appears twice in one term");

type Candidate = { section: Section; minCredits: number; unknown: boolean };
type Want = { courseId: string; classNumber?: string; credits?: number };
type Choice = Want & { candidates: Candidate[] };

const compatible = (a: Candidate, b: Candidate) => compareSections(a.section, b.section).status !== "conflict";

const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function scoreOf(chosen: readonly Candidate[], preferences: Preferences, blocked: readonly BlockedTime[]): ScheduleScore {
  let possibleConflicts = 0;
  chosen.forEach((a, i) => {
    for (const b of chosen.slice(i + 1)) if (compareSections(a.section, b.section).possible) possibleConflicts++;
    for (const b of blocked) if (compareWithBlocked(a.section, [b]).possible) possibleConflicts++;
  });
  const { earliestStart, latestEnd, daysOff = [], minimizeGaps } = preferences;
  const earliest = earliestStart ? toMinutes(earliestStart) : 0;
  const latest = latestEnd ? toMinutes(latestEnd) : 24 * 60;
  // Weekly class time only: exams are one-offs.
  const weekly = chosen.flatMap((c) => slotsOf(c.section)).filter((s) => s.kind !== "exam" && s.day && s.start !== null);
  let minutesOutsideWindow = 0;
  for (const s of weekly)
    minutesOutsideWindow +=
      Math.max(0, Math.min(s.end!, earliest) - s.start!) + Math.max(0, s.end! - Math.max(s.start!, latest));
  let gapMinutes = 0;
  if (minimizeGaps)
    for (const day of new Set(weekly.map((s) => s.day))) {
      const today = weekly.filter((s) => s.day === day).sort((a, b) => a.start! - b.start!);
      let busyUntil = today[0].end!;
      for (const s of today.slice(1)) {
        gapMinutes += Math.max(0, s.start! - busyUntil);
        busyUntil = Math.max(busyUntil, s.end!);
      }
    }
  return {
    unknownTimeSections: chosen.filter((c) => c.unknown).length,
    possibleConflicts,
    daysOffMeetings: weekly.filter((s) => daysOff.includes(s.day!)).length,
    minutesOutsideWindow,
    gapMinutes,
  };
}

type Found = { score: ScheduleScore; chosen: Candidate[] };

const idOf = (s: Section) => `${s.classNumber ?? ""}/${s.section ?? ""}`;

function rank(a: Found, b: Found): number {
  return (
    a.score.unknownTimeSections - b.score.unknownTimeSections ||
    a.score.possibleConflicts - b.score.possibleConflicts ||
    a.score.daysOffMeetings - b.score.daysOffMeetings ||
    a.score.minutesOutsideWindow - b.score.minutesOutsideWindow ||
    a.score.gapMinutes - b.score.gapMinutes ||
    // Ties: class numbers, in the order the courses were requested.
    text(a.chosen.map((c) => idOf(c.section)).join(" "), b.chosen.map((c) => idOf(c.section)).join(" "))
  );
}

export function generateSchedules(
  catalog: Catalog,
  recordInput: unknown,
  sectionInput: unknown,
  requestInput: unknown,
  runtime: GenerateRuntime = {},
): ScheduleGeneration {
  const record = AcademicRecord.parse(recordInput);
  const pool = SectionPool.parse(sectionInput);
  const request = GenerationRequest.parse(requestInput);
  const { term, blocked = [], creditLimit, requireKnownTimes, preferences = {}, maxResults, maxSteps } = request;
  const history = new CourseHistory(record, catalog);
  const reasons: ScheduleIssue[] = [];
  const fail = (code: ScheduleIssue["code"], message: string, courseIds?: string[], severity: ScheduleIssue["severity"] = "error") =>
    reasons.push({ severity, code, message, ...(courseIds?.length ? { courseIds } : {}) });

  const future = compareTerms(term, record.currentTerm) > 0;
  if (!future) fail("term_out_of_range", `${termName(term)} isn't after the record's current term.`);

  const wants: Want[] = [];
  for (const c of request.courses) {
    const id = parseCourseId(c.course);
    if (!id || !catalog.courses[id]) fail("unknown_course", `"${c.course}" isn't a course in the catalog or the Schedule of Courses.`);
    else if (wants.some((w) => w.courseId === id)) fail("duplicate_course", `${displayCode(catalog, id)} is requested twice.`, [id]);
    else wants.push({ courseId: id, classNumber: c.classNumber, credits: c.credits });
  }

  // Course by course: what rules the course out, then which sections remain.
  const choices: Choice[] = wants.map((want) => {
    const id = want.courseId;
    const course = displayCode(catalog, id);
    const none: Choice = { ...want, candidates: [] };
    const offering = offeringOf(catalog, id, term);
    if (offering.status === "not_scheduled") fail("not_offered", `${course}: ${offering.message}`, [id]);
    if (future) {
      const concurrent = wants.map((w) => w.courseId).filter((other) => other !== id);
      const e = evaluateEligibility(catalog, record, id, term, { concurrent }, history);
      if (e.status === "not_eligible") fail("not_eligible", `${course}: ${e.reasons.map((r) => r.message).join(" ")}`, [id]);
    }

    let sections = pool.filter((s) => s.courseId === id && s.term === termCode(term));
    if (!sections.length) {
      // Missing data, not proof that no schedule exists.
      fail("no_sections", `No ${termName(term)} sections of ${course} were supplied, so it can't be scheduled or ruled out.`, [id], "unknown");
      return none;
    }
    if (want.classNumber !== undefined) {
      sections = sections.filter((s) => s.classNumber === want.classNumber);
      if (!sections.length) {
        fail("pinned_section_unavailable", `${course} has no ${termName(term)} section with class number ${want.classNumber}.`, [id]);
        return none;
      }
    }
    const { credits } = want;
    if (credits !== undefined) {
      // A section whose hours nothing states is kept; its check says unknown.
      sections = sections.filter((s) => {
        const offered = offeredCredits(catalog, s);
        return !offered || (offered.min <= credits && offered.max >= credits);
      });
      if (!sections.length) {
        fail("credits_out_of_range", `No section of ${course} offers ${credits} credits.`, [id]);
        return none;
      }
    }
    sections = sections.filter((s) => compareWithBlocked(s, blocked).status !== "conflict");
    if (!sections.length) {
      fail("blocked_time", `Every ${want.classNumber ? "pinned " : ""}section of ${course} meets during a blocked time.`, [id]);
      return none;
    }
    if (requireKnownTimes) {
      sections = sections.filter((s) => timesKnown(s) !== "unknown");
      if (!sections.length) {
        fail("unknown_times_excluded", `Every remaining section of ${course} has an unknown meeting time, and known times were required.`, [id]);
        return none;
      }
    }
    const candidates = sections.map((section) => ({
      section,
      minCredits: creditRange(catalog, section, credits)?.min ?? 0,
      unknown: timesKnown(section) === "unknown",
    }));
    // Known times first, so a search that stops early has seen those.
    candidates.sort(
      (a, b) =>
        Number(a.unknown) - Number(b.unknown) ||
        text(a.section.section ?? "", b.section.section ?? "") ||
        text(a.section.classNumber ?? "", b.section.classNumber ?? "") ||
        text(JSON.stringify(a.section), JSON.stringify(b.section)),
    );
    return { ...want, candidates };
  });

  // Reasons visible before searching: the credit floor, and pairs of courses
  // that can never be taken together.
  const usable = choices.filter((c) => c.candidates.length);
  const fewest = (c: Choice) => Math.min(...c.candidates.map((x) => x.minCredits));
  const floor = usable.reduce((sum, c) => sum + fewest(c), 0);
  if (creditLimit !== undefined && floor > creditLimit + 1e-9)
    fail("credit_cap", `These courses need at least ${floor} credits, over the ${creditLimit}-credit limit.`, usable.map((c) => c.courseId));
  usable.forEach((a, i) => {
    for (const b of usable.slice(i + 1))
      if (!a.candidates.some((x) => b.candidates.some((y) => compatible(x, y))))
        fail(
          "courses_always_conflict",
          `Every available section of ${displayCode(catalog, a.courseId)} overlaps every one of ${displayCode(catalog, b.courseId)}.`,
          [a.courseId, b.courseId],
        );
  });

  const found: Found[] = [];
  const truncation: Truncation[] = [];
  let feasibleFound = 0;
  let steps = 0;

  if (!reasons.length) {
    // Most constrained course first; ties keep the requested order.
    const order = choices.map((_, i) => i).sort((a, b) => choices[a].candidates.length - choices[b].candidates.length || a - b);
    // The fewest hours the courses from depth d on can still add.
    const rest = order.map((_, d) => order.slice(d).reduce((sum, i) => sum + fewest(choices[i]), 0));
    rest.push(0);
    const chosen: Candidate[] = new Array(choices.length);
    let stopped: Truncation | null = null;

    const search = (depth: number, credits: number): void => {
      if (depth === order.length) {
        feasibleFound++;
        const hit = { score: scoreOf(chosen, preferences, blocked), chosen: [...chosen] };
        // Keep the best maxResults, in order.
        const at = found.findIndex((f) => rank(hit, f) < 0);
        found.splice(at < 0 ? found.length : at, 0, hit);
        if (found.length > maxResults) found.pop();
        return;
      }
      for (const candidate of choices[order[depth]].candidates) {
        if (stopped) return;
        if (runtime.shouldStop?.()) stopped = "time_limit";
        else if (steps >= maxSteps) stopped = "step_limit";
        if (stopped) return;
        steps++;
        const total = credits + candidate.minCredits;
        if (creditLimit !== undefined && total + rest[depth + 1] > creditLimit + 1e-9) continue;
        if (order.slice(0, depth).some((i) => !compatible(chosen[i], candidate))) continue;
        chosen[order[depth]] = candidate;
        search(depth + 1, total);
      }
    };
    search(0, 0);

    if (feasibleFound > found.length) truncation.push("result_cap");
    if (stopped) truncation.push(stopped);
    if (!found.length) {
      if (stopped)
        reasons.push({ severity: "unknown", code: "search_incomplete", message: `The search stopped after ${steps} steps without finding a schedule. That doesn't show none exists.` });
      else if (creditLimit !== undefined)
        fail("no_combination", "No set of sections fits together within the time constraints and the credit limit.", wants.map((w) => w.courseId));
      else fail("no_combination", "Each pair of courses can be scheduled, but no set of sections fits all of them together.", wants.map((w) => w.courseId));
    }
  }

  const schedules = found.map(({ score, chosen }) => ({
    score,
    check: checkRegistration(
      catalog,
      record,
      {
        term,
        sections: chosen.map((c) => c.section),
        blocked,
        creditLimit,
        chosenCredits: Object.fromEntries(wants.flatMap((w) => (w.credits === undefined ? [] : [[w.courseId, w.credits]]))),
      },
      history,
    ),
  }));

  return ScheduleGeneration.parse({
    versions: resultVersions(catalog, record),
    term,
    status: truncation.includes("time_limit")
      ? "timed_out"
      : truncation.length
        ? "truncated"
        : schedules.length
          ? "complete"
          : reasons.some((r) => r.severity === "error")
            ? "infeasible"
            : "unknown",
    truncation,
    schedules,
    feasibleFound,
    steps,
    reasons,
    caveats: scheduleCaveats(creditLimit),
  });
}
