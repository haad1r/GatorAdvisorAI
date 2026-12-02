import { beforeEach, describe, expect, it, vi } from "vitest"

// Each case plans a whole degree against the real catalog.
vi.setConfig({ testTimeout: 30_000 })
import { argsOf, fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import type { PlanRequest, PlanResponse } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const route = await import("./route")

const NEW_ID = "00000000-0000-4000-8000-000000000009"
const planRow = (n: number) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, name: `Plan ${n}`, is_primary: n === 1, extra_programs: [], target_graduation: "Spring 2030", max_credits: 15, summer: false, target_mode: "chosen", prefer: [], avoid: [], record_version: 1, version: 1, updated_at: "2026-11-30T00:00:00Z" })
const chosen: PlanRequest = { targetTerm: "Spring 2031", targetMode: "chosen", creditCap: 15, summer: true, summerTerms: ["Summer 2027"], locks: [], prefer: [], removed: [], programIds: ["uglas-sta_ba"] }
const send = (body: unknown) => route.POST(new Request("http://test/api/plans", { method: "POST", body: JSON.stringify(body) }))

/** `existing` plans already saved; an inserted one is there for the reads after it. */
function student(existing: number) {
  let inserted: Record<string, unknown> | null = null
  return (q: Query): Result => {
    if (q.table === "profiles") return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026", expected_graduation: "Spring 2030" } }
    if (q.table === "plans") {
      const insert = argsOf(q, "insert")
      if (insert) {
        inserted = { ...planRow(9), id: NEW_ID, is_primary: existing === 0, ...(insert[0] as Record<string, unknown>) }
        return { data: { id: NEW_ID } }
      }
      return { data: [...Array.from({ length: existing }, (_, i) => planRow(i + 1)), ...(inserted ? [inserted] : [])] }
    }
    return { data: [] }
  }
}
const inserted = () => database.queries.find((q) => q.table === "plans" && argsOf(q, "insert"))

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = student(1)
  database.queries.length = 0
})

describe("POST /api/plans", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await send({ request: chosen })).status).toBe(401)
    expect(inserted()).toBeUndefined()
  })

  it("is 400 for choices that don't validate, saving nothing", async () => {
    for (const request of [{ ...chosen, creditCap: 99 }, { ...chosen, programIds: [] }, { ...chosen, summerTerms: ["Fall 2027"] }, { ...chosen, programIds: ["uglas-sta_ba", "uglas-sta_ba"] }]) {
      const res = await send({ request })
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR")
    }
    expect(inserted()).toBeUndefined()
  })

  it("is 400 for a program the catalog doesn't have", async () => {
    expect((await send({ request: { ...chosen, programIds: ["nope"] } })).status).toBe(400)
    expect(inserted()).toBeUndefined()
  })

  it("saves the student's own choices as a new plan, for the signed-in student", async () => {
    const res = await send({ name: "Stats", request: chosen })
    expect(res.status).toBe(201)
    const body = (await res.json()) as PlanResponse
    expect(body.saved?.id).toBe(NEW_ID)
    expect(argsOf(inserted()!, "insert")![0]).toMatchObject({ user_id: "user_a", name: "Stats", program_id: "uglas-sta_ba", program_ids: ["uglas-sta_ba"], summer_terms: ["Summer 2027"], extra_programs: [] })
  })

  it("refuses a sixth plan", async () => {
    database.respond = student(5)
    const res = await send({ request: chosen })
    expect(res.status).toBe(400)
    expect((await res.json()).error.message).toMatch(/up to 5 plans/)
    expect(inserted()).toBeUndefined()
  })

  it("allows the fifth plan", async () => {
    database.respond = student(4)
    expect((await send({ request: chosen })).status).toBe(201)
  })

  it("refuses choices sent together with a plan to copy or a program to add, instead of ignoring one", async () => {
    for (const extra of [{ copyFrom: "00000000-0000-4000-8000-000000000001" }, { addProgram: "uglas-sta_umn" }]) {
      const res = await send({ request: chosen, ...extra })
      expect(res.status).toBe(400)
      expect((await res.json()).error.fieldErrors).toHaveProperty("request")
    }
    expect(inserted()).toBeUndefined()
  })

  it("is 400 for a copyFrom that isn't a plan id", async () => {
    expect((await send({ copyFrom: "not-an-id" })).status).toBe(400)
  })
})

describe("GET /api/plan before the programs and summers migration is applied", () => {
  it("still reads the plans, by the columns that exist", async () => {
    const plan = await import("../plan/route")
    database.respond = (q) => {
      if (q.table === "plans") {
        const columns = String(argsOf(q, "select")?.[0])
        // Postgres 42703: undefined_column, for the two columns migration 20261202090000 adds.
        if (columns.includes("program_ids")) return { error: { code: "42703", message: 'column plans.program_ids does not exist' } }
        return { data: [planRow(1)] }
      }
      return student(1)(q)
    }
    const res = await plan.GET(new Request("http://test/api/plan"))
    expect(res.status).toBe(200)
    expect((await res.json()).plans).toHaveLength(1)
    const selects = database.queries.filter((q) => q.table === "plans").map((q) => String(argsOf(q, "select")?.[0]))
    expect(selects).toHaveLength(2)
    expect(selects[1]).not.toContain("program_ids")
  })
})
