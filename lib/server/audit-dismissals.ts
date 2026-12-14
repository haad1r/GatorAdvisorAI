import "server-only"
import { db } from "@/lib/server/db"

/* Postgres "undefined table": the audit_dismissals migration isn't applied yet, so nothing is dismissed. */
const NO_TABLE = "42P01"

export async function listDismissed(userId: string): Promise<string[]> {
  const found = await db().from("audit_dismissals").select("item_key").eq("user_id", userId)
  if (found.error?.code === NO_TABLE) return []
  if (found.error) throw found.error
  return (found.data as { item_key: string }[]).map((r) => r.item_key)
}

export async function setDismissed(userId: string, key: string, dismissed: boolean) {
  const table = db().from("audit_dismissals")
  const done = dismissed
    ? await table.upsert({ user_id: userId, item_key: key }, { onConflict: "user_id,item_key", ignoreDuplicates: true })
    : await table.delete().eq("user_id", userId).eq("item_key", key)
  if (done.error) throw done.error
}
