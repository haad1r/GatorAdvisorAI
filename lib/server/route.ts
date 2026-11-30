import "server-only"
import { auth } from "@clerk/nextjs/server"
import { fail } from "@/lib/server/responses"

/** The signed-in user's Clerk id, or a 401 to return as is. Never trust a user id from the request. */
export async function requireUser(): Promise<{ userId: string } | { response: Response }> {
  const { userId } = await auth()
  return userId ? { userId } : { response: fail("UNAUTHENTICATED", "Sign in to continue.") }
}

export type DbError = { code?: string; message?: string } | null | undefined

/**
 * A Postgres error as the API error the client understands. P0409 is raised by
 * save_coursework (and later functions) for a stale version; the others are
 * check constraints, bad input and a missing parent row.
 */
export function dbError(error: DbError, fallback: string) {
  switch (error?.code) {
    case "P0409":
      return fail("STALE_WRITE", "This was changed somewhere else. Reload to see the latest version.")
    case "23514":
    case "22P02":
      return fail("VALIDATION_ERROR", "Some values aren't allowed. Check the fields and try again.")
    case "23503":
      return fail("NOT_FOUND", "Finish setting up your profile first.")
    default:
      return fail("SERVER", fallback)
  }
}

export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null)
}
