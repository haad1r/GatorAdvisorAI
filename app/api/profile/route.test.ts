import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({
  userId: "user_a" as string | null,
  email: "a@ufl.edu" as string | null,
}))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))

vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }),
  currentUser: async () => (clerk.email ? { primaryEmailAddress: { emailAddress: clerk.email } } : null),
}))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET, PUT } = await import("./route")

warmEngine()

const row = {
  preferred_name: "Alex",
  class_standing: "sophomore",
  program_id: "ugeng-cps_bscs",
  catalog_year: "2026-2027",
  entry_term: "Fall 2025",
  expected_graduation: "Spring 2029",
}
const profile = {
  preferredName: "Alex",
  classStanding: "sophomore",
  major: "ugeng-cps_bscs",
  catalogYear: "2026-2027",
  entryTerm: "Fall 2025",
  expectedGraduation: "Spring 2029",
}
const put = (body: unknown) =>
  PUT(new Request("http://test/api/profile", { method: "PUT", body: JSON.stringify(body) }))

beforeEach(() => {
  clerk.userId = "user_a"
  clerk.email = "a@ufl.edu"
  database.respond = () => ({ data: null })
  database.queries.length = 0
})

describe("GET /api/profile", () => {
  it("is 401 when signed out, without touching the database", async () => {
    clerk.userId = null
    const res = await GET()
    expect(res.status).toBe(401)
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED")
  })

  it("reads only the signed-in user's row", async () => {
    database.respond = () => ({ data: row })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(profile)
    expect(has(database.queries[0], "eq", "user_id", "user_a")).toBe(true)
  })

  it("is 404 before onboarding", async () => {
    const res = await GET()
    expect(res.status).toBe(404)
  })

  it("is 500 when the database fails", async () => {
    database.respond = () => ({ error: { code: "XX000", message: "boom" } })
    expect((await GET()).status).toBe(500)
  })

  it("answers an unexpected throw in the documented shape, without leaking it", async () => {
    database.respond = () => {
      throw new Error("connection string postgres://secret")
    }
    const res = await GET()
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error.code).toBe("SERVER")
    expect(JSON.stringify(body)).not.toMatch(/secret|postgres/)
  })
})

describe("PUT /api/profile", () => {
  it("answers an unexpected throw in the documented shape, without leaking it", async () => {
    database.respond = () => {
      throw new Error("connection string postgres://secret")
    }
    const res = await put(profile)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error.code).toBe("SERVER")
    expect(JSON.stringify(body)).not.toMatch(/secret|postgres/)
  })

  it("rejects a body that isn't JSON", async () => {
    const res = await PUT(new Request("http://test/api/profile", { method: "PUT", body: "nope" }))
    expect(res.status).toBe(400)
  })

  it("returns field errors and saves nothing for invalid fields", async () => {
    const res = await put({ ...profile, classStanding: "wizard" })
    expect(res.status).toBe(400)
    expect((await res.json()).error.fieldErrors.classStanding).toBeTruthy()
    expect(database.queries).toHaveLength(0)
  })

  it("only accepts a real catalog major or undeclared, never a placeholder id", async () => {
    const placeholder = await put({ ...profile, major: "computer-science" })
    expect(placeholder.status).toBe(400)
    expect((await placeholder.json()).error.fieldErrors.major).toBeTruthy()
    const oldYear = await put({ ...profile, catalogYear: "2023-2024" })
    expect((await oldYear.json()).error.fieldErrors.catalogYear).toBeTruthy()
    database.respond = (q) => ({ data: q.table === "profiles" ? { ...row, program_id: "undeclared" } : null })
    expect((await put({ ...profile, major: "undeclared" })).status).toBe(200)
  })

  it("takes the user id and email from Clerk, never from the body", async () => {
    database.respond = (q) => ({ data: q.table === "profiles" ? row : null })
    const res = await put({ ...profile, userId: "user_b", email: "b@ufl.edu" })
    expect(res.status).toBe(200)
    const [, [values]] = database.queries.find((q) => q.table === "profiles")!.calls.find(([m]) => m === "upsert")!
    expect(values).toMatchObject({ user_id: "user_a", email: "a@ufl.edu" })
  })

  it("stores the new email after it changes in Clerk, on the next save", async () => {
    database.respond = (q) => ({ data: q.table === "profiles" ? row : null })
    const saved = () => database.queries.filter((q) => q.table === "profiles").flatMap((q) => q.calls.filter(([m]) => m === "upsert").map(([, [v]]) => (v as { email: string }).email))
    await put(profile)
    clerk.email = "a.new@ufl.edu"
    await put(profile)
    expect(saved()).toEqual(["a@ufl.edu", "a.new@ufl.edu"])
  })

  it("refuses a save when the Clerk account has no email", async () => {
    clerk.email = null
    expect((await put(profile)).status).toBe(400)
    expect(database.queries.some((q) => q.calls.some(([m]) => m === "upsert"))).toBe(false)
  })

  it("refuses to recreate a profile for an account that is being deleted", async () => {
    database.respond = (q) => ({ data: q.table === "account_deletions" ? { user_id: "user_a" } : null })
    expect((await put(profile)).status).toBe(403)
    expect(database.queries.some((q) => q.table === "profiles")).toBe(false)
  })
})
