import { studentRecord } from "@/lib/server/academic"
import { getEngine } from "@/lib/server/engine"
import { readRequest } from "@/lib/server/plan"
import { whatIfView } from "@/lib/server/what-if"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** Adds a program to the student's plan, or switches their major, on a copy of their record. Nothing is saved. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { programId?: unknown; mode?: unknown; locks?: unknown } | null
  const choices = readRequest({ ...body, locks: Array.isArray(body?.locks) ? body.locks : [] })
  if ("response" in choices) return choices.response
  const programId = typeof body?.programId === "string" ? body.programId : ""
  if (!Object.hasOwn(getEngine().catalog.programs, programId)) return fail("VALIDATION_ERROR", "Choose a program to try.", { programId: ["Choose a program to try."] })
  const mode = body?.mode === "add" ? "add" : body?.mode === undefined || body.mode === "switch" ? "switch" : null
  if (!mode) return fail("VALIDATION_ERROR", "Choose to add the program or switch to it.", { mode: ["Choose add or switch."] })

  const student = await studentRecord(user.userId)
  if ("response" in student) return student.response
  try {
    const result = whatIfView(student.record, choices.request, programId, mode, student.leftOut)
    return "response" in result ? result.response : ok(result.data)
  } catch {
    return fail("SERVER", "We couldn't plan that program.")
  }
}
