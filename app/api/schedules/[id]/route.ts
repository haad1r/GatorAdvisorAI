import { detailsFromSchedule } from "@/lib/server/class-details"
import { db } from "@/lib/server/db"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { listSchedules, openTerms, scheduleError, scheduleMissing, scheduleTerm, toRpcBlocks, toRpcSections } from "@/lib/server/schedules"
import { hasErrors } from "@/lib/forms"
import { validateScheduleSave } from "@/lib/schedules"
import type { ScheduleSave } from "@/lib/api/types"

export const runtime = "nodejs"

type Context = RouteContext<"/api/schedules/[id]">

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Reloads the term's list after a change; null when the term has closed since. */
async function termList(userId: string, code: string) {
  const terms = await openTerms()
  const term = terms.find((t) => t.code === code)
  return term ? listSchedules(userId, term, terms) : null
}

/** Replaces the schedule with the body (ScheduleSave) if `version` is still current. Returns the saved schedule. */
export async function PUT(request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return scheduleMissing()
  const body = (await readJson(request)) as ScheduleSave | null
  if (!body || typeof body !== "object" || !Number.isInteger(body.version)) return fail("VALIDATION_ERROR", "Send the schedule with its version.")
  const errors = validateScheduleSave(body)
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", "Some fields need fixing.", errors)

  try {
    const saved = await db().rpc("save_schedule", {
      p_user_id: user.userId,
      p_schedule_id: id,
      p_expected_version: body.version,
      p_name: body.name.trim(),
      p_sections: toRpcSections(body),
      p_blocks: toRpcBlocks(body),
    })
    if (saved.error) return scheduleError(saved.error, "We couldn't save the schedule.")
    const term = await scheduleTerm(user.userId, id)
    const list = term ? await termList(user.userId, term) : null
    const schedule = list?.schedules.find((s) => s.id === id)
    if (!schedule) return scheduleMissing()
    await detailsFromSchedule(user.userId, schedule.term, schedule.sections)
    return ok(schedule)
  } catch {
    return fail("SERVER", "We couldn't save the schedule.")
  }
}

/** Returns the term's remaining schedules (another may have become primary). */
export async function DELETE(_request: Request, ctx: Context) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  if (!UUID.test(id)) return scheduleMissing()
  try {
    const term = await scheduleTerm(user.userId, id)
    if (!term) return scheduleMissing()
    const deleted = await db().rpc("delete_schedule", { p_user_id: user.userId, p_schedule_id: id })
    if (deleted.error) return scheduleError(deleted.error, "We couldn't delete the schedule.")
    const list = await termList(user.userId, term)
    return list ? ok(list) : fail("SERVER", "The schedule was deleted, but its term is no longer open.")
  } catch {
    return fail("SERVER", "We couldn't delete the schedule.")
  }
}
