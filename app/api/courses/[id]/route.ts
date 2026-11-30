import { getCourse } from "@/lib/server/courses"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET(_request: Request, ctx: RouteContext<"/api/courses/[id]">) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const { id } = await ctx.params
  try {
    const course = await getCourse(id)
    return course ? ok(course) : fail("NOT_FOUND", `No course "${id}" in the catalog.`)
  } catch {
    return fail("SERVER", "We couldn't load this course.")
  }
}
