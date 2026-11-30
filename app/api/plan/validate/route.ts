import { studentRecord } from "@/lib/server/academic"
import { getEngine } from "@/lib/server/engine"
import { parseTermName } from "@/lib/server/plan-view"
import { termName } from "@/lib/server/audit-view"
import { COURSE_CODE, TERM } from "@/lib/coursework"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

type Draft = { terms?: { term: string; courses: string[] }[] }

/** Checks a plan the student (or the advisor) put together: `{ terms: [{ term, courses }] }`. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as Draft | null
  const terms = body?.terms
  const valid =
    Array.isArray(terms) &&
    terms.length <= 24 &&
    terms.every((t) => TERM.test(t?.term ?? "") && Array.isArray(t.courses) && t.courses.length <= 20 && t.courses.every((c) => COURSE_CODE.test(c)))
  if (!valid) return fail("VALIDATION_ERROR", "Send terms like \"Fall 2027\", each with course codes like COP3530.")
  const student = await studentRecord(user.userId)
  if ("response" in student) return student.response
  try {
    const check = getEngine().validatePlan(student.record, { terms: terms.map((t) => ({ term: parseTermName(t.term), courses: t.courses })) })
    return ok({ valid: check.valid, issues: check.issues.map((i) => ({ severity: i.severity, message: i.message, term: i.term ? termName(i.term) : null })) })
  } catch {
    return fail("VALIDATION_ERROR", "That plan can't be checked. Terms must be in order and after this one.")
  }
}
