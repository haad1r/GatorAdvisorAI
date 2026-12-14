import { COURSE_CODE } from "@/lib/coursework"
import { studentRecord } from "@/lib/server/academic"
import { moveOptions, readRequest } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { timed, withTiming } from "@/lib/server/timing"

export const runtime = "nodejs"

/** Where one course in the plan could move, term by term, and what each move changes. Saves nothing. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { courseCode?: unknown } | null
  const courseCode = typeof body?.courseCode === "string" ? body.courseCode.toUpperCase().replace(/\s+/g, "") : ""
  if (!COURSE_CODE.test(courseCode)) return fail("VALIDATION_ERROR", "Send a course code like COP3530.", { courseCode: ["Send a course code like COP3530."] })
  const choices = readRequest(body)
  if ("response" in choices) return choices.response
  return withTiming(async () => {
    const student = await timed("record", () => studentRecord(user.userId))
    if ("response" in student) return student.response
    try {
      const result = moveOptions(student.record, choices.request, courseCode, student.leftOut)
      return "response" in result ? result.response : ok(result)
    } catch {
      return fail("SERVER", "We couldn't work out where that course can go.")
    }
  })
}
