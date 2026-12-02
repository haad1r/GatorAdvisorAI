import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { POST } = await import("./route")

warmEngine()
const add = (body: unknown) => POST(new Request("http://test/api/plan/add", { method: "POST", body: JSON.stringify(body) }))

/* A new student with nothing saved yet. */
const student = (q: Query): Result => {
  if (q.table === "profiles") return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026", expected_graduation: "Spring 2030" } }
  if (q.table === "plans") return { data: argsOf(q, "insert") || argsOf(q, "update") ? { id: "plan-1" } : null }
  if (q.table === "plan_courses") return { data: argsOf(q, "select") ? [] : null }
  if (q.table === "coursework_records") return { data: null }
  return { data: [] }
}
const wrote = (method: string, table: string) => database.queries.find((q) => q.table === table && argsOf(q, method))

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = student
  database.queries.length = 0
})

// Each add runs the whole planner (about 1.5 s alone, several times that while a full run has every core busy).
describe("POST /api/plan/add", { timeout: 30_000 }, () => {
  it("is 401 signed out and 400 for a bad course or term", async () => {
    clerk.userId = null
    expect((await add({ courseCode: "ENC1101", term: "Spring 2027" })).status).toBe(401)
    clerk.userId = "user_a"
    expect((await add({ courseCode: "nope", term: "Spring 2027" })).status).toBe(400)
    expect((await add({ courseCode: "ENC1101", term: "someday" })).status).toBe(400)
    expect(database.queries).toEqual([])
  })

  it("saves the course as a lock in that term once the planner places it there", async () => {
    const r = await add({ courseCode: "enc 1101", term: "Spring 2027" })
    expect(r.status).toBe(200)
    expect(wrote("insert", "plans")).toBeDefined()
    const rows = argsOf(wrote("upsert", "plan_courses")!, "upsert")![0] as { term: string; course_code: string; locked: boolean }[]
    expect(rows).toContainEqual(expect.objectContaining({ term: "Spring 2027", course_code: "ENC1101", locked: true }))
    for (const q of database.queries.filter((q) => q.table === "plans" || q.table === "plan_courses"))
      if (!argsOf(q, "insert") && !argsOf(q, "upsert")) expect(q.calls.some(([m, a]) => m === "eq" && a[0] === "user_id" && a[1] === "user_a")).toBe(true)
  })

  it("saves nothing when the planner can't place it in that term, and says why", async () => {
    const r = await add({ courseCode: "COP3530", term: "Spring 2027" })
    expect(r.status).toBe(400)
    expect((await r.json()).error.message).toMatch(/^COP3530 can't go in your plan for Spring 2027: Prerequisite not met/)
    expect(wrote("insert", "plans")).toBeUndefined()
    expect(wrote("upsert", "plan_courses")).toBeUndefined()
  })
})
