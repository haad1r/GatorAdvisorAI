import { studentRecord } from "@/lib/server/academic"
import { getEngine } from "@/lib/server/engine"
import { readRequest } from "@/lib/server/plan"
import { toPlanOptions, toWhatIfView } from "@/lib/server/plan-view"
import { termName } from "@/lib/server/audit-view"
import { termIndex } from "@/lib/plan"
import { nextRegularTerm } from "@/lib/engines/schemas/common"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** Compares the student's major with another one on a copy of their record. Nothing is saved. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { programId?: unknown } | null
  const choices = readRequest({ ...body, locks: [] })
  if ("response" in choices) return choices.response
  const engine = getEngine()
  const programId = typeof body?.programId === "string" ? body.programId : ""
  if (!engine.catalog.programs[programId]) return fail("VALIDATION_ERROR", "Choose a major to compare.", { programId: ["Choose a major to compare."] })

  const student = await studentRecord(user.userId)
  if ("response" in student) return student.response
  const first = termName(nextRegularTerm(student.record.currentTerm))
  if (termIndex(choices.request.targetTerm) < termIndex(first))
    return fail("VALIDATION_ERROR", "Check your plan choices.", { targetTerm: [`Choose ${first} or later.`] })
  try {
    const result = engine.whatIf(student.record, { programs: [{ programId }] }, { options: toPlanOptions(choices.request) })
    return ok(toWhatIfView(result, engine.catalog))
  } catch {
    return fail("SERVER", "We couldn't compare these majors.")
  }
}
