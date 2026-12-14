import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: [] })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET, PUT } = await import("./route")

const put = (body: unknown) => PUT(new Request("http://test/api/course-colors", { method: "PUT", body: JSON.stringify(body) }))
const wrote = (method: string) => database.queries.find((q) => argsOf(q, method))

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = () => ({ data: [{ course_code: "COP3503C", color: "green" }] })
  database.queries.length = 0
})

describe("/api/course-colors", () => {
  it("is 401 signed out, without touching the database", async () => {
    clerk.userId = null
    expect((await GET()).status).toBe(401)
    expect((await put({ courseCode: "COP3503C", color: "green" })).status).toBe(401)
    expect(database.queries).toHaveLength(0)
  })

  it("lists only the signed-in student's colours", async () => {
    expect(await (await GET()).json()).toEqual({ colors: { COP3503C: "green" } })
    expect(has(database.queries[0], "eq", "user_id", "user_a")).toBe(true)
  })

  it("refuses a colour that isn't offered and a bad course code, saving nothing", async () => {
    expect((await put({ courseCode: "COP3503C", color: "pink" })).status).toBe(400)
    expect((await put({ courseCode: "COP 3503C", color: "green" })).status).toBe(400)
    expect(database.queries).toHaveLength(0)
  })

  it("saves a colour for the signed-in student, and null removes it", async () => {
    expect((await put({ courseCode: "COP3503C", color: "blue", userId: "user_b" })).status).toBe(200)
    expect(argsOf(wrote("upsert")!, "upsert")![0]).toEqual({ user_id: "user_a", course_code: "COP3503C", color: "blue" })
    expect((await put({ courseCode: "COP3503C", color: null })).status).toBe(200)
    expect(has(wrote("delete")!, "eq", "user_id", "user_a")).toBe(true)
  })
})
