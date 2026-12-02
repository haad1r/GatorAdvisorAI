import "server-only"
import { db } from "@/lib/server/db"
import { getEngine } from "@/lib/server/engine"
import { ratingsFor } from "@/lib/server/courses"
import { isOnline } from "@/lib/schedule"
import { toCourseId } from "@/lib/engines/schemas/common"
import type { MeetingKind, ScheduleMeeting, WeekSchedule, Weekday } from "@/lib/api/types"

const DAYS: Weekday[] = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]

/** The term a week falls in, the same rule as the mock: Jan-Apr spring, May-Jul summer, Aug-Dec fall. */
export function termOfWeek(weekStart: string) {
  const [year, month] = weekStart.split("-").map(Number)
  const season = month <= 4 ? "spring" : month <= 7 ? "summer" : "fall"
  const digit = { spring: "1", summer: "5", fall: "8" }[season]
  return { code: `2${String(year % 100).padStart(2, "0")}${digit}`, name: `${season[0].toUpperCase()}${season.slice(1)} ${year}` }
}

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)

type SectionRow = { id: string; course_code: string; class_number: string | null; section: string | null }
type MeetingRow = {
  id: string
  schedule_section_id: string
  kind: MeetingKind
  day: Weekday | null
  start_time: string | null
  end_time: string | null
  exam_date: string | null
  location: string | null
  online: boolean
}

/** The student's primary schedule for the term containing `weekStart` (a Monday), as one week of meetings. */
export async function weekSchedule(userId: string, weekStart: string): Promise<WeekSchedule> {
  const term = termOfWeek(weekStart)
  const empty: WeekSchedule = { termCode: term.code, term: term.name, weekStart, meetings: [] }

  const schedule = await db().from("schedules").select("id").eq("user_id", userId).eq("term", term.code).eq("is_primary", true).maybeSingle()
  if (schedule.error) throw schedule.error
  if (!schedule.data) return empty

  const sections = await db().from("schedule_sections").select("id, course_code, class_number, section").eq("user_id", userId).eq("schedule_id", schedule.data.id)
  if (sections.error) throw sections.error
  const rows = (sections.data ?? []) as SectionRow[]
  if (!rows.length) return empty

  const meetings = await db()
    .from("schedule_meetings")
    .select("id, schedule_section_id, kind, day, start_time, end_time, exam_date, location, online")
    .eq("user_id", userId)
    .in("schedule_section_id", rows.map((r) => r.id))
  if (meetings.error) throw meetings.error

  const classNumbers = rows.map((r) => r.class_number).filter((n): n is string => !!n)
  const offered = classNumbers.length
    ? await db().schema("catalog").from("sections").select("class_number, instructors, delivery").eq("term", term.code).in("class_number", classNumbers)
    : { data: [], error: null }
  if (offered.error) throw offered.error
  const published = offered.data as { class_number: string; instructors: string[]; delivery?: string | null }[]
  const teachers = new Map(published.map((s) => [s.class_number, s.instructors]))
  const deliveries = new Map(published.map((s) => [s.class_number, s.delivery]))
  const ratings = await ratingsFor([...new Set([...teachers.values()].flat())])

  const weekEnd = addDays(weekStart, 6)
  const { catalog } = getEngine()
  const byId = new Map(rows.map((r) => [r.id, r]))

  const out: ScheduleMeeting[] = []
  for (const m of (meetings.data ?? []) as MeetingRow[]) {
    // An exam shows only in its own week; weekly meetings show every week of the term.
    if (m.kind === "exam" && (!m.exam_date || m.exam_date < weekStart || m.exam_date > weekEnd)) continue
    const section = byId.get(m.schedule_section_id)!
    const day = m.exam_date ? DAYS[new Date(`${m.exam_date}T12:00:00Z`).getUTCDay()] : m.day
    const start = hhmm(m.start_time)
    const end = hhmm(m.end_time)
    out.push({
      id: m.id,
      courseCode: section.course_code,
      title: catalog.courses[toCourseId(section.course_code)]?.name ?? section.course_code,
      section: section.section ?? "",
      classNumber: section.class_number,
      kind: m.kind,
      time: day && start && end ? { day, start, end } : null,
      location: m.location,
      online: m.online,
      instructors: (section.class_number ? (teachers.get(section.class_number) ?? []) : []).map((name) => ({ name, rating: ratings.get(name) ?? null })),
    })
  }

  // A class with no weekly meetings (online, or not announced) is still listed.
  const weekly = new Set(((meetings.data ?? []) as MeetingRow[]).filter((m) => m.kind !== "exam").map((m) => m.schedule_section_id))
  for (const section of rows.filter((r) => !weekly.has(r.id))) {
    out.push({
      id: `${section.id}-none`,
      courseCode: section.course_code,
      title: catalog.courses[toCourseId(section.course_code)]?.name ?? section.course_code,
      section: section.section ?? "",
      classNumber: section.class_number,
      kind: "lecture",
      time: null,
      location: null,
      online: isOnline(section.class_number ? deliveries.get(section.class_number) : null),
      instructors: (section.class_number ? (teachers.get(section.class_number) ?? []) : []).map((name) => ({ name, rating: ratings.get(name) ?? null })),
    })
  }
  return { ...empty, meetings: out }
}
