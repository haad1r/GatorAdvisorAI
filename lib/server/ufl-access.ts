import { clerkClient } from "@clerk/nextjs/server"
import { isUflEmail, uflFromClaims } from "@/lib/auth/ufl"

/* Used by proxy.ts as well as route handlers. */

export type UflAccess = "allowed" | "blocked" | "unknown"

/* Short, so a changed or newly verified email takes effect quickly. */
const ALLOWED_MS = 60_000
const BLOCKED_MS = 5_000
const MAX_ENTRIES = 5_000

const cache = new Map<string, { access: UflAccess; until: number }>()

export function clearUflCache() {
  cache.clear()
}

async function lookUp(userId: string): Promise<UflAccess> {
  const hit = cache.get(userId)
  if (hit && hit.until > Date.now()) return hit.access

  let access: UflAccess
  try {
    const user = await (await clerkClient()).users.getUser(userId)
    const primary = user.primaryEmailAddress
    access = primary?.verification?.status === "verified" && isUflEmail(primary.emailAddress) ? "allowed" : "blocked"
  } catch (e) {
    // Not cached: the next request tries again.
    console.error("UF email lookup failed:", (e as { status?: number }).status ?? (e as Error).message)
    return "unknown"
  }

  if (cache.size >= MAX_ENTRIES) cache.clear()
  cache.set(userId, { access, until: Date.now() + (access === "allowed" ? ALLOWED_MS : BLOCKED_MS) })
  return access
}

/**
 * Whether this signed-in user's primary email is a verified @ufl.edu one. The
 * session token answers when it carries the claims; otherwise Clerk's backend
 * does. "unknown" means the lookup failed: never treat it as allowed for data.
 */
export async function uflAccess(userId: string, claims: Record<string, unknown> | null | undefined): Promise<UflAccess> {
  const fromClaims = uflFromClaims(claims)
  if (fromClaims !== null) return fromClaims ? "allowed" : "blocked"
  return lookUp(userId)
}
