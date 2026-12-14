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

type Issue = ScheduleCheck["issues"][number]
export type Severity = Issue["severity"]

/** Plain names for the check's issue codes, used on the focus cards and in the panel. */
export const ISSUE_TITLE: Record<string, string> = {
  time_conflict: "Time conflict",
  blocked_time: "During a blocked time",
  possible_conflict: "Might overlap",
  meeting_time_unknown: "Meeting time missing",
  not_eligible: "Prerequisites not met",
  eligibility_unknown: "Prerequisites couldn't be checked",
  eligibility_pending: "Eligible once current courses finish",
  not_offered: "Not offered this semester",
  offering_unconfirmed: "Offering not confirmed",
  already_held: "Already taken",
  duplicate_course: "Chosen twice",
  unknown_course: "Not in the catalog",
  term_mismatch: "Section from another semester",
  credits_unknown: "Credits unknown",
  credits_out_of_range: "Credits don't match",
  credit_cap: "Over the credit limit",
  term_out_of_range: "Semester can't be checked",
}
export const issueTitle = (code: string) => ISSUE_TITLE[code] ?? "Worth checking"

export type IssueItem = { severity: Severity; title: string; message: string }
/** The check's findings about one class: an icon on its block that opens them. */
export type ClassFlag = { severity: Severity; items: IssueItem[] }
/** Classes that overlap, drawn as one box behind them; its icon holds every finding about them. */
export type ConflictBox = { id: string; day: Weekday; start: string; end: string; meetingIds: string[]; items: IssueItem[] }
export type CheckMarks = { flags: Map<string, ClassFlag>; conflicts: ConflictBox[] }

const RANK: Record<Severity, number> = { error: 2, unknown: 1, warning: 0 }
type Slot = { day: Weekday; start: string; end: string }
const overlaps = (a: Slot, b: Slot) => a.day === b.day && toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end)
const sameCode = (a: string, b: string) => a.replace(/\s/g, "").toUpperCase() === b.replace(/\s/g, "").toUpperCase()
const item = (i: Issue): IssueItem => ({ severity: i.severity, title: issueTitle(i.code), message: i.message })

/**
 * Where the check's findings go on the week. Overlapping classes share a
 * conflict box; everything else is an icon on the class it is about.
 * Findings with no class (credit limit) stay in the panel only.
 */
export function checkMarks(meetings: ScheduleMeeting[], check: ScheduleCheck | null, blocks: BlockedTime[] = []): CheckMarks {
  const flags = new Map<string, ClassFlag>()
  const clashing = new Map<string, Set<Issue>>()
  const flag = (m: ScheduleMeeting, i: Issue) => {
    const f = flags.get(m.id) ?? { severity: i.severity, items: [] }
    if (RANK[i.severity] > RANK[f.severity]) f.severity = i.severity
    f.items.push(item(i))
    flags.set(m.id, f)
  }
  for (const i of check?.issues ?? []) {
    const mine = meetings.filter((m) =>
      i.classNumbers.length ? !!m.classNumber && i.classNumbers.includes(m.classNumber) : i.courseCodes.some((c) => sameCode(c, m.courseCode))
    )
    if (i.code === "time_conflict") {
      const hit = mine.filter((m) => m.time && mine.some((o) => o.classNumber !== m.classNumber && o.time && overlaps(m.time!, o.time)))
      hit.forEach((m) => clashing.set(m.id, (clashing.get(m.id) ?? new Set()).add(i)))
      // An exam clash has no weekly block to box.
      if (!hit.length) mine.forEach((m) => flag(m, i))
      continue
    }
    const hit = i.code === "blocked_time" ? mine.filter((m) => m.time && blocks.some((b) => overlaps(m.time!, b))) : []
    ;(hit.length ? hit : mine).forEach((m) => flag(m, i))
  }

  const conflicts: ConflictBox[] = []
  const boxed = meetings.filter((m) => clashing.has(m.id)).sort((a, b) => a.time!.day.localeCompare(b.time!.day) || toMinutes(a.time!.start) - toMinutes(b.time!.start))
  for (const m of boxed) {
    const box = conflicts.at(-1)
    if (box && box.day === m.time!.day && toMinutes(m.time!.start) < toMinutes(box.end)) {
      box.meetingIds.push(m.id)
      if (toMinutes(m.time!.end) > toMinutes(box.end)) box.end = m.time!.end
    } else conflicts.push({ id: `conflict-${m.id}`, day: m.time!.day, start: m.time!.start, end: m.time!.end, meetingIds: [m.id], items: [] })
  }
  for (const box of conflicts) {
    const issues = new Set(box.meetingIds.flatMap((id) => [...clashing.get(id)!]))
    box.items = [...issues].map(item)
    // A boxed class is too narrow for its own icon: its other findings join the box's.
    for (const id of box.meetingIds) {
      for (const i of flags.get(id)?.items ?? []) if (!box.items.some((x) => x.message === i.message)) box.items.push(i)
      flags.delete(id)
    }
  }
  return { flags, conflicts }
}
