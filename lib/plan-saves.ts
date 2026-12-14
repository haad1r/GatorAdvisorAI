import type { ApiError, ApiResult } from "@/lib/api/types"

/**
 * Sends queued plan saves one at a time; `take` hands over the newest one still waiting.
 * Every save the server accepts is confirmed at once, even with another behind it, so
 * a later failure falls back to what is really saved. `done` runs when nothing is left.
 */
export async function drainSaves<Request, Saved>(queue: {
  take: () => Request | null
  send: (request: Request) => Promise<ApiResult<Saved>>
  confirm: (request: Request, saved: Saved) => void
  done: (saved: Saved) => void
  fail: (request: Request, error: ApiError) => void
}) {
  let saved: Saved | null = null
  for (let next = queue.take(); next !== null; next = queue.take()) {
    const result = await queue.send(next)
    if (!result.ok) return queue.fail(next, result.error)
    saved = result.data
    queue.confirm(next, saved)
  }
  if (saved !== null) queue.done(saved)
}
