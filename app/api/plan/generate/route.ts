import { studentRecord } from "@/lib/server/academic"
import { buildPlan, readRequest } from "@/lib/server/plan"
import { guarded, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** A plan for these choices. Saves nothing. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const choices = readRequest(await readJson(request))
  if ("response" in choices) return choices.response
  return guarded(async () => {
    const student = await studentRecord(user.userId)
    if ("response" in student) return student.response
    const built = buildPlan(student.record, choices.request, { leftOut: student.leftOut })
    return "response" in built ? built.response : ok(built.view)
  }, "We couldn't build your plan.")
}
