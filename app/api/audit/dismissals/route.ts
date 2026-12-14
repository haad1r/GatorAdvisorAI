import { listDismissed, setDismissed } from "@/lib/server/audit-dismissals"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import type { AuditDismissalSave } from "@/lib/api/types"

export const runtime = "nodejs"

/* A warning's key as lib/server/audit-items.ts makes it; fixes can't be dismissed. */
const KEY = /^warning:[^\n]{0,180}:[0-9a-f]{10}$/
const MAX_DISMISSED = 200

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
  if (!body || typeof body.key !== "string" || !KEY.test(body.key) || typeof body.dismissed !== "boolean")
    return fail("VALIDATION_ERROR", "Send the note's key and whether it's dismissed.")
  try {
    if (body.dismissed) {
      const kept = await listDismissed(user.userId)
      if (kept.length >= MAX_DISMISSED && !kept.includes(body.key)) return fail("VALIDATION_ERROR", "You've dismissed as many notes as we keep. Restore one first.")
    }
    await setDismissed(user.userId, body.key, body.dismissed)
    return ok({ keys: await listDismissed(user.userId) })
  } catch {
    return fail("SERVER", "We couldn't save that.")
  }
}
