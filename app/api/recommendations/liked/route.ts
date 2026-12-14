import { getEngine } from "@/lib/server/engine"
import { likedCourses } from "@/lib/server/recommendation-events"
import { ok } from "@/lib/server/responses"
import { dbError, requireUser } from "@/lib/server/route"
import { toCourseId } from "@/lib/engines/schemas/common"
import type { LikedCourse } from "@/lib/api/types"

export const runtime = "nodejs"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await likedCourses(user.userId)
  if ("error" in result) return dbError(result.error, "We couldn't load your liked courses.")
  const { catalog } = getEngine()
  const courses = result.courseCodes.map((courseCode): LikedCourse => {
    const c = catalog.courses[toCourseId(courseCode)]
    return {
      courseCode,
      title: c?.name ?? null,
      credits: c?.creditsMin != null && c.creditsMax != null ? { min: c.creditsMin, max: c.creditsMax } : null,
    }
  })
  return ok({ courses })
}
