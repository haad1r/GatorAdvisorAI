import { z } from "zod";
import { CourseId, ResultVersions, Term } from "../schemas/common";
import { EligibilityStatus } from "../status";

/**
 * Contracts of the section schedule engine: sections and meetings in,
 * registration checks and generated schedules out.
 *
 * Field names follow the data they come from: a section is a row of
 * catalog.sections (data/soc/sections/*.csv), a meeting has the shape of
 * ScheduleMeeting in lib/api/types.ts and the columns of
 * public.schedule_meetings. UF's public data has NO meeting times, so
 * meetings are always supplied by the caller (see README.md).
 */

export const Weekday = z.enum(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
export type Weekday = z.infer<typeof Weekday>;

/** America/New_York wall-clock "HH:MM". Postgres `time` columns read back as
 *  "HH:MM:00", which is accepted and shortened. */
export const ClockTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, "expected a 24h time like 09:35")
  .transform((t) => t.slice(0, 5));

const IsoDate = z.iso.date();

/** A date range is both ends or neither, and not backwards. */
function checkDates(v: { startDate?: string; endDate?: string }, ctx: z.RefinementCtx) {
  if ((v.startDate === undefined) !== (v.endDate === undefined))
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "give both startDate and endDate, or neither" });
  else if (v.startDate && v.endDate && v.startDate > v.endDate)
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "endDate is before startDate" });
}

/** The weekday of a calendar date. UTC noon, so no time zone can shift it. */
export function weekdayOf(isoDate: string): Weekday {
  return Weekday.options[(new Date(`${isoDate}T12:00:00Z`).getUTCDay() + 6) % 7];
}

export const Meeting = z
  .strictObject({
    kind: z.enum(["lecture", "lab", "discussion", "exam"]),
    /** null: TBA (unknown), unless `asynchronous` says there is no time. */
    time: z.strictObject({ day: Weekday, start: ClockTime, end: ClockTime }).nullable(),
    location: z.string().nullable(),
    online: z.boolean(),
    /** Set only when the source SAYS the meeting has no set time. A null time
     *  on its own, online or not, is read as unknown. */
    asynchronous: z.boolean().optional(),
    /** The part of the term the meeting runs, when it isn't the section's. */
    startDate: IsoDate.optional(),
    endDate: IsoDate.optional(),
    /** A one-off exam's date. Null, as the database stores it: none. */
    examDate: IsoDate.nullable().optional(),
  })
  .superRefine((m, ctx) => {
    checkDates(m, ctx);
    const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (m.time && m.time.end <= m.time.start) bad("time", "a meeting must end after it starts");
    if (m.asynchronous && (m.time || !m.online || m.kind === "exam"))
      bad("asynchronous", "an asynchronous meeting is online, has no time and isn't an exam");
    if (m.examDate != null) {
      if (m.kind !== "exam") bad("examDate", "only an exam has an examDate");
      if (m.startDate !== undefined) bad("examDate", "give an exam's examDate or a date range, not both");
      if (m.time && IsoDate.safeParse(m.examDate).success && weekdayOf(m.examDate) !== m.time.day)
        bad("examDate", "examDate isn't on the meeting's weekday");
    }
  });
export type Meeting = z.infer<typeof Meeting>;

/** One section: a class number in a term. Its lecture, lab and discussion
 *  periods are all meetings of this one section. */
export const Section = z
  .strictObject({
    /** SOC term code, "2271" = Spring 2027. */
    term: z.string().regex(/^2\d\d[158]$/, "expected a term code like 2271"),
    /** classNumber and section are null only for a saved choice that has
     *  none yet (public.schedule_sections). */
    classNumber: z.string().min(1).nullable(),
    courseId: CourseId,
    section: z.string().nullable(),
    /** Differ for variable-credit sections; null when not known. */
    creditsMin: z.number().nonnegative().nullable(),
    creditsMax: z.number().nonnegative().nullable(),
    /** UF SOC codes: PC classroom, HB hybrid, PD primarily distance, AD all
     *  distance. Never used to infer meeting times. */
    delivery: z.enum(["PC", "HB", "PD", "AD"]).nullable(),
    instructors: z.array(z.string()),
    /** The section's session (a summer A or B section), when known. */
    startDate: IsoDate.optional(),
    endDate: IsoDate.optional(),
    /** EVERY meeting of the section. Empty means no meeting information,
     *  which is unknown, not "never meets". */
    meetings: z.array(Meeting),
  })
  .superRefine((s, ctx) => {
    checkDates(s, ctx);
    if ((s.creditsMin === null) !== (s.creditsMax === null) || (s.creditsMin ?? 0) > (s.creditsMax ?? 0))
      ctx.addIssue({ code: "custom", path: ["creditsMax"], message: "creditsMin and creditsMax are both numbers (min <= max) or both null" });
  });
export type Section = z.infer<typeof Section>;

/** A time the student can't attend class (work, practice). */
export const BlockedTime = z
  .strictObject({
    day: Weekday,
    start: ClockTime,
    end: ClockTime,
    label: z.string().optional(),
    startDate: IsoDate.optional(),
    endDate: IsoDate.optional(),
  })
  .superRefine((b, ctx) => {
    checkDates(b, ctx);
    if (b.end <= b.start) ctx.addIssue({ code: "custom", path: ["end"], message: "a blocked time must end after it starts" });
  });
export type BlockedTime = z.infer<typeof BlockedTime>;

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

/** error: registering as chosen would break a rule. unknown: can't be
 *  decided, never read it as fine. warning: allowed, but worth saying. */
export const Severity = z.enum(["error", "unknown", "warning"]);
export type Severity = z.infer<typeof Severity>;

export const ScheduleCode = z.enum([
  // errors in a set of sections
  "term_mismatch",
  "term_out_of_range",
  "duplicate_course",
  "unknown_course",
  "time_conflict",
  "blocked_time",
  "credit_cap",
  "credits_out_of_range",
  "not_eligible",
  "not_offered",
  // unknown
  "meeting_time_unknown",
  "possible_conflict",
  "eligibility_unknown",
  "credits_unknown",
  // warnings
  "eligibility_pending",
  "already_held",
  "offering_unconfirmed",
  // why generation found nothing
  "no_sections",
  "pinned_section_unavailable",
  "unknown_times_excluded",
  "courses_always_conflict",
  "no_combination",
  "search_incomplete",
]);
export type ScheduleCode = z.infer<typeof ScheduleCode>;

export const ScheduleIssue = z.strictObject({
  severity: Severity,
  code: ScheduleCode,
  message: z.string().min(1),
  courseIds: z.array(CourseId).optional(),
  classNumbers: z.array(z.string()).optional(),
});
export type ScheduleIssue = z.infer<typeof ScheduleIssue>;

/** What was NOT checked at all. Show these with any result. */
export const ScheduleCaveat = z.strictObject({
  code: z.enum([
    "seats_not_checked",
    "holds_not_checked",
    "restrictions_not_checked",
    "meeting_data_unverified",
    "travel_time_not_checked",
    "credit_limit_not_checked",
    "credit_limit_college_may_differ",
  ]),
  message: z.string().min(1),
});
export type ScheduleCaveat = z.infer<typeof ScheduleCaveat>;

// ---------------------------------------------------------------------------
// Registration check
// ---------------------------------------------------------------------------

export const RegistrationInput = z.strictObject({
  term: Term,
  sections: z.array(Section).min(1),
  blocked: z.array(BlockedTime).optional(),
  /** No default: without one, credits aren't checked and a caveat says so. */
  creditLimit: z.number().positive().optional(),
  /** Hours chosen for variable-credit courses, by course id. */
  chosenCredits: z.record(CourseId, z.number().nonnegative()).optional(),
});
export type RegistrationInput = z.infer<typeof RegistrationInput>;

/** known: every meeting has its time. asynchronous: no set times, as stated by
 *  the source. unknown: something is TBA or missing. */
export const TimesKnown = z.enum(["known", "asynchronous", "unknown"]);
export type TimesKnown = z.infer<typeof TimesKnown>;

export const RegistrationCheck = z
  .strictObject({
    versions: ResultVersions,
    term: Term,
    /** fail: at least one error. unknown: no error, but something couldn't be
     *  checked. pass: nothing found in what WAS checked (see caveats). */
    status: z.enum(["pass", "unknown", "fail"]),
    /** About overlaps only, blocked times included. */
    timeStatus: z.enum(["no_conflict", "unknown", "conflict"]),
    /** Total hours; null when a course's hours aren't known. */
    credits: z.strictObject({ min: z.number(), max: z.number() }).nullable(),
    courses: z.array(
      z.strictObject({
        courseId: CourseId,
        classNumber: z.string().nullable(),
        section: z.string().nullable(),
        /** null: not evaluated (unknown course, or a term not after the
         *  record's current term). */
        eligibility: EligibilityStatus.nullable(),
        times: TimesKnown,
      }),
    ),
    issues: z.array(ScheduleIssue),
    caveats: z.array(ScheduleCaveat),
  })
  .superRefine((r, ctx) => {
    const has = (s: Severity) => r.issues.some((i) => i.severity === s);
    const expected = has("error") ? "fail" : has("unknown") ? "unknown" : "pass";
    if (r.status !== expected)
      ctx.addIssue({ code: "custom", path: ["status"], message: `issues make this "${expected}", not "${r.status}"` });
    const unsure = r.courses.some((c) => c.times === "unknown") || r.issues.some((i) => i.code === "possible_conflict");
    if (r.timeStatus === "no_conflict" && (unsure || r.issues.some((i) => i.code === "time_conflict" || i.code === "blocked_time")))
      ctx.addIssue({ code: "custom", path: ["timeStatus"], message: "can't be conflict-free with unknown or conflicting times" });
  });
export type RegistrationCheck = z.infer<typeof RegistrationCheck>;

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

export const Preferences = z.strictObject({
  earliestStart: ClockTime.optional(),
  latestEnd: ClockTime.optional(),
  daysOff: z.array(Weekday).optional(),
  minimizeGaps: z.boolean().optional(),
});
export type Preferences = z.infer<typeof Preferences>;

export const GenerationRequest = z.strictObject({
  term: Term,
  courses: z
    .array(
      z.strictObject({
        /** Any spelling: "COP 3502C", "cop3502c". */
        course: z.string().min(1),
        /** Keep exactly this section. */
        classNumber: z.string().optional(),
        /** Hours, for a variable-credit course. */
        credits: z.number().nonnegative().optional(),
      }),
    )
    .min(1)
    .max(12),
  // Hard constraints.
  blocked: z.array(BlockedTime).optional(),
  creditLimit: z.number().positive().optional(),
  /** Leave out sections with any unknown meeting time. */
  requireKnownTimes: z.boolean().optional(),
  // Soft preferences: they order results, never remove them.
  preferences: Preferences.optional(),
  maxResults: z.int().min(1).max(100).default(20),
  /** Section placements the search may try. Deterministic. */
  maxSteps: z.int().min(1).max(5_000_000).default(100_000),
});
export type GenerationRequest = z.infer<typeof GenerationRequest>;

/** Lower is better, compared field by field in this order. */
export const ScheduleScore = z.strictObject({
  /** Sections with unknown times. First, so a TBA section can't look ideal
   *  just by having no times to break a preference with. */
  unknownTimeSections: z.int().nonnegative(),
  /** Pairs (of sections, or a section and a blocked time) that may overlap. */
  possibleConflicts: z.int().nonnegative(),
  daysOffMeetings: z.int().nonnegative(),
  minutesOutsideWindow: z.int().nonnegative(),
  /** 0 unless minimizeGaps was asked for. */
  gapMinutes: z.int().nonnegative(),
});
export type ScheduleScore = z.infer<typeof ScheduleScore>;

export const Truncation = z.enum(["result_cap", "step_limit", "time_limit"]);
export type Truncation = z.infer<typeof Truncation>;

export const ScheduleGeneration = z
  .strictObject({
    versions: ResultVersions,
    term: Term,
    /** complete: every feasible schedule is returned. truncated: the result
     *  cap or step limit cut it short. timed_out: the caller's time limit
     *  did. infeasible: none exists among the sections supplied. unknown:
     *  data is missing, so nothing could be decided. */
    status: z.enum(["complete", "truncated", "timed_out", "infeasible", "unknown"]),
    truncation: z.array(Truncation),
    schedules: z.array(
      z.strictObject({
        score: ScheduleScore,
        /** The shared validator's verdict; its courses[] are the sections. */
        check: RegistrationCheck,
      }),
    ),
    /** Feasible schedules seen, including those the cap dropped. */
    feasibleFound: z.int().nonnegative(),
    steps: z.int().nonnegative(),
    /** Why there is no schedule. Empty when there is one. */
    reasons: z.array(ScheduleIssue),
    caveats: z.array(ScheduleCaveat),
  })
  .superRefine((r, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    const expected = r.truncation.includes("time_limit")
      ? "timed_out"
      : r.truncation.length
        ? "truncated"
        : r.schedules.length
          ? "complete"
          : r.reasons.some((i) => i.severity === "error")
            ? "infeasible"
            : "unknown";
    if (r.status !== expected) bad("status", `this result is "${expected}", not "${r.status}"`);
    if (!r.schedules.length && !r.reasons.length) bad("reasons", "an empty result says why");
    if (r.schedules.some((s) => s.check.status === "fail")) bad("schedules", "a generated schedule can't fail the validator");
  });
export type ScheduleGeneration = z.infer<typeof ScheduleGeneration>;
