import { planResponse, readRequest, savePlan } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await planResponse(user.userId)
  return "response" in result ? result.response : ok(result.data)
}

export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { version?: unknown } | null
  if (!Number.isInteger(body?.version)) return fail("VALIDATION_ERROR", "Send the saved plan's version (0 for a new plan).")
  const choices = readRequest(body)
  if ("response" in choices) return choices.response
  const failed = await savePlan(user.userId, body!.version as number, choices.request)
  if (failed) return failed
  const result = await planResponse(user.userId)
  return "response" in result ? result.response : ok(result.data)
}
