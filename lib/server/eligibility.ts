import "server-only"
import { prepareRecord } from "@/lib/server/academic-record"
import { getEngine } from "@/lib/server/engine"
import { termName } from "@/lib/server/audit-view"
import { loadRecordInput } from "@/lib/server/record"
import { fail } from "@/lib/server/responses"
import type { SourceReference } from "@/lib/engines/schemas/common"
import type { CourseEligibility } from "@/lib/api/types"

const STATUS = { eligible: "eligible", eligible_pending: "pending", not_eligible: "not_eligible", unknown: "unknown" } as const

/** Whether this student can take a course next term, decided only by the engine. Used by the eligibility route and the advisor. */
export async function courseEligibility(
  userId: string,
  courseId: string
): Promise<{ body: CourseEligibility; sources: SourceReference[]; recordVersion: string } | { response: Response }> {
  const engine = getEngine()
  const id = courseId.toLowerCase().replace(/\s+/g, "")
  if (!Object.hasOwn(engine.catalog.courses, id)) return { response: fail("NOT_FOUND", `No course "${id}" in the catalog.`) }

  const loaded = await loadRecordInput(userId)
  if ("response" in loaded) return loaded
  // A major that isn't in the catalog doesn't change prerequisites, so check without it.
  const { profile } = loaded.input
  const input = engine.catalog.programs[profile.program_id] ? loaded.input : { ...loaded.input, profile: { ...profile, program_id: "undeclared" } }
  try {
    const { record } = prepareRecord(input)
    const result = engine.eligibility(record, id)
    return {
      body: {
        status: STATUS[result.status],
        term: termName(result.term),
        reasons: [...new Set(result.reasons.map((r) => r.message))],
        taken: result.taken.status === "none" ? null : result.taken.status,
        offering: result.offering.message,
      },
      sources: result.sources,
      recordVersion: record.recordVersion,
    }
  } catch {
    return { response: fail("SERVER", "We couldn't check this course against your record.") }
  }
}
