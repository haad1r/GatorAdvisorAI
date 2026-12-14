import { describe, expect, it, vi } from "vitest"
import { cachedGets, newCache } from "./cache"
import type { ApiResult, Transport } from "./types"

const ok = (data: unknown) => ({ ok: true, data }) as ApiResult<unknown>
function deferred() {
  let resolve!: (value: ApiResult<unknown>) => void
  const promise = new Promise<ApiResult<unknown>>((r) => (resolve = r))
  return { promise, resolve }
}
const counting = () => {
  let n = 0
  return vi.fn<Transport>(async () => ok(++n))
}

describe("cachedGets", () => {
  it("answers a repeated GET from memory until it expires", async () => {
    let t = 0
    const transport = counting()
    const send = cachedGets(transport, newCache(), { ttlMs: 1000, now: () => t })
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok(1))
    t = 999
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok(1))
    t = 1000
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok(2))
  })

  it("shares one request between identical GETs in flight", async () => {
    const d = deferred()
    const transport = vi.fn<Transport>(() => d.promise)
    const send = cachedGets(transport)
    const a = send({ method: "GET", path: "/api/audit" })
    const b = send({ method: "GET", path: "/api/audit" })
    d.resolve(ok(1))
    expect(await a).toBe(await b)
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it("forgets everything on a write, and keeps nothing a GET started before it", async () => {
    const d = deferred()
    const transport = vi.fn<Transport>().mockReturnValueOnce(d.promise).mockResolvedValue(ok("fresh"))
    const send = cachedGets(transport)
    const early = send({ method: "GET", path: "/api/plan" })
    await send({ method: "PUT", path: "/api/plan", body: {} })
    d.resolve(ok("stale"))
    expect(await early).toEqual(ok("stale"))
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok("fresh"))
  })

  it("keeps what it has through a POST that only previews", async () => {
    const transport = counting()
    const send = cachedGets(transport, newCache())
    await send({ method: "GET", path: "/api/plan" })
    await send({ method: "POST", path: "/api/plan/move", body: {} })
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok(1))
  })

  it("never keeps a failure", async () => {
    const transport = vi.fn<Transport>().mockResolvedValueOnce({ ok: false, error: { code: "SERVER", message: "down" } }).mockResolvedValue(ok(2))
    const send = cachedGets(transport)
    expect((await send({ method: "GET", path: "/api/plan" })).ok).toBe(false)
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok(2))
  })

  it("keeps answers apart by path and scope", async () => {
    let scope = "a"
    const transport = counting()
    const send = cachedGets(transport, newCache(), { scope: () => scope })
    await send({ method: "GET", path: "/api/plan" })
    await send({ method: "GET", path: "/api/plan?id=x" })
    scope = "b"
    await send({ method: "GET", path: "/api/plan" })
    expect(transport).toHaveBeenCalledTimes(3)
  })

  it("stores what a write already answered as the GET that would return it", async () => {
    const transport = vi.fn<Transport>().mockResolvedValue(ok("saved"))
    const send = cachedGets(transport, newCache(), { seed: (r, result) => (r.path === "/api/plan" ? [["/api/plan", result]] : []) })
    await send({ method: "PUT", path: "/api/plan", body: {} })
    expect(await send({ method: "GET", path: "/api/plan" })).toEqual(ok("saved"))
    expect(transport).toHaveBeenCalledTimes(1)
  })
})
