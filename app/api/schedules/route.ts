import { db } from "@/lib/server/db"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { listSchedules, openTerms, scheduleError } from "@/lib/server/schedules"
import { scheduleNameError } from "@/lib/schedules"

export const runtime = "nodejs"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** ?term=2271; without one, the latest open term (the one students register for next). */
export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const code = new URL(request.url).searchParams.get("term")
  try {
    const terms = await openTerms()
    const term = code ? terms.find((t) => t.code === code) : terms.at(-1)
    if (!term) return code ? fail("VALIDATION_ERROR", "Schedules can only be built for an open term.") : fail("NOT_FOUND", "There's no open term to build a schedule for.")
    return ok(await listSchedules(user.userId, term, terms))
  } catch {
    return fail("SERVER", "We couldn't load your schedules.")
  }
}

export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { term?: unknown; name?: unknown; copyFrom?: unknown } | null
  const name = typeof body?.name === "string" ? body.name.trim() : ""
  const nameError = scheduleNameError(name)
  if (nameError) return fail("VALIDATION_ERROR", "Check the schedule's name.", { name: [nameError] })
  if (body?.copyFrom != null && (typeof body.copyFrom !== "string" || !UUID.test(body.copyFrom)))
    return fail("NOT_FOUND", "The schedule to copy doesn't exist.")

  try {
    const terms = await openTerms()
    const term = terms.find((t) => t.code === body?.term)
    if (!term) return fail("VALIDATION_ERROR", "Schedules can only be built for an open term.")
    const created = await db().rpc("create_schedule", {
      p_user_id: user.userId,
      p_term: term.code,
      p_name: name,
      p_copy_from: (body?.copyFrom as string | undefined) ?? null,
    })
    if (created.error) return scheduleError(created.error, "We couldn't create the schedule.")
    const list = await listSchedules(user.userId, term, terms)
    const schedule = list.schedules.find((s) => s.id === created.data)
    return schedule ? ok(schedule, 201) : fail("SERVER", "We couldn't create the schedule.")
  } catch {
    return fail("SERVER", "We couldn't create the schedule.")
  }
}
