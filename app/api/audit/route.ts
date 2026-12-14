import { studentRecord } from "@/lib/server/academic"
import { toDegreeAudit } from "@/lib/server/audit-view"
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
    const engine = getEngine()
    return ok(toDegreeAudit(engine.audit(record), record, student.leftOut, new Date(), { early: student.early, tracking: engine.tracking(record) }))
  } catch {
    return fail("SERVER", "We couldn't run your degree audit.")
  }
}
