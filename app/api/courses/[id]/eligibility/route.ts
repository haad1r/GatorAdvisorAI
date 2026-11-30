import { courseEligibility } from "@/lib/server/eligibility"
import { ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** Whether the signed-in student can take this course next term. Decided only by the engine. */
export async function GET(_request: Request, ctx: RouteContext<"/api/courses/[id]/eligibility">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await courseEligibility(user.userId, (await ctx.params).id)
  return "response" in result ? result.response : ok(result.body)
}
