import { COURSE_CODE } from "@/lib/coursework"
import { addToPlan, planResponse } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { withTiming } from "@/lib/server/timing"

export const runtime = "nodejs"

const TERM = /^(Spring|Summer|Fall) \d{4}$/

/** Adds { courseCode, term } to the saved plan as a lock, after the planner confirms it fits. Returns the plan. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { courseCode?: unknown; term?: unknown } | null
  const courseCode = typeof body?.courseCode === "string" ? body.courseCode.toUpperCase().replace(/\s+/g, "") : ""
  const term = typeof body?.term === "string" ? body.term : ""
  if (!COURSE_CODE.test(courseCode) || !TERM.test(term)) return fail("VALIDATION_ERROR", "Send a course code like COP3530 and a term like Spring 2027.")
  return withTiming(async () => {
    const saved = await addToPlan(user.userId, courseCode, term)
    if (saved instanceof Response) return saved
    // The main plan, as before; it's the one addToPlan saved to.
    const result = await planResponse(user.userId, undefined, saved)
    return "response" in result ? result.response : ok(result.data)
  })
}
