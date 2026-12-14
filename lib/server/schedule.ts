import "server-only"
import { listColors } from "@/lib/server/course-colors"
import { withColors } from "@/lib/course-colors"
import { db } from "@/lib/server/db"
import { getEngine } from "@/lib/server/engine"
import { ratingsFor } from "@/lib/server/courses"
import { openTerms } from "@/lib/server/schedules"
import { listDetails } from "@/lib/server/class-details"
import { readCoursework, toCoursework } from "@/lib/server/coursework"
import { termName } from "@/lib/server/audit-view"
import { termInSession } from "@/lib/server/term-dates"
import { isOnline } from "@/lib/schedule"
import { byExamDate, weekdayOf } from "@/lib/schedules"
import { codeOfTerm, termOfScheduleCode } from "@/lib/terms"
import { toCourseId } from "@/lib/engines/schemas/common"
import type { MeetingKind, ScheduleMeeting, TermSchedule, Weekday } from "@/lib/api/types"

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

/** The student's primary schedule for one semester (`requested`, else the current one): weekly meetings and dated exams, in their course colours. */
export async function termSchedule(userId: string, requested: string | null): Promise<TermSchedule> {
  const [result, colors] = await Promise.all([primarySchedule(userId, requested), listColors(userId).catch(() => ({}))])
  return { ...result, meetings: withColors(result.meetings, colors) }
}

async function primarySchedule(userId: string, requested: string | null): Promise<TermSchedule> {
  const current = codeOfTerm(termName(termInSession(new Date())))
  const code = requested ?? current

  const [open, mine] = await Promise.all([openTerms(), db().from("schedules").select("id, term, is_primary").eq("user_id", userId)])
  if (mine.error) throw mine.error
  const schedules = (mine.data ?? []) as { id: string; term: string; is_primary: boolean }[]
  const codes = [...new Set([current, code, ...open.map((t) => t.code), ...schedules.map((s) => s.term)])].sort()
  const result: TermSchedule = {
    termCode: code,
    term: termOfScheduleCode(code),
    terms: codes.map((c) => ({ code: c, name: termOfScheduleCode(c) })),
    meetings: [],
    exams: [],
  }

  const schedule = schedules.find((s) => s.term === code && s.is_primary)
  if (!schedule) return fromClassDetails(userId, result)

  const sections = await db().from("schedule_sections").select("id, course_code, class_number, section").eq("user_id", userId).eq("schedule_id", schedule.id)
  if (sections.error) throw sections.error
  const rows = (sections.data ?? []) as SectionRow[]
  if (!rows.length) return fromClassDetails(userId, result)

  const meetings = await db()
    .from("schedule_meetings")
    .select("id, schedule_section_id, kind, day, start_time, end_time, exam_date, location, online")
    .eq("user_id", userId)
    .in("schedule_section_id", rows.map((r) => r.id))
  if (meetings.error) throw meetings.error

  const classNumbers = rows.map((r) => r.class_number).filter((n): n is string => !!n)
  const offered = classNumbers.length
    ? await db().schema("catalog").from("sections").select("class_number, instructors, delivery").eq("term", code).in("class_number", classNumbers)
    : { data: [], error: null }
  if (offered.error) throw offered.error
  const published = offered.data as { class_number: string; instructors: string[]; delivery?: string | null }[]
  const teachers = new Map(published.map((s) => [s.class_number, s.instructors]))
  const deliveries = new Map(published.map((s) => [s.class_number, s.delivery]))
  const ratings = await ratingsFor([...new Set([...teachers.values()].flat())])

  const { catalog } = getEngine()
  const byId = new Map(rows.map((r) => [r.id, r]))
  const describe = (section: SectionRow) => ({
    courseCode: section.course_code,
    title: catalog.courses[toCourseId(section.course_code)]?.name ?? section.course_code,
    section: section.section ?? "",
    classNumber: section.class_number,
    instructors: (section.class_number ? (teachers.get(section.class_number) ?? []) : []).map((name) => ({ name, rating: ratings.get(name) ?? null })),
  })

  const all = (meetings.data ?? []) as MeetingRow[]
  for (const m of all) {
    // An exam's day comes from its date; it is listed by date, never repeated weekly.
    const day = m.kind !== "exam" ? m.day : m.exam_date ? weekdayOf(m.exam_date) : null
    const start = hhmm(m.start_time)
    const end = hhmm(m.end_time)
    const meeting: ScheduleMeeting = {
      ...describe(byId.get(m.schedule_section_id)!),
      id: m.id,
      kind: m.kind,
      time: day && start && end ? { day, start, end } : null,
      location: m.location,
      online: m.online,
    }
    if (m.kind === "exam") result.exams.push({ ...meeting, date: m.exam_date })
    else result.meetings.push(meeting)
  }
  result.exams.sort(byExamDate)

  // A class with no weekly meetings (online, or not announced) is still listed.
  const weekly = new Set(all.filter((m) => m.kind !== "exam").map((m) => m.schedule_section_id))
  for (const section of rows.filter((r) => !weekly.has(r.id))) {
    result.meetings.push({
      ...describe(section),
      id: `${section.id}-none`,
      kind: "lecture",
      time: null,
      location: null,
      online: isOnline(section.class_number ? deliveries.get(section.class_number) : null),
    })
  }
  return result
}

/**
 * A term with no saved schedule: the UF classes on the student's record that
 * term (a W left out), and any class with times entered from the plan, with
 * those times.
 */
async function fromClassDetails(userId: string, result: TermSchedule): Promise<TermSchedule> {
  const [details, read] = await Promise.all([listDetails(userId, result.termCode), readCoursework(userId)])
  const onRecord =
    "snapshot" in read
      ? toCoursework(read.snapshot)
          .rows.filter((r) => r.source === "uf" && r.term === result.term && r.grade !== "W")
          .map((r) => r.courseCode)
      : []
  const { catalog } = getEngine()
  for (const courseCode of [...new Set([...onRecord, ...details.map((d) => d.courseCode)])].sort()) {
    const detail = details.find((d) => d.courseCode === courseCode)
    const about = {
      courseCode,
      title: catalog.courses[toCourseId(courseCode)]?.name ?? courseCode,
      section: detail?.section ?? "",
      classNumber: detail?.classNumber ?? null,
      instructors: detail?.instructors ?? [],
    }
    const meetings = detail?.meetings ?? []
    meetings.forEach((m, i) => {
      const day = m.kind !== "exam" ? m.day : m.examDate ? weekdayOf(m.examDate) : null
      const meeting: ScheduleMeeting = {
        ...about,
        id: `${courseCode}-${i}`,
        kind: m.kind,
        time: day && m.start && m.end ? { day, start: m.start, end: m.end } : null,
        location: m.location,
        online: m.online,
      }
      if (m.kind === "exam") result.exams.push({ ...meeting, date: m.examDate })
      else result.meetings.push(meeting)
    })
    if (!meetings.some((m) => m.kind !== "exam"))
      result.meetings.push({ ...about, id: `${courseCode}-none`, kind: "lecture", time: null, location: null, online: isOnline(detail?.delivery ?? null) })
  }
  result.exams.sort(byExamDate)
  return result
}
