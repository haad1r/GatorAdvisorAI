import { describe, expect, it, vi } from "vitest"
import { dedupeGets } from "./dedupe"
import type { ApiResult } from "./types"

function deferred() {
  let resolve!: (value: ApiResult<unknown>) => void
  const promise = new Promise<ApiResult<unknown>>((r) => (resolve = r))
  return { promise, resolve }
}

describe("dedupeGets", () => {
  it("shares one request between identical GETs in flight", async () => {
    const d = deferred()
    const transport = vi.fn(() => d.promise)
    const send = dedupeGets(transport)
    const a = send({ method: "GET", path: "/api/plan" })
    const b = send({ method: "GET", path: "/api/plan" })
    d.resolve({ ok: true, data: 1 } as ApiResult<unknown>)
    expect(await a).toBe(await b)
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it("asks again once the first answer is back", async () => {
    const transport = vi.fn(async () => ({ ok: true, data: 1 }) as ApiResult<unknown>)
    const send = dedupeGets(transport)
    await send({ method: "GET", path: "/api/plan" })
    await send({ method: "GET", path: "/api/plan" })
    expect(transport).toHaveBeenCalledTimes(2)
  })

  it("keeps different paths and writes separate", async () => {
    const d = deferred()
    const transport = vi.fn(() => d.promise)
    const send = dedupeGets(transport)
    send({ method: "GET", path: "/api/plan" })
    send({ method: "GET", path: "/api/plan?id=x" })
    send({ method: "PUT", path: "/api/plan", body: {} })
    send({ method: "PUT", path: "/api/plan", body: {} })
    expect(transport).toHaveBeenCalledTimes(4)
    d.resolve({ ok: true, data: 1 } as ApiResult<unknown>)
  })

  it("lets a failed GET be retried", async () => {
    const transport = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ ok: true, data: 2 })
    const send = dedupeGets(transport)
    await expect(send({ method: "GET", path: "/api/audit" })).rejects.toThrow("down")
    await expect(send({ method: "GET", path: "/api/audit" })).resolves.toEqual({ ok: true, data: 2 })
  })
})
