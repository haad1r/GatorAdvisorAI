import { clearDetail, listDetails, saveDetail } from "@/lib/server/class-details"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import { hasErrors } from "@/lib/forms"
import { validateClassDetail } from "@/lib/schedules"
import type { ClassDetailSave } from "@/lib/api/types"

export const runtime = "nodejs"

const TERM = /^\d{4}$/
const CODE = /^[A-Z]{3}\d{4}[A-Z]?$/

/** What's been entered about the student's planned classes, for ?term= or every term. */
export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const term = new URL(request.url).searchParams.get("term") ?? undefined
  if (term && !TERM.test(term)) return fail("VALIDATION_ERROR", "That isn't a term code.")
  try {
    return ok({ details: await listDetails(user.userId, term) })
  } catch {
    return fail("SERVER", "We couldn't load your classes.")
  }
}

/** Saves one class's section and times (ClassDetailSave). Never touches a schedule. */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as ClassDetailSave | null
  const errors = validateClassDetail(body)
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", "Some fields need fixing.", errors)
  try {
    const saved = await saveDetail(user.userId, body!)
    return saved instanceof Response ? saved : ok(saved)
  } catch {
    return fail("SERVER", "We couldn't save that class.")
  }
}

/** ?term=&courseCode=: clears one class. Returns the term's remaining details. */
export async function DELETE(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const query = new URL(request.url).searchParams
  const term = query.get("term") ?? ""
  const courseCode = query.get("courseCode") ?? ""
  if (!TERM.test(term) || !CODE.test(courseCode)) return fail("VALIDATION_ERROR", "Send the term and course code.")
  try {
    const failed = await clearDetail(user.userId, term, courseCode)
    return failed ?? ok({ details: await listDetails(user.userId, term) })
  } catch {
    return fail("SERVER", "We couldn't clear that class.")
  }
}
