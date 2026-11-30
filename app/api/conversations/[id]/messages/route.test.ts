import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const messages = await import("./route")
const conversations = await import("../../route")
const { consumeUsage } = await import("@/lib/server/ai-usage")

const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
const row = { id: "m1", role: "user", content: "Hi", sources: null, created_at: "2026-11-29T00:00:00Z" }
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const get = (id?: string) => messages.GET(new Request("http://test"), ctx(id))
const post = (body: unknown) => messages.POST(new Request("http://test", { method: "POST", body: JSON.stringify(body) }), ctx())

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = (q) => {
    if (q.table === "chat_conversations") return { data: argsOf(q, "update") ? null : { id: ID } }
    if (q.table === "chat_messages") return { data: argsOf(q, "insert") ? row : [{ ...row, id: "m2", created_at: "2026-11-29T00:01:00Z" }, row] }
    return { data: null }
  }
  database.queries.length = 0
})

describe("conversation history", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    const all = [get(), post({ content: "x" }), conversations.GET(), conversations.POST(new Request("http://test", { method: "POST", body: "{}" }))]
    expect((await Promise.all(all)).map((r) => r.status)).toEqual([401, 401, 401, 401])
    expect(database.queries).toHaveLength(0)
  })

  it("returns messages oldest first, filtered by the student", async () => {
    const body = await (await get()).json()
    expect(body.map((m: { id: string }) => m.id)).toEqual(["m1", "m2"])
    for (const q of database.queries) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })

  it("is 404 for another student's conversation and for a bad id, without reading messages", async () => {
    database.respond = () => ({ data: null })
    expect((await get()).status).toBe(404)
    expect((await post({ content: "x" })).status).toBe(404)
    expect((await get("nope")).status).toBe(404)
    expect(database.queries.some((q) => q.table === "chat_messages")).toBe(false)
  })

  it("only ever adds the student's own message from the browser", async () => {
    expect((await post({ content: "  Hi  ", role: "assistant", sources: ["made up"] })).status).toBe(201)
    const insert = database.queries.find((q) => q.table === "chat_messages")!
    expect(argsOf(insert, "insert")![0]).toEqual({ conversation_id: ID, user_id: "user_a", role: "user", content: "Hi", sources: null })
  })

  it("rejects an empty or oversized message", async () => {
    expect((await post({ content: " " })).status).toBe(400)
    expect((await post({ content: "x".repeat(9000) })).status).toBe(400)
  })
})

describe("consumeUsage", () => {
  it("passes the limits to the database and returns its answer", async () => {
    database.respond = () => ({ data: { allowed: false, reason: "user_requests", requests: 30, tokens: 10 } })
    expect(await consumeUsage("user_a", { tokens: 500 })).toMatchObject({ allowed: false, reason: "user_requests" })
    expect(database.queries[0].rpc).toMatchObject({ name: "consume_ai_usage", args: { p_user_id: "user_a", p_requests: 1, p_tokens: 500, p_user_request_cap: 30 } })
  })

  it("throws when it can't check, so nothing runs unmetered", async () => {
    database.respond = () => ({ error: { message: "down" } })
    await expect(consumeUsage("user_a")).rejects.toThrow()
  })
})
