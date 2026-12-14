import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: [] })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { PUT } = await import("./route")

const KEY = "warning:ugeng-cps_bscs:core:0123456789"
const put = (body: unknown) => PUT(new Request("http://test/api/audit/dismissals", { method: "PUT", body: JSON.stringify(body) }))
const wrote = () => database.queries.find((q) => argsOf(q, "upsert"))

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = () => ({ data: [] })
  database.queries.length = 0
})

describe("PUT /api/audit/dismissals", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await put({ key: KEY, dismissed: true })).status).toBe(401)
    expect(database.queries).toHaveLength(0)
  })

  it("takes only a warning's key, saving nothing otherwise", async () => {
    for (const key of ["anything", "fix:p1:core:0123456789", `warning:${"x".repeat(200)}:0123456789`])
      expect((await put({ key, dismissed: true })).status).toBe(400)
    expect(database.queries).toHaveLength(0)
  })

  it("saves a note for the signed-in student", async () => {
    expect((await put({ key: KEY, dismissed: true, userId: "user_b" })).status).toBe(200)
    expect(argsOf(wrote()!, "upsert")![0]).toEqual({ user_id: "user_a", item_key: KEY })
  })

  it("stops at 200 notes", async () => {
    database.respond = () => ({ data: Array.from({ length: 200 }, (_, i) => ({ item_key: `warning::${i}:0123456789` })) })
    expect((await put({ key: KEY, dismissed: true })).status).toBe(400)
    expect(wrote()).toBeUndefined()
  })
})
