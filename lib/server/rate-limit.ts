import "server-only"

/*
 * A small in-memory limiter and answer cache for cheap-to-call but costly-to-run
 * endpoints (the plan estimate runs the planner up to 6 times). The advisor's
 * usage limit lives in the database (ai-usage.ts) because it spends money; this
 * one only protects CPU, so it is per server instance: on serverless, a burst
 * spread over several instances gets several allowances. Good enough to stop a
 * stuck client or a loop, not a determined attacker (that is the firewall's job).
 */

type Hits = { start: number; count: number }
const windows = new Map<string, Hits>()
const MAX_KEYS = 5_000

/** Counts one call for `key`; false when it is over `limit` in the current window of `windowMs`. */
export function allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const hit = windows.get(key)
  if (!hit || now - hit.start >= windowMs) {
    if (windows.size >= MAX_KEYS) for (const [k, v] of windows) if (now - v.start >= windowMs) windows.delete(k)
    if (windows.size >= MAX_KEYS) windows.clear()
    windows.set(key, { start: now, count: 1 })
    return true
  }
  hit.count += 1
  return hit.count <= limit
}

/** Remembers answers for `ttlMs`, at most `max` of them (oldest out first). */
export function createCache<T>(ttlMs: number, max: number) {
  const store = new Map<string, { at: number; value: T }>()
  return {
    get(key: string, now = Date.now()): T | undefined {
      const hit = store.get(key)
      if (!hit) return undefined
      if (now - hit.at >= ttlMs) {
        store.delete(key)
        return undefined
      }
      return hit.value
    },
    set(key: string, value: T, now = Date.now()) {
      store.delete(key)
      store.set(key, { at: now, value })
      while (store.size > max) store.delete(store.keys().next().value as string)
    },
    clear: () => store.clear(),
  }
}

/** For tests. */
export const resetLimits = () => windows.clear()
