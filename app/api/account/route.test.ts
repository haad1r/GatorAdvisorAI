import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null, email: "a@ufl.edu", deleted: [] as string[], fail: null as null | { status: number; message: string } }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: clerk.userId, sessionClaims: { email: clerk.email, email_verified: true } }),
  clerkClient: async () => ({
    users: {
      deleteUser: async (id: string) => {
        if (clerk.fail) throw clerk.fail
        clerk.deleted.push(id)
      },
    },
  }),
}))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { DELETE } = await import("./route")

const wrote = (column: string) => database.queries.some((q) => q.table === "account_deletions" && column in ((argsOf(q, "update")?.[0] ?? {}) as object))
const profileDelete = () => database.queries.find((q) => q.table === "profiles" && argsOf(q, "delete"))

beforeEach(() => {
  clerk.userId = "user_a"
  clerk.email = "a@ufl.edu"
  clerk.deleted = []
  clerk.fail = null
  database.respond = () => ({ data: null })
  database.queries.length = 0
})

describe("DELETE /api/account", () => {
  it("is 401 signed out and deletes nothing", async () => {
    clerk.userId = null
    expect((await DELETE()).status).toBe(401)
    expect(database.queries).toHaveLength(0)
    expect(clerk.deleted).toEqual([])
  })

  it("deletes only the signed-in student's profile, then their Clerk account, recording both", async () => {
    const res = await DELETE()
    expect(res.status).toBe(200)
    expect(has(profileDelete()!, "eq", "user_id", "user_a")).toBe(true)
    expect(clerk.deleted).toEqual(["user_a"])
    expect(wrote("database_done_at")).toBe(true)
    expect(wrote("clerk_done_at")).toBe(true)
    for (const q of database.queries.filter((q) => argsOf(q, "eq"))) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })

  it("still works for a blocked (non-UF) account", async () => {
    clerk.email = "a@gmail.com"
    expect((await DELETE()).status).toBe(200)
    expect(clerk.deleted).toEqual(["user_a"])
  })

  it("keeps the Clerk account when the database delete fails", async () => {
    database.respond = (q) => (argsOf(q, "delete") ? { error: { message: "db down" } } : { data: null })
    expect((await DELETE()).status).toBe(500)
    expect(clerk.deleted).toEqual([])
    expect(wrote("database_done_at")).toBe(false)
    expect(wrote("last_error")).toBe(true)
  })

  it("never reports success when Clerk fails", async () => {
    clerk.fail = { status: 500, message: "clerk down" }
    const res = await DELETE()
    expect(res.status).toBe(500)
    expect((await res.json()).error.message).toMatch(/wasn't fully deleted/)
    expect(wrote("clerk_done_at")).toBe(false)
  })

  it("finishes on a retry when the Clerk account is already gone, counting attempts", async () => {
    clerk.fail = { status: 404, message: "not found" }
    database.respond = (q) => (q.table === "account_deletions" && argsOf(q, "select") ? { data: { attempts: 1 } } : { data: null })
    expect((await DELETE()).status).toBe(200)
    const upsert = database.queries.find((q) => argsOf(q, "upsert"))!
    expect(argsOf(upsert, "upsert")![0]).toMatchObject({ user_id: "user_a", attempts: 2 })
    expect(wrote("clerk_done_at")).toBe(true)
  })
})
