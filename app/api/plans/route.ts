import { createPlan, planResponse, readRequest } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { withTiming } from "@/lib/server/timing"
import type { PlanRequest } from "@/lib/api/types"

export const runtime = "nodejs"

/**
 * A new plan: { name?, request?: the choices from "New plan" } or
 * { name?, copyFrom?: plan id, addProgram?: program id }. Returns it as GET /api/plan?id= does.
 */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { name?: unknown; copyFrom?: unknown; addProgram?: unknown; request?: unknown } | null
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)
  const copyFrom = text(body?.copyFrom)
  if (copyFrom && !/^[0-9a-f-]{36}$/.test(copyFrom)) return fail("VALIDATION_ERROR", "That isn't a plan id.")
  let chosen: PlanRequest | undefined
  if (body?.request !== undefined) {
    const read = readRequest(body.request)
    if ("response" in read) return read.response
    chosen = read.request
  }
  return withTiming(async () => {
    const created = await createPlan(user.userId, { name: text(body?.name), copyFrom, addProgram: text(body?.addProgram), request: chosen })
    if (created instanceof Response) return created
    const result = await planResponse(user.userId, created.planId, created)
    return "response" in result ? result.response : ok(result.data, 201)
  })
}
