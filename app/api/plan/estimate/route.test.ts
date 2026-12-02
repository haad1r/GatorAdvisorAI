import { beforeEach, describe, expect, it, vi } from "vitest"

// Each case plans a whole degree against the real catalog, several times over.
vi.setConfig({ testTimeout: 30_000 })
import { fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import type { PlanEstimate } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const route = await import("./route")
const { resetLimits } = await import("@/lib/server/rate-limit")
const { getEngine } = await import("@/lib/server/engine")

const send = (body: unknown) => route.POST(new Request("http://test/api/plan/estimate", { method: "POST", body: JSON.stringify(body) }))
const withProfile = (q: Query): Result => {
  if (q.table === "profiles") return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026", expected_graduation: "Spring 2030" } }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = withProfile
  database.queries.length = 0
  resetLimits()
})

describe("POST /api/plan/estimate", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await send({ programIds: ["ugeng-cps_bscs"] })).status).toBe(401)
  })

  it("is 400 for a body that isn't a list of program ids", async () => {
    for (const body of [null, {}, { programIds: "ugeng-cps_bscs" }, { programIds: [1] }]) {
      const res = await send(body)
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR")
    }
  })

  it("is 400 for none, too many, or a program the catalog doesn't have", async () => {
    expect((await send({ programIds: [] })).status).toBe(400)
    expect((await send({ programIds: ["a", "b", "c", "d", "e", "f", "g"] })).status).toBe(400)
    expect((await send({ programIds: ["nope"] })).status).toBe(400)
    expect((await send({ programIds: ["constructor"] })).status).toBe(400)
  })

  it("answers what each program adds, and saves nothing", async () => {
    const res = await send({ programIds: ["ugeng-cps_bscs", "uglas-sta_umn"] })
    expect(res.status).toBe(200)
    const body = (await res.json()) as PlanEstimate
    expect(body.programs.map((p) => p.id)).toEqual(["ugeng-cps_bscs", "uglas-sta_umn"])
    expect(body.total).toBe(body.programs.reduce((n, p) => n + (p.adds ?? 0), 0))
    expect(database.queries.some((q) => q.calls.some(([m]) => ["insert", "update", "upsert", "delete"].includes(m)))).toBe(false)
  })

  it("runs the planner once for repeated identical requests, and again for a different order", async () => {
    const spy = vi.spyOn(getEngine(), "generatePlan")
    try {
      await send({ programIds: ["ugeng-cps_bscs"] })
      const first = spy.mock.calls.length
      expect(first).toBe(1)
      const again = await send({ programIds: ["ugeng-cps_bscs"] })
      expect(again.status).toBe(200)
      expect(spy.mock.calls.length).toBe(first)
      await send({ programIds: ["uglas-sta_umn"] })
      expect(spy.mock.calls.length).toBe(first + 1)
    } finally {
      spy.mockRestore()
    }
  })

  it("keeps one student's cached answer from another's", async () => {
    await send({ programIds: ["ugeng-cps_bscs"] })
    const spy = vi.spyOn(getEngine(), "generatePlan")
    try {
      clerk.userId = "user_b"
      await send({ programIds: ["ugeng-cps_bscs"] })
      expect(spy.mock.calls.length).toBe(1)
    } finally {
      spy.mockRestore()
    }
  })

  it("is 429 past 30 calls a minute for one student, and only for that student", async () => {
    // A bad program id is refused after the limiter counts it, so the loop doesn't run the planner.
    for (let i = 0; i < 30; i++) expect((await send({ programIds: ["nope"] })).status).toBe(400)
    const over = await send({ programIds: ["nope"] })
    expect(over.status).toBe(429)
    expect((await over.json()).error.code).toBe("QUOTA_EXCEEDED")
    clerk.userId = "user_b"
    expect((await send({ programIds: ["nope"] })).status).toBe(400)
  })
})
