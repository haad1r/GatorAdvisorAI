import type { ApiResult, Transport } from "./types"

type Pending = Map<string, Promise<ApiResult<unknown>>>

/** Identical GETs made while one is still loading share its answer, so a page whose parts each ask for the plan loads it once. */
export function dedupeGets(transport: Transport, pending: Pending = new Map()): Transport {
  return (request) => {
    if (request.method !== "GET") return transport(request)
    const hit = pending.get(request.path)
    if (hit) return hit
    const result = transport(request).finally(() => pending.delete(request.path))
    pending.set(request.path, result)
    return result
  }
}
