import { prepareRecord } from "@/lib/server/academic-record"
import { getEngine } from "@/lib/server/engine"
import { loadRecordInput } from "@/lib/server/record"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import { checkSchedule } from "@/lib/server/schedule-check"
import { listSchedules, openTerms, scheduleMissing, scheduleTerm } from "@/lib/server/schedules"

export const runtime = "nodejs"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The schedule engine's registration check of the saved schedule. Saves nothing. */
export async function POST(_request: Request, ctx: RouteContext<"/api/schedules/[id]/check">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return scheduleMissing()
  try {
    const code = await scheduleTerm(user.userId, id)
    if (!code) return scheduleMissing()
    const terms = await openTerms()
    const term = terms.find((t) => t.code === code)
    if (!term) return fail("VALIDATION_ERROR", "That term is no longer open.")
    const schedule = (await listSchedules(user.userId, term, terms)).schedules.find((s) => s.id === id)
    if (!schedule) return scheduleMissing()
    if (!schedule.sections.length) return fail("VALIDATION_ERROR", "Add a class and save before checking.")

    const loaded = await loadRecordInput(user.userId)
    if ("response" in loaded) return loaded.response
    const engine = getEngine()
    // As for eligibility: a major that isn't in the catalog doesn't change prerequisites.
    const { profile } = loaded.input
    const input = engine.catalog.programs[profile.program_id] ? loaded.input : { ...loaded.input, profile: { ...profile, program_id: "undeclared" } }
    return ok(checkSchedule(engine.catalog, prepareRecord(input).record, schedule))
  } catch {
    return fail("SERVER", "We couldn't check this schedule.")
  }
}
