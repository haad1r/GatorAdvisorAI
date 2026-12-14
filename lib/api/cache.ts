import type { ApiRequest, ApiResult, Transport } from "./types"

type Result = ApiResult<unknown>

export type GetCache = {
  pending: Map<string, Promise<Result>>
  done: Map<string, { at: number; result: Result }>
  /** Bumped by every write, so a GET that started before it isn't kept. */
  generation: number
}

export const newCache = (): GetCache => ({ pending: new Map(), done: new Map(), generation: 0 })

export function clearCache(cache: GetCache) {
  cache.pending.clear()
  cache.done.clear()
  cache.generation++
}

/* POSTs that only work something out and change nothing, so what's cached still holds. */
const PREVIEWS = new Set(["/api/plan/move", "/api/plan/estimate", "/api/what-if"])

type Options = {
  ttlMs?: number
  now?: () => number
  /** Part of every key, such as the forced mock scenario. */
  scope?: () => string
  /** Answers a write already gives, stored as the GET paths that would return them. */
  seed?: (request: ApiRequest, result: Result) => [path: string, result: Result][]
}

/**
 * GETs answered in the last few minutes come from memory, and identical GETs
 * in flight share one request, so moving between pages doesn't load everything
 * again. Any write clears it all; failures are never kept.
 */
export function cachedGets(transport: Transport, cache: GetCache = newCache(), { ttlMs = 5 * 60_000, now = Date.now, scope = () => "", seed }: Options = {}): Transport {
  return async (request) => {
    if (request.method === "POST" && PREVIEWS.has(request.path)) return transport(request)
    if (request.method !== "GET") {
      clearCache(cache)
      const result = await transport(request)
      clearCache(cache)
      if (result.ok && seed) for (const [path, seeded] of seed(request, result)) cache.done.set(`${scope()} ${path}`, { at: now(), result: seeded })
      return result
    }
    const key = `${scope()} ${request.path}`
    const hit = cache.done.get(key)
    if (hit && now() - hit.at < ttlMs) return hit.result
    const waiting = cache.pending.get(key)
    if (waiting) return waiting
    const generation = cache.generation
    const result = transport(request).then((r) => {
      if (r.ok && cache.generation === generation) {
        for (const [old, { at }] of cache.done) if (now() - at >= ttlMs) cache.done.delete(old)
        cache.done.set(key, { at: now(), result: r })
      }
      return r
    })
    const tracked = result.finally(() => {
      if (cache.pending.get(key) === tracked) cache.pending.delete(key)
    })
    cache.pending.set(key, tracked)
    return tracked
  }
}
