import type { ApiResult, MeetingEntry, SavedSchedule, ScheduleCheck, ScheduleCreate, ScheduleList, ScheduleSave, ScheduleTerm, TermSchedule } from "@/lib/api/types"
import { compareSections, compareWithBlocked, timesKnown } from "@/lib/engines/schedule/conflicts"
import { hasErrors } from "@/lib/forms"
import { todayInGainesville } from "@/lib/schedule"
import { MAX_SCHEDULES, scheduleExams, scheduleNameError, toEngineBlocked, toEngineSections, validateScheduleSave, weeklyMeetings } from "@/lib/schedules"
import { SCHEDULE_TERM_CODE, codeOfTerm, termForDate, termOfScheduleCode } from "@/lib/terms"
import { findSection } from "./courses"
import { examFixtures, weeklyMeetingsFixture } from "./fixtures"

/* Mock /api/schedules, the same rules as the database functions (create_schedule, save_schedule, ...). */

const TERMS: ScheduleTerm[] = [
  { code: "2268", name: "Fall 2026" },
  { code: "2271", name: "Spring 2027" },
]

/** The Fall 2026 classes of the calendar's fixtures, as a saved primary schedule. */
const SEED: { classNumber: string; courseCode: string }[] = [
  { classNumber: "11529", courseCode: "COT3100" },
  { classNumber: "11792", courseCode: "ENC2210" },
  { classNumber: "26559", courseCode: "PHI1680" },
  { classNumber: "14332", courseCode: "PHY2048" },
  { classNumber: "14384", courseCode: "PHY2048L" },
]

let counter = 0
const newId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`
const now = () => new Date().toISOString()
const missing = { ok: false as const, error: { code: "NOT_FOUND" as const, message: "That schedule doesn't exist. It may have been deleted in another tab." } }

async function build(term: string, sections: { classNumber: string; meetings: MeetingEntry[] }[]) {
  const out: SavedSchedule["sections"] = []
  for (const s of sections) {
    const found = await findSection(term, s.classNumber)
    if (!found) return null
    out.push({ ...found, meetings: s.meetings })
  }
  return out
}

function total(sections: SavedSchedule["sections"]) {
  return sections.reduce((t, s) => ({ min: t.min + (s.credits?.min ?? 0), max: t.max + (s.credits?.max ?? 0) }), { min: 0, max: 0 })
}

export async function seedSchedules(): Promise<SavedSchedule[]> {
  const meetings = [...weeklyMeetingsFixture, ...examFixtures]
  const sections = await build(
    "2268",
    SEED.map(({ classNumber, courseCode }) => ({
      classNumber,
      meetings: meetings
        .filter((m) => m.courseCode === courseCode)
        .map((m) => ({
          kind: m.kind,
          day: m.kind === "exam" ? null : (m.time?.day ?? null),
          start: m.time?.start ?? null,
          end: m.time?.end ?? null,
          examDate: "date" in m ? (m.date as string) : null,
          location: m.location,
          online: m.online,
        })),
    }))
  )
  return [
    {
      id: newId(),
      term: "2268",
      name: "My schedule",
      isPrimary: true,
      version: 1,
      updatedAt: "2026-08-20T14:00:00Z",
      credits: total(sections!),
      sections: sections!,
      blocks: [{ label: "Work", day: "TUE", start: "15:00", end: "19:00" }],
    },
  ]
}

/** GET /api/schedule: the semester's primary schedule, like lib/server/schedule.ts. */
export function mockTermSchedule(all: SavedSchedule[], requested: string | null): ApiResult<TermSchedule> {
  if (requested !== null && !SCHEDULE_TERM_CODE.test(requested))
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "term must be a code like 2271." } }
  const current = codeOfTerm(termForDate(todayInGainesville()))
  const code = requested ?? current
  const codes = [...new Set([current, code, ...TERMS.map((t) => t.code), ...all.map((s) => s.term)])].sort()
  const primary = all.find((s) => s.term === code && s.isPrimary)
  return {
    ok: true,
    data: structuredClone({
      termCode: code,
      term: termOfScheduleCode(code),
      terms: codes.map((c) => ({ code: c, name: termOfScheduleCode(c) })),
      meetings: primary ? weeklyMeetings(primary) : [],
      exams: primary ? scheduleExams(primary) : [],
    }),
  }
}

function listFor(all: SavedSchedule[], code: string): ScheduleList {
  return { term: TERMS.find((t) => t.code === code)!, terms: TERMS, schedules: all.filter((s) => s.term === code) }
}

export function mockList(all: SavedSchedule[], code: string | null): ApiResult<ScheduleList> {
  const term = code ? TERMS.find((t) => t.code === code) : TERMS.at(-1)
  if (!term) return { ok: false, error: { code: "VALIDATION_ERROR", message: "Schedules can only be built for an open term." } }
  return { ok: true, data: listFor(all, term.code) }
}

export function mockCreate(all: SavedSchedule[], body: ScheduleCreate): ApiResult<SavedSchedule> {
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  const nameError = scheduleNameError(name)
  if (nameError) return { ok: false, error: { code: "VALIDATION_ERROR", message: "Check the schedule's name.", fieldErrors: { name: [nameError] } } }
  if (!TERMS.some((t) => t.code === body.term)) return { ok: false, error: { code: "VALIDATION_ERROR", message: "Schedules can only be built for an open term." } }
  const inTerm = all.filter((s) => s.term === body.term)
  if (inTerm.length >= MAX_SCHEDULES)
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "You can have up to 10 schedules per term. Delete one first." } }
  const source = body.copyFrom ? inTerm.find((s) => s.id === body.copyFrom) : undefined
  if (body.copyFrom && !source) return missing
  const schedule: SavedSchedule = {
    id: newId(),
    term: body.term,
    name,
    isPrimary: !inTerm.some((s) => s.isPrimary),
    version: 1,
    updatedAt: now(),
    credits: source ? structuredClone(source.credits) : { min: 0, max: 0 },
    sections: source ? structuredClone(source.sections) : [],
    blocks: source ? structuredClone(source.blocks) : [],
  }
  all.push(schedule)
  return { ok: true, data: structuredClone(schedule) }
}

export async function mockSave(all: SavedSchedule[], id: string, body: ScheduleSave): Promise<ApiResult<SavedSchedule>> {
  const schedule = all.find((s) => s.id === id)
  if (!schedule) return missing
  const errors = validateScheduleSave(body)
  if (hasErrors(errors)) return { ok: false, error: { code: "VALIDATION_ERROR", message: "Some fields need fixing.", fieldErrors: errors } }
  if (body.version !== schedule.version)
    return { ok: false, error: { code: "STALE_WRITE", message: "This was changed somewhere else. Reload to see the latest version." } }
  const sections = await build(schedule.term, body.sections)
  if (!sections)
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "Something in this schedule isn't allowed, such as a class that isn't offered this term." } }
  Object.assign(schedule, {
    name: body.name.trim(),
    version: schedule.version + 1,
    updatedAt: now(),
    sections: sections.sort((a, b) => a.courseCode.localeCompare(b.courseCode)),
    credits: total(sections),
    blocks: body.blocks.map((b) => ({ ...b, label: b.label.trim() })),
  })
  return { ok: true, data: structuredClone(schedule) }
}

export function mockDelete(all: SavedSchedule[], id: string): ApiResult<ScheduleList> {
  const i = all.findIndex((s) => s.id === id)
  if (i < 0) return missing
  const [gone] = all.splice(i, 1)
  if (gone.isPrimary) {
    const next = all.filter((s) => s.term === gone.term).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    if (next) next.isPrimary = true
  }
  return { ok: true, data: structuredClone(listFor(all, gone.term)) }
}

export function mockMakePrimary(all: SavedSchedule[], id: string): ApiResult<ScheduleList> {
  const target = all.find((s) => s.id === id)
  if (!target) return missing
  for (const s of all) if (s.term === target.term) s.isPrimary = s.id === id
  return { ok: true, data: structuredClone(listFor(all, target.term)) }
}

/**
 * The real check needs the catalog and the student's record, which the browser
 * doesn't have, so the mock runs only the engine's time comparisons. It never
 * judges eligibility, offering or credits.
 */
export function mockCheck(all: SavedSchedule[], id: string): ApiResult<ScheduleCheck> {
  const s = all.find((x) => x.id === id)
  if (!s) return missing
  if (!s.sections.length) return { ok: false, error: { code: "VALIDATION_ERROR", message: "Add a class and save before checking." } }
  const sections = toEngineSections(s)
  const blocked = toEngineBlocked(s)
  const issues: ScheduleCheck["issues"] = []
  const about = (...of: typeof sections) => ({ courseCodes: of.map((x) => x.courseId.toUpperCase()), classNumbers: of.flatMap((x) => x.classNumber ?? []) })
  sections.forEach((a, i) => {
    sections.slice(i + 1).forEach((b) => {
      const c = compareSections(a, b)
      if (c.status === "conflict") issues.push({ severity: "error", code: "time_conflict", message: `${a.courseId.toUpperCase()} and ${b.courseId.toUpperCase()} meet at the same time.`, ...about(a, b) })
    })
    if (compareWithBlocked(a, blocked).status === "conflict")
      issues.push({ severity: "error", code: "blocked_time", message: `${a.courseId.toUpperCase()} meets during a blocked time.`, ...about(a) })
    if (timesKnown(a) === "unknown")
      issues.push({ severity: "unknown", code: "meeting_time_unknown", message: `${a.courseId.toUpperCase()} has a meeting with no time, so conflicts with it can't be ruled out.`, ...about(a) })
  })
  issues.push({ severity: "unknown", code: "eligibility_unknown", message: "Preview data: eligibility isn't checked here.", courseCodes: [], classNumbers: [] })
  const has = (sev: string) => issues.some((x) => x.severity === sev)
  const conflict = issues.some((x) => x.code === "time_conflict" || x.code === "blocked_time")
  return {
    ok: true,
    data: {
      scheduleId: s.id,
      version: s.version,
      status: has("error") ? "fail" : has("unknown") ? "unknown" : "pass",
      timeStatus: conflict ? "conflict" : sections.some((x) => timesKnown(x) === "unknown") ? "unknown" : "no_conflict",
      credits: s.credits,
      courses: s.sections.map((x, i) => ({ courseCode: x.courseCode, classNumber: x.classNumber, section: x.section, eligibility: null, times: timesKnown(sections[i]) })),
      issues,
      caveats: [
        "Seats aren't checked: a section can be full.",
        "Holds and registration restrictions aren't checked.",
        "Meeting times are the ones you entered; they aren't verified with UF.",
        "18 credits is UF's university maximum. Some colleges set a different one, and this check doesn't know your college.",
      ],
    },
  }
}
