import { weekSchedule } from "@/lib/server/schedule"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const week = new URL(request.url).searchParams.get("week") ?? ""
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || new Date(`${week}T12:00:00Z`).getUTCDay() !== 1)
    return fail("VALIDATION_ERROR", "week must be a YYYY-MM-DD Monday.")
  try {
    return ok(await weekSchedule(user.userId, week))
  } catch {
    return fail("SERVER", "We couldn't load your schedule.")
  }
}
