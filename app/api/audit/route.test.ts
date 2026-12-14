import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const audit = await import("./route")
const dismissals = await import("./dismissals/route")
const tracking = await import("../tracking/route")

warmEngine()

function student(programId: string) {
  return (q: Query): Result => {
    if (q.table === "profiles") return { data: { program_id: programId, catalog_year: "2026-2027", entry_term: "Fall 2026" } }
    if (q.table === "coursework_records") return { data: { version: 1, has_florida_aa: null, language_proficiency: null } }
    if (q.table === "coursework")
      return { data: [{ id: "a1", course_code: "COP3502C", grade: null, credits: 4, term: "Fall 2026", source: "uf", institution: null, status: "in_progress", entered_via: "manual", review_status: "confirmed", original_label: null }] }
    return { data: [] }
  }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.queries.length = 0
})

describe("GET /api/audit and /api/tracking", () => {
  it("are 401 signed out", async () => {
    clerk.userId = null
    expect((await audit.GET()).status).toBe(401)
    expect((await tracking.GET()).status).toBe(401)
  })

  it("run the engine on the student's saved record", async () => {
    database.respond = student("ugeng-cps_bscs")
    const a = await (await audit.GET()).json()
    expect(a.program.id).toBe("ugeng-cps_bscs")
    expect(a.credits.inProgress).toBe(4)
    const t = await (await tracking.GET()).json()
    expect(t.milestones.length).toBeGreaterThan(0)
  })

  it("cover the main plan's minor and second major", { timeout: 30_000 }, async () => {
    const base = student("ugeng-cps_bscs")
    database.respond = (q) =>
      q.table === "plans"
        ? { data: [{ id: "p1", name: "Plan", is_primary: true, extra_programs: ["uglas-sta_umn", "uglas-eco_ba"], record_version: 1, version: 1 }] }
        : base(q)
    const a = await (await audit.GET()).json()
    expect(a.programs.map((p: { kind: string }) => p.kind)).toEqual(["major", "minor", "major"])
    expect(a.requirements.some((r: { category: string; programId: string }) => r.category === "minor" && r.programId === "uglas-sta_umn")).toBe(true)
    const gened = a.requirements.filter((r: { category: string }) => r.category === "gen_ed").map((r: { id: string }) => r.id)
    expect(new Set(gened).size).toBe(gened.length)
    const t = await (await tracking.GET()).json()
    expect(t.programs.length).toBeGreaterThan(1)
  })

  it("save and restore a dismissed note", async () => {
    const saved = new Set<string>()
    database.respond = (q) => {
      const upsert = argsOf(q, "upsert")
      if (upsert) saved.add((upsert[0] as { item_key: string }).item_key)
      if (argsOf(q, "delete")) saved.clear()
      return { data: [...saved].map((item_key) => ({ item_key })) }
    }
    const put = (body: unknown) => dismissals.PUT(new Request("http://test/api/audit/dismissals", { method: "PUT", body: JSON.stringify(body) }))
    expect(await (await put({ key: "warning:p1:core:0123456789", dismissed: true })).json()).toEqual({ keys: ["warning:p1:core:0123456789"] })
    expect(await (await put({ key: "warning:p1:core:0123456789", dismissed: false })).json()).toEqual({ keys: [] })
    expect((await put({ key: "x".repeat(201), dismissed: true })).status).toBe(400)
    clerk.userId = null
    expect((await dismissals.GET()).status).toBe(401)
  })

  it("ask an undeclared student to declare a major", async () => {
    database.respond = student("undeclared")
    const res = await audit.GET()
    expect(res.status).toBe(404)
    expect((await res.json()).error.message).toMatch(/Declare a major/)
  })

  it("catch a saved major that isn't in the catalog", async () => {
    database.respond = student("computer-science")
    expect((await audit.GET()).status).toBe(404)
  })
})
