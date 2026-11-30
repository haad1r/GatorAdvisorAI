import { db } from "@/lib/server/db"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import { listSchedules, openTerms, scheduleError, scheduleMissing, scheduleTerm } from "@/lib/server/schedules"

export const runtime = "nodejs"

type Context = RouteContext<"/api/schedules/[id]/primary">

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Makes this the term's primary schedule, the one the week calendar shows. Returns the term's list. */
export async function POST(_request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return scheduleMissing()
  try {
    const code = await scheduleTerm(user.userId, id)
    if (!code) return scheduleMissing()
    const set = await db().rpc("set_primary_schedule", { p_user_id: user.userId, p_schedule_id: id })
    if (set.error) return scheduleError(set.error, "We couldn't change your primary schedule.")
    const terms = await openTerms()
    const term = terms.find((t) => t.code === code)
    if (!term) return fail("VALIDATION_ERROR", "That term is no longer open.")
    return ok(await listSchedules(user.userId, term, terms))
  } catch {
    return fail("SERVER", "We couldn't change your primary schedule.")
  }
}
