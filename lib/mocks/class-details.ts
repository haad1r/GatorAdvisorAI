import type { ApiResult, ClassDetail, ClassDetailSave, SavedSchedule } from "@/lib/api/types"
import { hasErrors } from "@/lib/forms"
import { validateClassDetail } from "@/lib/schedules"
import { findSection, typedInstructor } from "./courses"

/* Mock /api/class-details, the same rules as lib/server/class-details.ts. `all` is keyed "2271|COP3503C". */

export type ClassStore = Map<string, ClassDetail>

const key = (term: string, courseCode: string) => `${term}|${courseCode}`
const invalid = (message: string, field: string) => ({ ok: false as const, error: { code: "VALIDATION_ERROR" as const, message, fieldErrors: { [field]: [message] } } })

export const listClasses = (all: ClassStore, term?: string | null) =>
  [...all.values()].filter((d) => !term || d.term === term).sort((a, b) => a.courseCode.localeCompare(b.courseCode))

export async function saveClass(all: ClassStore, save: ClassDetailSave): Promise<ApiResult<ClassDetail>> {
  const errors = validateClassDetail(save)
  if (hasErrors(errors)) return { ok: false, error: { code: "VALIDATION_ERROR", message: "Some fields need fixing.", fieldErrors: errors } }
  const found = save.classNumber ? await findSection(save.term, save.classNumber) : null
  if (save.classNumber && found?.courseCode !== save.courseCode) return invalid("Choose a section from the schedule.", "classNumber")
  const detail: ClassDetail = {
    term: save.term,
    courseCode: save.courseCode,
    classNumber: save.classNumber,
    section: found?.section ?? null,
    credits: found?.credits ?? null,
    delivery: found?.delivery ?? null,
    instructors: found?.instructors ?? (save.instructor?.trim() ? [await typedInstructor(save.instructor.trim())] : []),
    meetings: save.meetings,
    instructor: save.instructor?.trim() || null,
  }
  all.set(key(save.term, save.courseCode), detail)
  return { ok: true, data: structuredClone(detail) }
}

export function clearClass(all: ClassStore, term: string, courseCode: string) {
  all.delete(key(term, courseCode))
  return listClasses(all, term)
}

export function classesFromSchedule(all: ClassStore, schedule: SavedSchedule) {
  for (const s of schedule.sections)
    all.set(key(schedule.term, s.courseCode), {
      term: schedule.term,
      courseCode: s.courseCode,
      classNumber: s.classNumber,
      section: s.section,
      credits: s.credits,
      delivery: s.delivery,
      instructors: s.instructors,
      meetings: s.meetings,
    })
}
