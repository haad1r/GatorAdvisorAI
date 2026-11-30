import { studentRecord } from "@/lib/server/academic"
import { toTrackingView } from "@/lib/server/audit-view"
import { getEngine } from "@/lib/server/engine"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const student = await studentRecord(user.userId)
  if ("response" in student) return student.response
  try {
    const { record } = student
    return ok(toTrackingView(getEngine().tracking(record), record.programs[0].programId))
  } catch {
    return fail("SERVER", "We couldn't check your Critical Tracking.")
  }
}
