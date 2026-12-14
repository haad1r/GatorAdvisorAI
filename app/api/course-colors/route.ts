import { listColors, saveColor } from "@/lib/server/course-colors"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { isCourseColor } from "@/lib/course-colors"
import type { CourseColorSave } from "@/lib/api/types"

export const runtime = "nodejs"

const CODE = /^[A-Z]{3}\d{4}[A-Z]?$/

/** The colours the student picked, by course code. */
export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  try {
    return ok({ colors: await listColors(user.userId) })
  } catch {
    return fail("SERVER", "We couldn't load your colours.")
  }
}

/** Sets one course's colour (CourseColorSave); null resets it. Returns every colour. */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as CourseColorSave | null
  if (!body || !CODE.test(body.courseCode ?? "") || !(body.color === null || isCourseColor(body.color)))
    return fail("VALIDATION_ERROR", "Send a course code and one of the colours.")
  try {
    await saveColor(user.userId, body.courseCode, body.color)
    return ok({ colors: await listColors(user.userId) })
  } catch {
    return fail("SERVER", "We couldn't save that colour.")
  }
}
