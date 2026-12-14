import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { PATCH, DELETE } = await import("./route")

const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
const row = { id: ID, title: "Minor in stats", created_at: "2026-11-29T00:00:00Z", updated_at: "2026-11-29T00:00:00Z" }
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const rename = (body: unknown, id?: string) => PATCH(new Request("http://test", { method: "PATCH", body: JSON.stringify(body) }), ctx(id))
const remove = (id?: string) => DELETE(new Request("http://test", { method: "DELETE" }), ctx(id))

beforeEach(() => {
  clerk.userId = "user_a"
  database.queries.length = 0
  database.respond = (q) => ({ data: q.table === "chat_conversations" ? (argsOf(q, "delete") ? [{ id: ID }] : row) : null })
})

describe("renaming and deleting a conversation", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect([(await rename({ title: "x" })).status, (await remove()).status]).toEqual([401, 401])
    expect(database.queries).toHaveLength(0)
  })

  it("renames the student's own conversation", async () => {
    const response = await rename({ title: "  Minor in stats  " })
    expect(response.status).toBe(200)
    expect((await response.json()).title).toBe("Minor in stats")
    const q = database.queries[0]
    expect(argsOf(q, "update")![0]).toEqual({ title: "Minor in stats" })
    expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })

  it("rejects an empty or long name", async () => {
    expect((await rename({ title: " " })).status).toBe(400)
    expect((await rename({ title: "x".repeat(121) })).status).toBe(400)
    expect(database.queries).toHaveLength(0)
  })

  it("deletes only the student's own conversation", async () => {
    expect((await remove()).status).toBe(200)
    const q = database.queries[0]
    expect(argsOf(q, "delete")).toBeTruthy()
    expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    expect(has(q, "eq", "id", ID)).toBe(true)
  })

  it("is 404 for another student's conversation or a bad id", async () => {
    database.respond = (q) => ({ data: argsOf(q, "delete") ? [] : null })
    expect((await rename({ title: "x" })).status).toBe(404)
    expect((await remove()).status).toBe(404)
    expect((await remove("nope")).status).toBe(404)
  })
})
