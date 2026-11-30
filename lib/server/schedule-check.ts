import "server-only"
import { checkRegistration } from "@/lib/engines/schedule"
import { parseCourseId } from "@/lib/engines/schemas/common"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { Catalog } from "@/lib/engines/schemas/catalog"
import { termOfCode, toEngineBlocked, toEngineSections } from "@/lib/schedules"
import type { SavedSchedule, ScheduleCheck } from "@/lib/api/types"

const ELIGIBILITY = { eligible: "eligible", eligible_pending: "pending", not_eligible: "not_eligible", unknown: "unknown" } as const

/** Runs Haadi's registration check on a saved schedule. No credit limit: there's no source for one, and a caveat says so. */
export function checkSchedule(catalog: Catalog, record: AcademicRecord, s: SavedSchedule): ScheduleCheck {
  const r = checkRegistration(catalog, record, { term: termOfCode(s.term), sections: toEngineSections(s), blocked: toEngineBlocked(s) })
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
    issues: r.issues.map((i) => ({ severity: i.severity, code: i.code, message: i.message })),
    caveats: r.caveats.map((c) => c.message),
  }
}
