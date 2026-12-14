import { studentRecord } from "@/lib/server/academic"
import { toTrackingView, trackingPrograms } from "@/lib/server/audit-view"
import { getEngine } from "@/lib/server/engine"
import { auditPrograms, withPrograms } from "@/lib/server/plan"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const student = await studentRecord(user.userId)
  if ("response" in student) return student.response
  try {
    const record = withPrograms(student.record, await auditPrograms(user.userId, student.record))
    const tracking = getEngine().tracking(record)
    return ok({ ...toTrackingView(tracking, record.programs[0].programId), programs: trackingPrograms(tracking) })
  } catch {
    return fail("SERVER", "We couldn't check your Critical Tracking.")
  }
}
