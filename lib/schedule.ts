import type { BlockedTime, MeetingKind, ScheduleCheck, ScheduleMeeting, Weekday } from "@/lib/api/types"

/* Display helpers for the schedule calendar. No academic logic: times come from the API as-is. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** The calendar only shows Mon–Fri; there is no weekend section. */
export const WEEKDAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI"]

const DAY_NAMES: Record<Weekday, string> = {
  MON: "Monday", TUE: "Tuesday", WED: "Wednesday", THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday",
}

export const KIND_LABEL: Record<MeetingKind, string> = {
  lecture: "Lecture",
  lab: "Lab",
  discussion: "Discussion",
  exam: "Exam",
}

/** "10:40" -> 640 */
export function toMinutes(time: string) {
  const [h, m] = time.split(":").map(Number)
  return h * 60 + m
}

/** "9:35 AM – 10:25 AM" -> "9:35–10:25 AM"; keeps both suffixes when they differ. */
/** "9:35–10:25 AM"; short drops AM/PM ("9:35–10:25") for the grid, whose hour labels already show it. */
export function formatTimeRange(start: string, end: string, short = false) {
  const [a, b] = [formatTime(start), formatTime(end)]
  if (short) return `${a.split(" ")[0]}–${b.split(" ")[0]}`
  const [aTime, aSuffix] = a.split(" ")
  return aSuffix === b.split(" ")[1] ? `${aTime}–${b}` : `${a} – ${b}`
}

/** "13:40" -> "1:40 PM" */
export function formatTime(time: string) {
  const [h, m] = time.split(":").map(Number)
  const suffix = h >= 12 ? "PM" : "AM"
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`
}

/** Today's date in Gainesville, "YYYY-MM-DD". */
export function todayInGainesville(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now)
}

export type CalendarDay = { weekday: Weekday; name: string }

/** The columns of the weekly pattern: Mon–Fri, with no dates, since a schedule covers the whole semester. */
export const WEEK: CalendarDay[] = WEEKDAYS.map((weekday) => ({ weekday, name: DAY_NAMES[weekday] }))

/**
 * "2026-11-19" -> "Thu, Nov 19, 2026". Built by hand: Intl spacing differs
 * between Node and browsers, which breaks hydration. UTC noon, so no time zone
 * can shift the day.
 */
export function formatDay(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`)
  const weekday = Object.values(DAY_NAMES)[(d.getUTCDay() + 6) % 7].slice(0, 3)
  return `${weekday}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`
}

export function meetingsOn(day: Weekday, meetings: ScheduleMeeting[]) {
  return meetings
    .filter((m) => m.time?.day === day)
    .sort((a, b) => toMinutes(a.time!.start) - toMinutes(b.time!.start))
}

/**
 * Side-by-side lanes for overlapping meetings on one day (sorted by start).
 * Only meetings that overlap, directly or through each other, share width:
 * a class alone at its time keeps the full column even if an earlier one
 * that day was split. `count` is the lanes of each meeting's own group.
 */
export function layoutLanes(dayMeetings: ScheduleMeeting[]) {
  const lane = new Map<string, number>()
  const count = new Map<string, number>()
  let group: string[] = []
  let laneEnds: number[] = []
  let groupEnd = -1
  const close = () => group.forEach((id) => count.set(id, Math.max(1, laneEnds.length)))
  for (const m of dayMeetings) {
    const start = toMinutes(m.time!.start)
    const end = toMinutes(m.time!.end)
    if (start >= groupEnd) {
      close()
      group = []
      laneEnds = []
    }
    let i = laneEnds.findIndex((e) => e <= start)
    if (i === -1) i = laneEnds.push(0) - 1
    laneEnds[i] = end
    lane.set(m.id, i)
    group.push(m.id)
    groupEnd = Math.max(start >= groupEnd ? end : groupEnd, end)
  }
  close()
  return { lane, count }
}

/** Saturday and Sunday meetings have no column, so they're listed instead of dropped. */
export function isOffGrid(m: ScheduleMeeting) {
  return m.time !== null && !WEEKDAYS.includes(m.time.day)
}

/** Fully online ("AD") classes needn't have days, times or a room. */
export const isOnline = (delivery: string | null | undefined) => delivery === "AD"

export function dayName(day: Weekday) {
  return DAY_NAMES[day]
}

export function unscheduled(meetings: ScheduleMeeting[]) {
  return meetings.filter((m) => !m.time || isOffGrid(m))
}

/** Full sentence for screen readers, e.g. "COP3503 lecture, Monday 10:40 AM to 11:30 AM, CSE A101". */
export function meetingLabel(m: ScheduleMeeting) {
  const what = `${m.courseCode} ${KIND_LABEL[m.kind].toLowerCase()}`
  if (!m.time) return `${what}, ${m.online ? "online, no set meeting time" : "time to be announced"}`
  const when = `${DAY_NAMES[m.time.day]} ${formatTime(m.time.start)} to ${formatTime(m.time.end)}`
  return `${what}, ${when}, ${m.location ?? (m.online ? "online" : "location to be announced")}`
}

/** A registration-check problem shown on a class block: one word on the block, the full messages in its label. */
export type ClassFlag = { severity: "error" | "unknown"; label: string; messages: string[] }

const FLAG_LABEL: Record<string, string> = {
  time_conflict: "Conflict",
  blocked_time: "Blocked",
  possible_conflict: "Conflict?",
  meeting_time_unknown: "No time",
  not_eligible: "Prereqs",
  eligibility_unknown: "Prereqs?",
  not_offered: "Not offered",
  offering_unconfirmed: "Offered?",
  duplicate_course: "Duplicate",
  unknown_course: "Unknown",
  term_mismatch: "Wrong term",
  credits_unknown: "Credits?",
  credits_out_of_range: "Credits",
}

type Slot = { day: Weekday; start: string; end: string }
const overlaps = (a: Slot, b: Slot) => a.day === b.day && toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end)
const sameCode = (a: string, b: string) => a.replace(/\s/g, "").toUpperCase() === b.replace(/\s/g, "").toUpperCase()

/**
 * The check's class-level problems by meeting id; warnings stay in the panel.
 * Overlaps mark only the meetings that overlap, falling back to every meeting
 * of the class (an exam clash has no weekly block).
 */
export function classFlags(meetings: ScheduleMeeting[], check: ScheduleCheck | null, blocks: BlockedTime[] = []) {
  const flags = new Map<string, ClassFlag>()
  for (const issue of check?.issues ?? []) {
    if (issue.severity === "warning") continue
    const mine = meetings.filter((m) =>
      issue.classNumbers.length ? !!m.classNumber && issue.classNumbers.includes(m.classNumber) : issue.courseCodes.some((c) => sameCode(c, m.courseCode))
    )
    let hit = mine
    if (issue.code === "time_conflict")
      hit = mine.filter((m) => m.time && mine.some((o) => o.classNumber !== m.classNumber && o.time && overlaps(m.time!, o.time)))
    else if (issue.code === "blocked_time") hit = mine.filter((m) => m.time && blocks.some((b) => overlaps(m.time!, b)))
    if (!hit.length) hit = mine
    const label = FLAG_LABEL[issue.code] ?? "Check"
    for (const m of hit) {
      const f = flags.get(m.id)
      if (!f) flags.set(m.id, { severity: issue.severity, label, messages: [issue.message] })
      else {
        f.messages.push(issue.message)
        if (issue.severity === "error" && f.severity !== "error") Object.assign(f, { severity: "error", label })
      }
    }
  }
  return flags
}
