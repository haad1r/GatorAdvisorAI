import { type BlockedTime, type Section, type TimesKnown, type Weekday, weekdayOf } from "./schemas";

/**
 * Do two things occupy the same time? Three answers: they conflict, they
 * don't, or it can't be known (a TBA time, a section with no class meeting
 * data, an exam with no date, dates missing where they matter). Back-to-back is not a conflict: 9:35-10:25 and
 * 10:25-11:15 share no minute. Travel time between rooms isn't judged.
 *
 * Inputs are already schema-parsed (HH:MM times, YYYY-MM-DD dates).
 */

/** One stretch of time something occupies. */
export type Slot = {
  /** A meeting kind, or "blocked". */
  kind: string;
  /** Null: the weekday isn't known. */
  day: Weekday | null;
  /** Minutes after midnight. Null: the time isn't known. */
  start: number | null;
  end: number | null;
  /** First and last date. Null: the whole term. */
  from: string | null;
  to: string | null;
  asynchronous: boolean;
  /** An exam with no date: it may or may not fall in a given week. */
  undatedExam: boolean;
  /** A one-off exam on a known date. */
  datedExam: boolean;
  /** A class with no dates: taken to run the term, but not known to. */
  undatedClass: boolean;
  /** A summer section with no dates: its session (A, B, C) isn't known. */
  unknownSession: boolean;
};

export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function slotsOf(section: Section): Slot[] {
  const base = { from: section.startDate ?? null, to: section.endDate ?? null };
  // Summer term codes end in 5 and hold sub-sessions that don't overlap.
  const summer = section.term.endsWith("5");
  const slots: Slot[] = section.meetings.map((m) => {
    const from = m.examDate ?? m.startDate ?? base.from;
    const exam = m.kind === "exam";
    return {
      kind: m.kind,
      day: m.time?.day ?? (m.examDate ? weekdayOf(m.examDate) : null),
      start: m.time ? toMinutes(m.time.start) : null,
      end: m.time ? toMinutes(m.time.end) : null,
      from,
      to: m.examDate ?? m.endDate ?? base.to,
      asynchronous: m.asynchronous === true,
      undatedExam: exam && !m.examDate && !m.startDate,
      datedExam: exam && Boolean(m.examDate),
      undatedClass: !exam && from === null,
      unknownSession: summer && from === null,
    };
  });
  // No class meeting (nothing at all, or only exams) means the class times
  // are unknown, never that there are none.
  if (!section.meetings.some((m) => m.kind !== "exam"))
    slots.push({
      kind: "lecture",
      day: null,
      start: null,
      end: null,
      ...base,
      asynchronous: false,
      undatedExam: false,
      datedExam: false,
      undatedClass: base.from === null,
      unknownSession: summer && base.from === null,
    });
  return slots;
}

export const blockedSlot = (b: BlockedTime): Slot => ({
  kind: "blocked",
  day: b.day,
  start: toMinutes(b.start),
  end: toMinutes(b.end),
  from: b.startDate ?? null,
  to: b.endDate ?? null,
  asynchronous: false,
  undatedExam: false,
  datedExam: false,
  // The student's own time: with no dates it is every week of the term.
  undatedClass: false,
  unknownSession: false,
});

export function timesKnown(section: Section): TimesKnown {
  const slots = slotsOf(section);
  if (slots.some((s) => !s.asynchronous && s.start === null)) return "unknown";
  return slots.every((s) => s.asynchronous) ? "asynchronous" : "known";
}

const DAY_MS = 86_400_000;

/** Is there a date both run on that falls on `day`? */
function datesMeet(a: Slot, b: Slot, day: Weekday | null): boolean {
  const from = [a.from, b.from].filter((d) => d !== null).sort().at(-1);
  const to = [a.to, b.to].filter((d) => d !== null).sort()[0];
  if (!from || !to) return true;
  if (from > to) return false;
  if (!day) return true;
  // A week or more contains every weekday; a shorter overlap is walked.
  const first = Date.parse(`${from}T12:00:00Z`);
  const days = Math.min(7, (Date.parse(`${to}T12:00:00Z`) - first) / DAY_MS + 1);
  for (let i = 0; i < days; i++)
    if (weekdayOf(new Date(first + i * DAY_MS).toISOString().slice(0, 10)) === day) return true;
  return false;
}

export type Overlap = "conflict" | "unknown" | "none";

export function compareSlots(a: Slot, b: Slot): Overlap {
  // Asynchronous work occupies no particular time.
  if (a.asynchronous || b.asynchronous) return "none";
  if (a.day && b.day && a.day !== b.day) return "none";
  if (!datesMeet(a, b, a.day ?? b.day)) return "none";
  if (a.start === null || a.end === null || b.start === null || b.end === null) return "unknown";
  if (a.start >= b.end || b.start >= a.end) return "none";
  if (a.undatedExam || b.undatedExam) return "unknown";
  // A class with no dates may have ended before a finals-week exam.
  if ((a.datedExam && b.undatedClass) || (b.datedExam && a.undatedClass)) return "unknown";
  // Two summer sections, one of unknown session: possibly different sessions.
  // Against a blocked time it stays definite, because that is every week.
  if (a.kind !== "blocked" && b.kind !== "blocked" && (a.unknownSession || b.unknownSession)) return "unknown";
  return "conflict";
}

export type Comparison = {
  status: "conflict" | "no_conflict" | "unknown";
  /** The slot pairs that definitely overlap. */
  overlaps: { a: Slot; b: Slot }[];
  /** Both times are known and overlap, but missing dates leave open whether
   *  they ever meet: a possible conflict. */
  possible: boolean;
};

/** A definite overlap decides; otherwise any unknown pair keeps it unknown. */
export function compareSlotLists(left: readonly Slot[], right: readonly Slot[]): Comparison {
  const overlaps: Comparison["overlaps"] = [];
  let unknown = false;
  let possible = false;
  for (const a of left)
    for (const b of right) {
      const o = compareSlots(a, b);
      if (o === "conflict") overlaps.push({ a, b });
      if (o !== "unknown") continue;
      unknown = true;
      if (a.start !== null && b.start !== null) possible = true;
    }
  return { status: overlaps.length ? "conflict" : unknown ? "unknown" : "no_conflict", overlaps, possible };
}

/** Two sections. Sections of different terms never conflict. */
export function compareSections(a: Section, b: Section): Comparison {
  if (a.term !== b.term) return { status: "no_conflict", overlaps: [], possible: false };
  return compareSlotLists(slotsOf(a), slotsOf(b));
}

/** A section against the student's blocked times (taken to be in its term). */
export function compareWithBlocked(section: Section, blocked: readonly BlockedTime[]): Comparison {
  return compareSlotLists(slotsOf(section), blocked.map(blockedSlot));
}

const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const DAY_NAMES: Record<Weekday, string> = {
  MON: "Monday", TUE: "Tuesday", WED: "Wednesday", THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday",
};

/** "Monday 09:35-10:25", for a slot with a known time. */
export const slotLabel = (s: Slot) => `${DAY_NAMES[s.day!]} ${clock(s.start!)}-${clock(s.end!)}`;
