import { createPlan, planResponse } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** A new plan: { name?, copyFrom?: plan id, addProgram?: program id }. Returns it as GET /api/plan?id= does. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { name?: unknown; copyFrom?: unknown; addProgram?: unknown } | null
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)
  const copyFrom = text(body?.copyFrom)
  if (copyFrom && !/^[0-9a-f-]{36}$/.test(copyFrom)) return fail("VALIDATION_ERROR", "That isn't a plan id.")
  const created = await createPlan(user.userId, { name: text(body?.name), copyFrom, addProgram: text(body?.addProgram) })
  if (created instanceof Response) return created
  const result = await planResponse(user.userId, created.planId)
  return "response" in result ? result.response : ok(result.data, 201)
}
