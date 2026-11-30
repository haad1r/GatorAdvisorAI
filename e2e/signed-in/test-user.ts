import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createClerkClient } from "@clerk/backend"
import { createClient } from "@supabase/supabase-js"

/* The one throwaway student a run creates. Only this id is ever deleted. */
export type TestUser = { id: string; email: string }

const FILE = join(process.cwd(), "test-results", ".signed-in-user.json")

export function saveTestUser(user: TestUser) {
  writeFileSync(FILE, JSON.stringify(user))
}

export function loadTestUser(): TestUser | null {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) as TestUser
  } catch {
    return null
  }
}

/** .env.local's values, without overriding anything already set. */
export function loadEnv() {
  try {
    process.loadEnvFile(".env.local")
  } catch {}
}

export function clerkBackend() {
  const secretKey = process.env.CLERK_SECRET_KEY
  if (!secretKey?.startsWith("sk_test_")) throw new Error("Signed-in tests need a Clerk development secret key (sk_test_) in .env.local.")
  return createClerkClient({ secretKey })
}

export function database() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error("Signed-in tests need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local.")
  return createClient(url, key, { auth: { persistSession: false } })
}

/** Deletes the test student's rows (profiles cascades to the rest) and Clerk user. Safe to run twice. */
export async function removeTestUser(user: TestUser) {
  // @ufl.edu is a domain real students use, so match the whole shape global setup creates.
  if (!user.id.startsWith("user_") || !/^gatoradvisor-e2e-[a-z0-9]+\+clerk_test@ufl\.edu$/.test(user.email))
    throw new Error(`Refusing to delete ${user.id}: not a test user.`)
  const db = database()
  for (const table of ["profiles", "account_deletions"]) {
    const { error } = await db.from(table).delete().eq("user_id", user.id)
    if (error) throw new Error(`Couldn't clean up ${table}: ${error.message}`)
  }
  await clerkBackend()
    .users.deleteUser(user.id)
    .catch((e: { status?: number }) => {
      if (e?.status !== 404) throw e
    })
}
