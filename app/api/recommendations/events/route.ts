import { hasErrors } from "@/lib/forms"
import { saveEvents, validateEventBatch } from "@/lib/server/recommendation-events"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"
import type { RecommendationEventBatch } from "@/lib/api/types"

export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const batch = (await readJson(request)) as RecommendationEventBatch | null
  const errors = validateEventBatch(batch)
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", "Some events need fixing.", errors)
  const { error } = await saveEvents(user.userId, batch!)
  if (error) return dbError(error, "We couldn't record that.")
  return ok(null)
}
