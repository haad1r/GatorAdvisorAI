import "server-only"
import { checkRegistration, UF_MAX_CREDITS } from "@/lib/engines/schedule"
import { parseCourseId } from "@/lib/engines/schemas/common"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { Catalog } from "@/lib/engines/schemas/catalog"
import { termOfCode, toEngineBlocked, toEngineSections } from "@/lib/schedules"
import type { SavedSchedule, ScheduleCheck } from "@/lib/api/types"

const ELIGIBILITY = { eligible: "eligible", eligible_pending: "pending", not_eligible: "not_eligible", unknown: "unknown" } as const

/**
 * Runs Haadi's registration check on a saved schedule, against UF's 18-credit
 * university maximum (catalog "Course Load Requirements"). Going over needs
 * college approval and some colleges differ, so the message says that rather
 * than calling it forbidden. The planner's 15-credit default is a separate
 * planning preference (lib/plan.ts).
 */
export function checkSchedule(catalog: Catalog, record: AcademicRecord, s: SavedSchedule): ScheduleCheck {
  const r = checkRegistration(catalog, record, { term: termOfCode(s.term), sections: toEngineSections(s), blocked: toEngineBlocked(s), creditLimit: UF_MAX_CREDITS })
  const code = (id: string) => s.sections.find((x) => parseCourseId(x.courseCode) === id)?.courseCode ?? id.toUpperCase()
  return {
    scheduleId: s.id,
    version: s.version,
    status: r.status,
    timeStatus: r.timeStatus,
    credits: r.credits,
    courses: r.courses.map((c) => ({
      courseCode: code(c.courseId),
      classNumber: c.classNumber,
      section: c.section,
      eligibility: c.eligibility ? ELIGIBILITY[c.eligibility] : null,
      times: c.times,
    })),
    issues: r.issues.map((i) => ({ severity: i.severity, code: i.code, message: i.message, courseCodes: (i.courseIds ?? []).map(code), classNumbers: i.classNumbers ?? [] })),
    caveats: r.caveats.map((c) => c.message),
  }
}
