import type { FieldErrors } from "@/lib/forms"
import type { ClassDetailSave, MeetingEntry, SavedSchedule, ScheduleExam, ScheduleMeeting, ScheduleSave, Weekday } from "@/lib/api/types"
import type { BlockedTime as EngineBlocked, Meeting, Section } from "@/lib/engines/schedule/schemas"
import { parseCourseId, type Term } from "@/lib/engines/schemas/common"
import { isOnline, toMinutes } from "@/lib/schedule"

/*
 * The schedule builder's rules, checked the same way by the page, the mock
 * and PUT /api/schedules/:id (and again by the database). Display helpers
 * only: no conflict or registration checks.
 */

export const MAX_SCHEDULES = 10
export const MAX_SECTIONS = 12
export const MAX_MEETINGS = 8
export const MAX_BLOCKS = 20
export const MAX_NAME = 60
export const MAX_LABEL = 40
export const MAX_LOCATION = 60

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const CLASS_NUMBER = /^\d{1,6}$/
export const DAYS: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]
const KINDS = ["lecture", "lab", "discussion", "exam"]

function validDate(s: string) {
  if (!DATE.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** The weekday of a "YYYY-MM-DD" date. */
export function weekdayOf(date: string): Weekday {
  return DAYS[(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7]
}

export function emptyMeeting(): MeetingEntry {
  return { kind: "lecture", day: null, start: null, end: null, examDate: null, location: null, online: false }
}

export function scheduleNameError(name: string) {
  const n = name.trim().length
  return n === 0 ? "Give the schedule a name." : n > MAX_NAME ? `Keep the name to ${MAX_NAME} characters.` : null
}

function timeErrors(start: string | null, end: string | null, add: (field: string, msg: string) => void) {
  if (start && !TIME.test(start)) add("start", "Use a time like 09:35.")
  if (end && !TIME.test(end)) add("end", "Use a time like 10:25.")
  if (!!start !== !!end) add(start ? "end" : "start", "Enter both the start and end time, or neither.")
  if (start && end && TIME.test(start) && TIME.test(end) && toMinutes(end) <= toMinutes(start)) add("end", "End after the start time.")
}

/** The rules for one class's meetings, shared by schedules and class details. `key` is "sections.0.meetings". */
function meetingErrors(meetings: MeetingEntry[], key: string, add: (key: string, msg: string) => void) {
  if (meetings.length > MAX_MEETINGS) add(key, `Keep it to ${MAX_MEETINGS} meetings per class.`)
  meetings.forEach((m, j) => {
    const addM = (f: string, msg: string) => add(`${key}.${j}.${f}`, msg)
    if (!KINDS.includes(m?.kind)) return addM("kind", "Choose lecture, lab, discussion or exam.")
    timeErrors(m.start, m.end, addM)
    if (m.kind === "exam") {
      if (!m.examDate) addM("examDate", "Enter the exam date.")
      else if (!validDate(m.examDate)) addM("examDate", "Use a date like 2027-02-17.")
      if (m.day) addM("day", "An exam's day comes from its date.")
    } else {
      if (m.examDate) addM("examDate", "Only exams have a date.")
      if (m.day && !DAYS.includes(m.day)) addM("day", "Choose a day.")
      if (m.start && !m.day) addM("day", "Choose the day it meets.")
      if (m.day && !m.start) addM("start", "Enter the times, or leave the day empty if it's to be announced.")
    }
    if (m.location && m.location.length > MAX_LOCATION) addM("location", `Keep the location to ${MAX_LOCATION} characters.`)
    if (typeof m.online !== "boolean") addM("online", "Say whether it's online.")
  })
}

export const MAX_INSTRUCTOR = 80

export function validateClassDetail(d: Partial<ClassDetailSave> | null | undefined): FieldErrors {
  const errors: FieldErrors = {}
  const add = (key: string, msg: string) => (errors[key] ??= []).push(msg)
  if (typeof d?.term !== "string" || !/^\d{4}$/.test(d.term)) add("term", "Choose a term.")
  if (typeof d?.courseCode !== "string" || !/^[A-Z]{3}\d{4}[A-Z]?$/.test(d.courseCode)) add("courseCode", "Send a course code.")
  if (d?.classNumber !== null && (typeof d?.classNumber !== "string" || !CLASS_NUMBER.test(d.classNumber))) add("classNumber", "Choose a section from the schedule.")
  if (!Array.isArray(d?.meetings)) add("meetings", "Send the meetings as a list.")
  else meetingErrors(d.meetings, "meetings", add)
  const teacher = d?.instructor
  if (teacher != null && (typeof teacher !== "string" || !teacher.trim() || teacher.trim().length > MAX_INSTRUCTOR)) add("instructor", `Keep the teacher's name to ${MAX_INSTRUCTOR} characters.`)
  else if (teacher && d?.classNumber) add("instructor", "The section you picked already names the teacher.")
  return errors
}

export function validateScheduleSave(s: ScheduleSave): FieldErrors {
  const errors: FieldErrors = {}
  const add = (key: string, msg: string) => (errors[key] ??= []).push(msg)

  const nameError = typeof s.name === "string" ? scheduleNameError(s.name) : "Give the schedule a name."
  if (nameError) add("name", nameError)
  if (!Array.isArray(s.sections) || !Array.isArray(s.blocks)) {
    add("sections", "Send the sections and blocked times as lists.")
    return errors
  }
  if (s.sections.length > MAX_SECTIONS) add("sections", `A schedule can have up to ${MAX_SECTIONS} classes.`)
  if (s.blocks.length > MAX_BLOCKS) add("blocks", `Keep it to ${MAX_BLOCKS} blocked times.`)

  const seen = new Set<string>()
  s.sections.forEach((section, i) => {
    const k = `sections.${i}`
    if (typeof section?.classNumber !== "string" || !CLASS_NUMBER.test(section.classNumber)) add(`${k}.classNumber`, "Choose a section from the schedule.")
    else if (seen.has(section.classNumber)) add(`${k}.classNumber`, "This section is already in the schedule.")
    else seen.add(section.classNumber)
    if (!Array.isArray(section?.meetings)) return add(`${k}.meetings`, "Send the meetings as a list.")
    meetingErrors(section.meetings, `${k}.meetings`, add)
  })

  s.blocks.forEach((b, i) => {
    const addB = (f: string, msg: string) => add(`blocks.${i}.${f}`, msg)
    if (typeof b?.label !== "string" || b.label.length > MAX_LABEL) addB("label", `Keep the label to ${MAX_LABEL} characters.`)
    if (!DAYS.includes(b?.day)) addB("day", "Choose a day.")
    if (!b?.start) addB("start", "Enter the start time.")
    if (!b?.end) addB("end", "Enter the end time.")
    timeErrors(b?.start || null, b?.end || null, addB)
  })

  return errors
}

/** What a save sends, from a schedule as loaded. */
export function toSave(s: SavedSchedule): ScheduleSave {
  return {
    version: s.version,
    name: s.name,
    sections: s.sections.map((x) => ({ classNumber: x.classNumber, meetings: x.meetings })),
    blocks: s.blocks,
  }
}

/** A schedule's weekly meetings in the calendar's shape, for previews. Exams are left out. */
export function weeklyMeetings(s: Pick<SavedSchedule, "sections">): ScheduleMeeting[] {
  return s.sections.flatMap((section) => {
    const weekly = section.meetings.filter((m) => m.kind !== "exam")
    // A class with no weekly times is still listed: online, or to be announced.
    const listed = weekly.length ? weekly : [{ ...emptyMeeting(), online: isOnline(section.delivery) }]
    return listed.map((m, i) => ({
        id: `${section.classNumber}-${i}`,
        courseCode: section.courseCode,
        title: section.title,
        section: section.section,
        classNumber: section.classNumber,
        kind: m.kind,
        time: m.day && m.start && m.end ? { day: m.day, start: m.start, end: m.end } : null,
        location: m.location,
        online: m.online,
        instructors: section.instructors,
    }))
  })
}

/** Oldest first; an exam without a date goes last. */
export function byExamDate(a: ScheduleExam, b: ScheduleExam) {
  const key = (e: ScheduleExam) => `${e.date ?? "9999"} ${e.time?.start ?? ""}`
  return key(a).localeCompare(key(b))
}

/** A schedule's exams, in date order. */
export function scheduleExams(s: Pick<SavedSchedule, "sections">): ScheduleExam[] {
  return s.sections
    .flatMap((section) =>
      section.meetings
        .filter((m) => m.kind === "exam")
        .map((m, i) => ({
          id: `${section.classNumber}-exam-${i}`,
          courseCode: section.courseCode,
          title: section.title,
          section: section.section,
          classNumber: section.classNumber,
          kind: m.kind,
          time: m.examDate && m.start && m.end ? { day: weekdayOf(m.examDate), start: m.start, end: m.end } : null,
          location: m.location,
          online: m.online,
          instructors: section.instructors,
          date: m.examDate,
        }))
    )
    .sort(byExamDate)
}

export type ScheduleFacts = {
  classes: number
  /** Days with a timed weekly meeting, in week order. */
  days: Weekday[]
  earliest: string | null
  latest: string | null
  /** Weekly minutes of timed meetings. */
  minutes: number
  /** Weekly meetings with no time (TBA or asynchronous). */
  untimed: number
  blocks: number
}

/** Plain facts for comparing schedules side by side. Deliberately no conflict checks (#5's owner decides those). */
export function scheduleFacts(s: Pick<SavedSchedule, "sections" | "blocks">): ScheduleFacts {
  const meetings = weeklyMeetings(s)
  const timed = meetings.filter((m) => m.time).map((m) => m.time!)
  const days = DAYS.filter((d) => timed.some((t) => t.day === d))
  const sortedStarts = timed.map((t) => t.start).sort()
  const sortedEnds = timed.map((t) => t.end).sort()
  return {
    classes: s.sections.length,
    days,
    earliest: sortedStarts[0] ?? null,
    latest: sortedEnds.at(-1) ?? null,
    minutes: timed.reduce((sum, t) => sum + toMinutes(t.end) - toMinutes(t.start), 0),
    untimed: meetings.length - timed.length,
    blocks: s.blocks.length,
  }
}

const SEASON = { "1": "spring", "5": "summer", "8": "fall" } as const

/** "2271" -> { season: "spring", year: 2027 }. */
export function termOfCode(code: string): Term {
  return { season: SEASON[code[3] as keyof typeof SEASON], year: 2000 + Number(code.slice(1, 3)) }
}

/* The schedule engine's inputs (lib/engines/schedule, Haadi's). */

/** A meeting as the student entered it, in the engine's shape. An exam's day is its date's. */
export function toEngineMeeting(m: MeetingEntry): Meeting {
  const day = m.kind === "exam" ? (m.examDate ? weekdayOf(m.examDate) : null) : m.day
  return {
    kind: m.kind,
    time: day && m.start && m.end ? { day, start: m.start, end: m.end } : null,
    location: m.location,
    online: m.online,
    // Online with no time is "no set time", not TBA, so it isn't a missing time.
    ...(m.online && m.kind !== "exam" && !day && !m.start && !m.end && { asynchronous: true }),
    ...(m.kind === "exam" && { examDate: m.examDate }),
  }
}

export function toEngineSections(s: SavedSchedule): Section[] {
  return s.sections.flatMap((x) => {
    const courseId = parseCourseId(x.courseCode)
    if (!courseId) return []
    return [
      {
        term: s.term,
        classNumber: x.classNumber || null,
        courseId,
        section: x.section || null,
        creditsMin: x.credits?.min ?? null,
        creditsMax: x.credits?.max ?? null,
        delivery: x.delivery,
        instructors: x.instructors.map((i) => i.name),
        meetings: [
          ...x.meetings.map(toEngineMeeting),
          ...(isOnline(x.delivery) && !x.meetings.some((m) => m.kind !== "exam")
            ? [{ kind: "lecture" as const, time: null, location: null, online: true, asynchronous: true }]
            : []),
        ],
      },
    ]
  })
}

export function toEngineBlocked(s: Pick<SavedSchedule, "blocks">): EngineBlocked[] {
  return s.blocks.map((b) => ({ day: b.day, start: b.start, end: b.end, ...(b.label && { label: b.label }) }))
}
