import { getEngine } from "@/lib/server/engine"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import type { DataFreshness } from "@/lib/api/types"

export const runtime = "nodejs"

/** How current the data behind every answer is: the catalog year and the newest open-term schedule read. */
export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  try {
    const { catalog } = getEngine()
    const open = catalog.schedule.terms.filter((t) => !t.closed).map((t) => t.fetchedAt).sort()
    const freshness: DataFreshness = { catalogYear: catalog.catalogYear, scheduleUpdatedAt: open.at(-1) ?? "" }
    return ok(freshness)
  } catch {
    return fail("SERVER", "Data freshness is unavailable.")
  }
}
