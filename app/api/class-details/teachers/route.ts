import { teacherSuggestions } from "@/lib/server/class-details"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

const TERM = /^\d{4}$/
const CODE = /^[A-Z]{3}\d{4}[A-Z]?$/

/** Teachers UF listed for ?courseCode= in ?term= and in other terms, to suggest while typing. */
export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const params = new URL(request.url).searchParams
  const term = params.get("term") ?? ""
  const courseCode = params.get("courseCode") ?? ""
  if (!TERM.test(term) || !CODE.test(courseCode)) return fail("VALIDATION_ERROR", "That isn't a term and course.")
  try {
    return ok(await teacherSuggestions(term, courseCode))
  } catch {
    return fail("SERVER", "We couldn't load teacher names.")
  }
}
