import { recommendationsResponse } from "@/lib/server/recommendations"
import { ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** Ranked courses for the signed-in student. Reads only; the page logs what it shows. */
export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await recommendationsResponse(user.userId)
  return "response" in result ? result.response : ok(result.data)
}
