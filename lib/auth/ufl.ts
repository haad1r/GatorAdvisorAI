/*
 * "Is this a UF account?" Pure, so the sign-up form and the server agree.
 * Only the server's answer (lib/server/ufl-access.ts) protects anything.
 */
export const NOT_UFL_MESSAGE =
  "Only @ufl.edu accounts can use GatorAdvisor. Your primary email must be a verified @ufl.edu address."
export const UFL_CHECK_FAILED_MESSAGE = "We couldn't confirm your UF email just now. Try again in a moment."

/** Exactly one "@", something before it, and nothing but ufl.edu after it: no subdomains or lookalikes. */
export function isUflEmail(email: unknown): boolean {
  if (typeof email !== "string" || /\s/.test(email)) return false
  const [local, domain, ...rest] = email.split("@")
  return rest.length === 0 && !!local && domain?.toLowerCase() === "ufl.edu"
}

/**
 * The answer from the session token's `email` and `email_verified` claims, or
 * null when the token doesn't carry them (the Clerk dashboard hasn't been set
 * up to add them) and the account has to be looked up instead.
 */
export function uflFromClaims(claims: Record<string, unknown> | null | undefined): boolean | null {
  const email = claims?.email
  const verified = claims?.email_verified
  if (typeof email !== "string" || !email || typeof verified !== "boolean") return null
  return verified && isUflEmail(email)
}
