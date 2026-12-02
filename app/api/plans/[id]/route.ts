import { deletePlan, planResponse, updatePlan } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

const ID = /^[0-9a-f-]{36}$/

/** { name?, primary?: true }: rename a plan, or make it the main one. Returns it as GET /api/plan?id= does. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/plans/[id]">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await params
  if (!ID.test(id)) return fail("VALIDATION_ERROR", "That isn't a plan id.")
  const body = (await readJson(request)) as { name?: unknown; primary?: unknown } | null
  const name = typeof body?.name === "string" ? body.name : undefined
  if (name === undefined && body?.primary !== true) return fail("VALIDATION_ERROR", "Send a new name, or primary: true.")
  const failed = await updatePlan(user.userId, id, { name, primary: body?.primary === true })
  if (failed) return failed
  const result = await planResponse(user.userId, id)
  return "response" in result ? result.response : ok(result.data)
}

/**
 * Deletes a plan (not the last one). Returns the main plan as GET /api/plan does.
 * A plan that's already gone (a second click, another tab) counts as deleted.
 */
export async function DELETE(_request: Request, { params }: RouteContext<"/api/plans/[id]">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await params
  if (!ID.test(id)) return fail("VALIDATION_ERROR", "That isn't a plan id.")
  const failed = await deletePlan(user.userId, id)
  if (failed && failed.status !== 404) return failed
  const result = await planResponse(user.userId)
  return "response" in result ? result.response : ok(result.data)
}
