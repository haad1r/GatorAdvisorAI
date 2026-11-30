import { prepareRecord } from "@/lib/server/academic-record"
import { getEngine } from "@/lib/server/engine"
import { termName } from "@/lib/server/audit-view"
import { loadRecordInput } from "@/lib/server/record"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import type { CourseEligibility } from "@/lib/api/types"

export const runtime = "nodejs"

const STATUS = { eligible: "eligible", eligible_pending: "pending", not_eligible: "not_eligible", unknown: "unknown" } as const

/** Whether the signed-in student can take this course next term. Decided only by the engine. */
export async function GET(_request: Request, ctx: RouteContext<"/api/courses/[id]/eligibility">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const id = (await ctx.params).id.toLowerCase().replace(/\s+/g, "")
  const engine = getEngine()
  if (!engine.catalog.courses[id]) return fail("NOT_FOUND", `No course "${id}" in the catalog.`)

  const loaded = await loadRecordInput(user.userId)
  if ("response" in loaded) return loaded.response
  // A major that isn't in the catalog doesn't change prerequisites, so check without it.
  const { profile } = loaded.input
  const input = engine.catalog.programs[profile.program_id] ? loaded.input : { ...loaded.input, profile: { ...profile, program_id: "undeclared" } }
  try {
    const result = engine.eligibility(prepareRecord(input).record, id)
    const body: CourseEligibility = {
      status: STATUS[result.status],
      term: termName(result.term),
      reasons: [...new Set(result.reasons.map((r) => r.message))],
      taken: result.taken.status === "none" ? null : result.taken.status,
      offering: result.offering.message,
    }
    return ok(body)
  } catch {
    return fail("SERVER", "We couldn't check this course against your record.")
  }
}
