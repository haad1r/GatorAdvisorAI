import { dismissedCourses } from "@/lib/server/recommendation-events"
import { ok } from "@/lib/server/responses"
import { dbError, requireUser } from "@/lib/server/route"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await dismissedCourses(user.userId)
  return "error" in result ? dbError(result.error, "We couldn't load your dismissed courses.") : ok(result)
}
