import type { ApiErrorCode } from "@/lib/api/types"
import type { FieldErrors } from "@/lib/forms"

/* The client turns these back into ApiError (lib/api/transport.ts). */
const STATUS: Record<Exclude<ApiErrorCode, "NETWORK">, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  STALE_WRITE: 409,
  QUOTA_EXCEEDED: 429,
  SERVER: 500,
}

export function ok<T>(data: T, status = 200) {
  return Response.json(data, { status })
}

export function fail(code: keyof typeof STATUS, message: string, fieldErrors?: FieldErrors) {
  return Response.json({ error: { code, message, fieldErrors } }, { status: STATUS[code] })
}

/**
 * Runs a handler's work and turns an unexpected throw (a database or engine
 * failure nothing checked for) into the documented SERVER error. The message is
 * ours; the thrown error is logged on the server and never sent.
 */
export async function guarded(work: () => Promise<Response>, message: string): Promise<Response> {
  try {
    return await work()
  } catch (e) {
    console.error(message, e)
    return fail("SERVER", message)
  }
}
