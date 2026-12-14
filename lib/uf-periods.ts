import type { MeetingEntry, MeetingKind, Weekday } from "@/lib/api/types"
import { MAX_MEETINGS, emptyMeeting } from "@/lib/schedules"

/*
 * UF's class periods, so a student can say "MWF period 3" and get clock times.
 * Source: https://www.handbook.aa.ufl.edu/teaching (Academic Affairs handbook,
 * class periods), read 2026-12-02. Times are 24h, Gainesville time.
 * The summer table on that page covers Summer A, B and C; Summer C classes
 * meet 65 minutes inside the 75-minute period. The registrar's published
 * schedule is the authority for any one section, so the form still lets the
 * student type times freely.
 */

export type PeriodTable = "fall-spring" | "summer"
export type ClassPeriod = { period: string; start: string; end: string }

export const PERIODS: Record<PeriodTable, readonly ClassPeriod[]> = {
  "fall-spring": [
    { period: "1", start: "07:25", end: "08:15" },
    { period: "2", start: "08:30", end: "09:20" },
    { period: "3", start: "09:35", end: "10:25" },
    { period: "4", start: "10:40", end: "11:30" },
    { period: "5", start: "11:45", end: "12:35" },
    { period: "6", start: "12:50", end: "13:40" },
    { period: "7", start: "13:55", end: "14:45" },
    { period: "8", start: "15:00", end: "15:50" },
    { period: "9", start: "16:05", end: "16:55" },
    { period: "10", start: "17:10", end: "18:00" },
    { period: "11", start: "18:15", end: "19:05" },
    { period: "E1", start: "19:20", end: "20:10" },
    { period: "E2", start: "20:20", end: "21:10" },
    { period: "E3", start: "21:20", end: "22:10" },
  ],
  summer: [
    { period: "1", start: "08:00", end: "09:15" },
    { period: "2", start: "09:30", end: "10:45" },
    { period: "3", start: "11:00", end: "12:15" },
    { period: "4", start: "12:30", end: "13:45" },
    { period: "5", start: "14:00", end: "15:15" },
    { period: "6", start: "15:30", end: "16:45" },
    { period: "7", start: "17:00", end: "18:15" },
    { period: "E1", start: "19:00", end: "20:15" },
    { period: "E2", start: "20:30", end: "21:45" },
  ],
}

/** Day letters as UF writes them: M T W R F S. */
export const DAY_LETTERS: { letter: string; day: Weekday; name: string }[] = [
  { letter: "M", day: "MON", name: "Monday" },
  { letter: "T", day: "TUE", name: "Tuesday" },
  { letter: "W", day: "WED", name: "Wednesday" },
  { letter: "R", day: "THU", name: "Thursday" },
  { letter: "F", day: "FRI", name: "Friday" },
  { letter: "S", day: "SAT", name: "Saturday" },
]

/** Term codes end in 1 spring, 5 summer, 8 fall. */
export function periodTableFor(termCode: string): PeriodTable {
  return termCode[3] === "5" ? "summer" : "fall-spring"
}

export type PeriodTimes = { ok: true; start: string; end: string } | { ok: false; error: string }

const find = (table: PeriodTable, label: string) => PERIODS[table].findIndex((p) => p.period === label.trim().toUpperCase())
const chart = (table: PeriodTable) => (table === "summer" ? "summer" : "fall and spring")

/** Start of the first period to end of the last; a lone period when `through` is empty. */
export function periodTimes(table: PeriodTable, from: string, through = ""): PeriodTimes {
  if (!from.trim()) return { ok: false, error: "Choose a class period." }
  const a = find(table, from)
  if (a < 0) return { ok: false, error: `Period ${from.trim().toUpperCase()} isn't in the ${chart(table)} chart.` }
  const b = through.trim() ? find(table, through) : a
  if (b < 0) return { ok: false, error: `Period ${through.trim().toUpperCase()} isn't in the ${chart(table)} chart.` }
  if (b < a) return { ok: false, error: "The last period has to come after the first." }
  const list = PERIODS[table]
  return { ok: true, start: list[a].start, end: list[b].end }
}

export type PeriodFill = { table: PeriodTable; kind: MeetingKind; days: Weekday[]; from: string; through?: string; location?: string; online?: boolean }

/**
 * Adds one meeting per chosen day. Existing meetings stay (exact duplicates are
 * not added twice); a blank to-be-announced row is used up first.
 */
export function addPeriodMeetings(existing: MeetingEntry[], fill: PeriodFill): { ok: true; meetings: MeetingEntry[] } | { ok: false; error: string } {
  const days = DAY_LETTERS.map((d) => d.day).filter((d) => fill.days.includes(d))
  // Online with no days or period: one online meeting with no set times.
  if (fill.online && days.length === 0 && !fill.from.trim()) {
    if (existing.some((m) => m.kind === fill.kind && m.online && !m.day)) return { ok: true, meetings: existing }
    if (existing.length >= MAX_MEETINGS) return { ok: false, error: `A class can have up to ${MAX_MEETINGS} meeting times. Remove one first.` }
    return { ok: true, meetings: [...existing, { ...emptyMeeting(), kind: fill.kind, online: true, location: fill.location?.trim() || null }] }
  }
  if (days.length === 0) return { ok: false, error: fill.online ? "Choose the days, or leave the period empty for online with no set times." : "Choose at least one day." }
  const t = periodTimes(fill.table, fill.from, fill.through)
  if (!t.ok) return t
  const blank = (m: MeetingEntry) => m.kind !== "exam" && !m.day && !m.start && !m.end && !m.location && !m.online
  const kept = existing.filter((m) => !blank(m))
  const location = fill.location?.trim() || null
  const same = (m: MeetingEntry, day: Weekday | null) => m.kind === fill.kind && m.day === day && m.start === t.start && m.end === t.end
  const fresh = days
    .filter((day) => !kept.some((m) => same(m, day)))
    .map((day): MeetingEntry => ({ ...emptyMeeting(), kind: fill.kind, day, start: t.start, end: t.end, location, online: !!fill.online }))
  // A time that's already listed takes the room (and online) instead of being added twice.
  const placed =
    location || fill.online ? kept.map((m) => (days.some((day) => same(m, day)) ? { ...m, ...(location && { location }), ...(fill.online && { online: true }) } : m)) : kept
  if (kept.length + fresh.length > MAX_MEETINGS) return { ok: false, error: `A class can have up to ${MAX_MEETINGS} meeting times. Remove one first.` }
  return { ok: true, meetings: [...placed, ...fresh] }
}
