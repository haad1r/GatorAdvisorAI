import { planResponse, readRequest, savePlan } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { withTiming } from "@/lib/server/timing"

export const runtime = "nodejs"

const ID = /^[0-9a-f-]{36}$/

/** ?id= picks one of the student's plans; without it, the main one. */
export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const id = new URL(request.url).searchParams.get("id") ?? undefined
  if (id && !ID.test(id)) return fail("VALIDATION_ERROR", "That isn't a plan id.")
  return withTiming(async () => {
    const result = await planResponse(user.userId, id)
    return "response" in result ? result.response : ok(result.data)
  })
}

/** Saves the choices into the plan `id` (the main one when it's left out). */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { version?: unknown; id?: unknown } | null
  if (!Number.isInteger(body?.version)) return fail("VALIDATION_ERROR", "Send the saved plan's version (0 for a new plan).")
  const id = typeof body?.id === "string" ? body.id : undefined
  if (id !== undefined && !ID.test(id)) return fail("VALIDATION_ERROR", "That isn't a plan id.")
  const choices = readRequest(body)
  if ("response" in choices) return choices.response
  return withTiming(async () => {
    const saved = await savePlan(user.userId, body!.version as number, choices.request, { planId: id })
    if (saved instanceof Response) return saved
    const result = await planResponse(user.userId, saved.planId, saved)
    return "response" in result ? result.response : ok(result.data)
  })
}
