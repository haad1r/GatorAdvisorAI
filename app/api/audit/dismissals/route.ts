import { listDismissed, setDismissed } from "@/lib/server/audit-dismissals"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import type { AuditDismissalSave } from "@/lib/api/types"

export const runtime = "nodejs"

/** The audit warnings the student dismissed. */
export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  try {
    return ok({ keys: await listDismissed(user.userId) })
  } catch {
    return fail("SERVER", "We couldn't load your dismissed notes.")
  }
}

/** Dismisses or restores one warning (AuditDismissalSave). Returns every dismissed key. */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as AuditDismissalSave | null
  if (!body || typeof body.key !== "string" || !body.key || body.key.length > 200 || typeof body.dismissed !== "boolean")
    return fail("VALIDATION_ERROR", "Send the note's key and whether it's dismissed.")
  try {
    await setDismissed(user.userId, body.key, body.dismissed)
    return ok({ keys: await listDismissed(user.userId) })
  } catch {
    return fail("SERVER", "We couldn't save that.")
  }
}
