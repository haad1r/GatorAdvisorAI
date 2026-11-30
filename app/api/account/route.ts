import { clerkClient } from "@clerk/nextjs/server"
import { db } from "@/lib/server/db"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

const PARTIAL = "Your account wasn't fully deleted. Try again to finish."

async function mark(userId: string, values: Record<string, unknown>) {
  const { error } = await db().from("account_deletions").update(values).eq("user_id", userId)
  if (error) throw error
}

/**
 * Deletes the database rows (one profile delete; the cascade removes the rest),
 * then the Clerk account. Progress is recorded in account_deletions, every step
 * is safe to repeat, and success is only reported once both are done.
 */
export async function DELETE() {
  // A blocked (non-UF) account can still delete itself.
  const user = await requireUser({ anyEmail: true })
  if ("response" in user) return user.response
  const { userId } = user

  try {
    const earlier = await db().from("account_deletions").select("attempts").eq("user_id", userId).maybeSingle()
    if (earlier.error) throw earlier.error
    const started = await db()
      .from("account_deletions")
      .upsert({ user_id: userId, attempts: (earlier.data?.attempts ?? 0) + 1, last_error: null }, { onConflict: "user_id" })
    if (started.error) throw started.error

    const removed = await db().from("profiles").delete().eq("user_id", userId)
    if (removed.error) throw removed.error
    await mark(userId, { database_done_at: new Date().toISOString() })

    try {
      const clerk = await clerkClient()
      await clerk.users.deleteUser(userId)
    } catch (e) {
      // Already gone (an earlier attempt got this far) counts as done.
      if ((e as { status?: number }).status !== 404) throw e
    }
    await mark(userId, { clerk_done_at: new Date().toISOString() })
    return ok(null)
  } catch (e) {
    const message = (e as { message?: string }).message ?? "unknown error"
    // Best effort: the failure is reported to the student either way.
    await db().from("account_deletions").update({ last_error: message.slice(0, 500) }).eq("user_id", userId)
    return fail("SERVER", PARTIAL)
  }
}
