import { searchCourses } from "@/lib/server/courses"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  try {
    return ok(await searchCourses(new URL(request.url).searchParams))
  } catch {
    return fail("SERVER", "We couldn't search courses.")
  }
}
