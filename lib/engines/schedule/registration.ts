import { evaluateEligibility, withoutCurrentEnrollment } from "../eligibility";
import { CourseHistory, displayCode } from "../history";
import { offeringOf } from "../offering";
import { compareTerms, termCode } from "../schemas/common";
import type { Catalog } from "../schemas/catalog";
import { AcademicRecord } from "../schemas/record";
import type { EligibilityStatus } from "../status";
import { termName } from "../validate";
import { resultVersions } from "../versions";
import { compareSections, compareWithBlocked, slotLabel, timesKnown } from "./conflicts";
import {
  RegistrationCheck,
  RegistrationInput,
  type ScheduleCaveat,
  type ScheduleIssue,
  type Section,
} from "./schemas";

/**
 * Registration validation: could the student register for exactly these
 * sections? The one validator for hand-picked and generated schedules.
 *
 *   term       sections belong to the term, which is after the current one
 *   courses    in the catalog, one section each, offered that term
 *   eligibility evaluateEligibility, with the other chosen courses concurrent
 *   times      overlaps between sections and with blocked times; TBA is unknown
 *   credits    within the limit, when one is given
 *
 * It does not promise that UF will accept the registration (see caveats).
 */

const CAVEATS: ScheduleCaveat[] = [
  { code: "seats_not_checked", message: "Seats and waitlists aren't checked." },
  { code: "holds_not_checked", message: "Registration holds, appointment times and permissions aren't checked." },
  { code: "restrictions_not_checked", message: "Section restrictions (majors, honors, campus) aren't in the data." },
  { code: "meeting_data_unverified", message: "Meeting times are as entered; UF's public data has none to check them against." },
  { code: "travel_time_not_checked", message: "Back-to-back classes are allowed; travel time between them isn't judged." },
];

/** UF's university maximum load per term. Source: UF catalog, Registration
 *  Policies, "Course Load Requirements" (data/policies/passages.csv,
 *  registration-policies-001, catalog year 2026-2027): "University regulations
 *  allow a maximum load of 18 credits. Some colleges have differing maximum
 *  loads", and "with college approval" a student may register for more. So it
 *  is a limit that needs approval to pass, not a prohibition, and the check
 *  doesn't know the student's college. */
export const UF_MAX_CREDITS = 18;

const OVER_UF_MAX = " Over 18 needs college approval (petition); some colleges differ.";

export function scheduleCaveats(creditLimit: number | undefined): ScheduleCaveat[] {
  if (creditLimit === undefined)
    return [...CAVEATS, { code: "credit_limit_not_checked", message: "No credit limit was given, so credits aren't checked against one." }];
  if (creditLimit === UF_MAX_CREDITS)
    return [...CAVEATS, { code: "credit_limit_college_may_differ", message: "18 credits is UF's university maximum. Some colleges set a different one, and this check doesn't know your college." }];
  return [...CAVEATS];
}

type Range = { min: number; max: number };

/** The hours a section may be taken for: the section's, else the catalog's.
 *  Null when neither says. */
export function offeredCredits(catalog: Catalog, s: Section): Range | null {
  const course = catalog.courses[s.courseId];
  const min = s.creditsMin ?? course?.creditsMin ?? null;
  const max = s.creditsMax ?? course?.creditsMax ?? null;
  return min === null || max === null ? null : { min, max };
}

/** The hours a section counts: the student's choice, else what is offered.
 *  A choice nothing can verify counts as unknown (null), so it can't be used
 *  to get under a limit. Never a guessed number. */
export function creditRange(catalog: Catalog, s: Section, chosen?: number): Range | null {
  const offered = offeredCredits(catalog, s);
  if (chosen === undefined) return offered;
  return offered ? { min: chosen, max: chosen } : null;
}

export function checkRegistration(
  catalog: Catalog,
  recordInput: unknown,
  input: unknown,
  history?: CourseHistory,
): RegistrationCheck {
  const record = AcademicRecord.parse(recordInput);
  const { term, sections, blocked = [], creditLimit, chosenCredits = {} } = RegistrationInput.parse(input);
  const issues: ScheduleIssue[] = [];
  const add = (i: ScheduleIssue) => issues.push(i);

  const code = termCode(term);
  // The current term is a drop/add change: the schedule replaces the current
  // registrations, so they are set aside (eligibility.ts withoutCurrentEnrollment)
  // and don't read as "already in progress". A past term can't be checked.
  const order = compareTerms(term, record.currentTerm);
  const future = order >= 0;
  const held =
    order === 0 ? new CourseHistory(withoutCurrentEnrollment(record), catalog) : (history ?? new CourseHistory(record, catalog));
  if (!future)
    add({ severity: "error", code: "term_out_of_range", message: `${termName(term)} has already ended, so eligibility isn't evaluated.` });

  const name = (s: Section) => [displayCode(catalog, s.courseId), s.section || s.classNumber].filter(Boolean).join(" ");
  const numbers = (...of: Section[]) => of.flatMap((s) => s.classNumber ?? []);
  const ids = [...new Set(sections.map((s) => s.courseId))];
  const eligibility = new Map<string, EligibilityStatus | null>();

  // Per course: duplicates, catalog, offering, eligibility, already held.
  for (const id of ids) {
    const mine = sections.filter((s) => s.courseId === id);
    const course = displayCode(catalog, id);
    const base = { courseIds: [id] };
    if (mine.length > 1)
      add({ severity: "error", code: "duplicate_course", message: `${course} is chosen ${mine.length} times; keep one section.`, ...base, classNumbers: numbers(...mine) });
    eligibility.set(id, null);
    if (!catalog.courses[id]) {
      add({ severity: "error", code: "unknown_course", message: `${course} isn't a course in the catalog or the Schedule of Courses.`, ...base });
      continue;
    }
    const offering = offeringOf(catalog, id, term);
    if (offering.status === "not_scheduled")
      add({ severity: "error", code: "not_offered", message: `${course}: ${offering.message}`, ...base });
    else if (offering.status !== "confirmed") {
      // As in the candidate filter: past terms of the season support it
      // (historical); anything weaker needs a person to check.
      const severity = offering.status === "historical" ? "warning" : "unknown";
      add({ severity, code: "offering_unconfirmed", message: `${course}: ${offering.message}`, ...base });
    }

    const taken = held.taken(id).status;
    if (taken === "passed" || taken === "in_progress")
      add({ severity: "warning", code: "already_held", message: `${course} is already ${taken === "passed" ? "passed" : "in progress"}; registering again is a repeat.`, ...base });

    if (!future) continue;
    const concurrent = ids.filter((other) => other !== id);
    const e = evaluateEligibility(catalog, record, id, term, { concurrent }, held);
    eligibility.set(id, e.status);
    const message = `${course}: ${e.reasons.map((r) => r.message).join(" ")}`;
    if (e.status === "not_eligible") add({ severity: "error", code: "not_eligible", message, ...base });
    else if (e.status === "unknown") add({ severity: "unknown", code: "eligibility_unknown", message, ...base });
    else if (e.status === "eligible_pending") add({ severity: "warning", code: "eligibility_pending", message, ...base });
  }

  // Per section: term, unknown times, blocked times.
  for (const s of sections) {
    const base = { courseIds: [s.courseId], classNumbers: numbers(s) };
    if (s.term !== code)
      add({ severity: "error", code: "term_mismatch", message: `${name(s)} is a section of term ${s.term}, not ${termName(term)} (${code}).`, ...base });
    if (timesKnown(s) === "unknown")
      add({ severity: "unknown", code: "meeting_time_unknown", message: `${name(s)} has a meeting time that is TBA or not entered, so it can't be checked for conflicts.`, ...base });
    for (const b of blocked) {
      const c = compareWithBlocked(s, [b]);
      const what = b.label ?? "a blocked time";
      if (c.status === "conflict")
        add({ severity: "error", code: "blocked_time", message: `${name(s)} meets during ${what} (${slotLabel(c.overlaps[0].a)}).`, ...base });
      else if (c.possible)
        add({ severity: "unknown", code: "possible_conflict", message: `${name(s)} may meet during ${what}: dates are missing.`, ...base });
    }
  }

  // Pairs of sections.
  sections.forEach((a, i) => {
    for (const b of sections.slice(i + 1)) {
      const c = compareSections(a, b);
      const base = { courseIds: [...new Set([a.courseId, b.courseId])], classNumbers: numbers(a, b) };
      if (c.status === "conflict") {
        const { a: x, b: y } = c.overlaps[0];
        add({ severity: "error", code: "time_conflict", message: `${name(a)} (${slotLabel(x)}) overlaps ${name(b)} (${slotLabel(y)}).`, ...base });
      } else if (c.possible)
        add({ severity: "unknown", code: "possible_conflict", message: `${name(a)} and ${name(b)} share a time of day, and missing exam, class or summer session dates leave open whether they overlap.`, ...base });
    }
  });

  // Credits.
  for (const s of sections) {
    const chosen = chosenCredits[s.courseId];
    if (chosen === undefined) continue;
    const offered = offeredCredits(catalog, s);
    const base = { courseIds: [s.courseId], classNumbers: numbers(s) };
    if (!offered)
      add({ severity: "unknown", code: "credits_unknown", message: `Neither the section nor the catalog says how many credits ${name(s)} offers, so ${chosen} can't be verified.`, ...base });
    else if (chosen < offered.min || chosen > offered.max)
      add({ severity: "error", code: "credits_out_of_range", message: `${name(s)} offers ${offered.min}-${offered.max} credits, not ${chosen}.`, ...base });
  }
  const ranges = sections.map((s) => creditRange(catalog, s, chosenCredits[s.courseId]));
  const sum = (end: "min" | "max") => ranges.reduce((total, r) => total + (r?.[end] ?? 0), 0);
  const complete = ranges.every((r) => r !== null);
  if (creditLimit !== undefined) {
    // The known hours are a floor: over the limit already is over for sure.
    if (sum("min") > creditLimit + 1e-9)
      add({ severity: "error", code: "credit_cap", message: `At least ${sum("min")} credits, over the ${creditLimit}-credit limit.${creditLimit === UF_MAX_CREDITS ? OVER_UF_MAX : ""}` });
    else if (!complete || sum("max") > creditLimit + 1e-9)
      add({ severity: "unknown", code: "credits_unknown", message: complete ? `${sum("min")}-${sum("max")} credits: whether it fits the ${creditLimit}-credit limit depends on the variable-credit hours.` : `A course's credits aren't known, so the ${creditLimit}-credit limit can't be checked.` });
  }

  const courses = sections.map((s) => ({
    courseId: s.courseId,
    classNumber: s.classNumber,
    section: s.section,
    eligibility: eligibility.get(s.courseId) ?? null,
    times: timesKnown(s),
  }));
  const has = (severity: ScheduleIssue["severity"]) => issues.some((i) => i.severity === severity);

  return RegistrationCheck.parse({
    versions: resultVersions(catalog, record),
    term,
    status: has("error") ? "fail" : has("unknown") ? "unknown" : "pass",
    timeStatus: issues.some((i) => i.code === "time_conflict" || i.code === "blocked_time")
      ? "conflict"
      : courses.some((c) => c.times === "unknown") || issues.some((i) => i.code === "possible_conflict")
        ? "unknown"
        : "no_conflict",
    credits: complete ? { min: sum("min"), max: sum("max") } : null,
    courses,
    issues,
    caveats: scheduleCaveats(creditLimit),
  });
}
