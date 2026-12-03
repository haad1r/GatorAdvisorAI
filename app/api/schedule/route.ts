import { termSchedule } from "@/lib/server/schedule"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import { SCHEDULE_TERM_CODE } from "@/lib/terms"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const term = new URL(request.url).searchParams.get("term")
  if (term !== null && !SCHEDULE_TERM_CODE.test(term)) return fail("VALIDATION_ERROR", "term must be a code like 2271.")
  try {
    return ok(await termSchedule(user.userId, term))
  } catch {
    return fail("SERVER", "We couldn't load your schedule.")
  }
}
