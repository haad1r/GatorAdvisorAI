import { COURSE_CODE } from "@/lib/coursework"
import { addToPlan, planResponse } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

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
  const failed = await addToPlan(user.userId, courseCode, term)
  if (failed) return failed
  const result = await planResponse(user.userId)
  return "response" in result ? result.response : ok(result.data)
}
