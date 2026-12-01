import { verifyRecommendationEvents } from "@/lib/server/recommendation-provenance"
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
  const verified = verifyRecommendationEvents(user.userId, batch!)
  if (!verified.ok) return fail("VALIDATION_ERROR", "This list could not be verified. Refresh recommendations and try again.", { provenance: ["Refresh this recommendation list."] })
  const { error } = await saveEvents(user.userId, batch!, verified.proof)
  if (error) return dbError(error, "We couldn't record that.")
  return ok(null)
}
