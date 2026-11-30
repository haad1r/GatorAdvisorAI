import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import type { PlanRequest, PlanResponse, PlanView, WhatIfView } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const plan = await import("./route")
const generate = await import("./generate/route")
const validate = await import("./validate/route")
const whatIf = await import("../what-if/route")

const request: PlanRequest = { targetTerm: "Spring 2030", creditCap: 15, summer: false, locks: [] }
const send = (handler: (r: Request) => Promise<Response>, body: unknown, method = "POST") =>
  handler(new Request("http://test/api/plan", { method, body: JSON.stringify(body) }))

type Saved = { plan: Record<string, unknown> | null; courses: Record<string, unknown>[] }
function student(saved: Saved = { plan: null, courses: [] }) {
  return (q: Query): Result => {
    if (q.table === "profiles") return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026", expected_graduation: "Spring 2030" } }
    if (q.table === "plans") {
      if (argsOf(q, "insert")) return { data: { id: "plan-1" } }
      if (argsOf(q, "update")) return { data: { id: "plan-1" } }
      return { data: saved.plan }
    }
    if (q.table === "plan_courses") return { data: argsOf(q, "select") ? saved.courses : null }
    if (q.table === "coursework_records") return { data: null }
    return { data: [] }
  }
}
const wrote = (method: string, table: string) => database.queries.find((q) => q.table === table && argsOf(q, method))

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = student()
  database.queries.length = 0
})

describe("plan routes", () => {
  it("are 401 signed out", async () => {
    clerk.userId = null
    const all = [plan.GET(), send(plan.PUT, request, "PUT"), send(generate.POST, request), send(validate.POST, { terms: [] }), send(whatIf.POST, request)]
    expect((await Promise.all(all)).map((r) => r.status)).toEqual([401, 401, 401, 401, 401])
  })

  it("offers the expected graduation term when nothing is saved", async () => {
    const body = (await (await plan.GET()).json()) as PlanResponse
    expect(body).toMatchObject({ saved: null, plan: null, defaults: request })
    expect(body.termOptions[0]).toBe("Spring 2027")
    expect(body.termOptions).toContain("Spring 2030")
  })

  it("builds a plan from the record, with what it leaves out", async () => {
    const view = (await (await send(generate.POST, request)).json()) as PlanView
    expect(view.program.id).toBe("ugeng-cps_bscs")
    expect(view.terms.length).toBeGreaterThan(3)
    for (const t of view.terms) expect(t.credits).toBeLessThanOrEqual(15)
    expect(view.notIncluded.join(" ")).toMatch(/Free electives/)
    if (view.status === "infeasible") expect(view.blockers.length).toBeGreaterThan(0)
    expect(database.queries.some((q) => argsOf(q, "insert") || argsOf(q, "upsert") || argsOf(q, "update"))).toBe(false)
  })

  it("keeps a locked course in its term", async () => {
    const view = (await (await send(generate.POST, { ...request, locks: [{ courseCode: "COP3502C", term: "Fall 2027" }] })).json()) as PlanView
    const term = view.terms.find((t) => t.term === "Fall 2027")!
    expect(term.courses).toContainEqual(expect.objectContaining({ courseCode: "COP3502C", locked: true }))
  })

  it.each([
    ["a graduation term in the past", { targetTerm: "Spring 2020" }, "targetTerm"],
    ["too many credits", { creditCap: 40 }, "creditCap"],
    ["a course that doesn't exist", { locks: [{ courseCode: "ZZZ9999", term: "Fall 2027" }] }, "locks"],
    ["a lock after graduation", { locks: [{ courseCode: "COP3502C", term: "Fall 2035" }] }, "locks"],
  ])("rejects %s", async (_name, change, field) => {
    const res = await send(generate.POST, { ...request, ...change })
    expect(res.status).toBe(400)
    expect((await res.json()).error.fieldErrors[field]).toBeTruthy()
  })

  it("saves a first plan with its courses, only for the signed-in student", async () => {
    const res = await send(plan.PUT, { version: 0, ...request, userId: "user_b" }, "PUT")
    expect(res.status).toBe(200)
    expect(argsOf(wrote("insert", "plans")!, "insert")![0]).toMatchObject({ user_id: "user_a", target_graduation: "Spring 2030", max_credits: 15, record_version: 0 })
    const rows = argsOf(wrote("upsert", "plan_courses")!, "upsert")![0] as { user_id: string; plan_id: string; course_code: string }[]
    expect(rows.length).toBeGreaterThan(10)
    expect(rows.every((r) => r.user_id === "user_a" && r.plan_id === "plan-1" && /^[A-Z]{3}\d{4}[A-Z]?$/.test(r.course_code))).toBe(true)
    for (const q of database.queries.filter((q) => argsOf(q, "eq"))) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })

  it("refuses to overwrite a newer saved plan", async () => {
    database.respond = student({ plan: { id: "plan-1", target_graduation: "Spring 2030", max_credits: 15, record_version: 0, version: 3, updated_at: "2026-11-29T00:00:00Z" }, courses: [] })
    const res = await send(plan.PUT, { version: 2, ...request }, "PUT")
    expect(res.status).toBe(409)
    expect(wrote("upsert", "plan_courses")).toBeUndefined()
  })

  it("flags a saved plan made from an older record", async () => {
    database.respond = student({
      plan: { id: "plan-1", target_graduation: "Spring 2030", max_credits: 12, record_version: 7, version: 1, updated_at: "2026-11-29T00:00:00Z" },
      courses: [{ id: "c1", term: "Fall 2027", course_code: "COP3502C", locked: true }],
    })
    const body = (await (await plan.GET()).json()) as PlanResponse
    expect(body.saved).toMatchObject({ version: 1, stale: true, request: { creditCap: 12, locks: [{ courseCode: "COP3502C", term: "Fall 2027" }] } })
    expect(body.plan!.terms.find((t) => t.term === "Fall 2027")!.courses.some((c) => c.courseCode === "COP3502C")).toBe(true)
  })

  it("checks a hand-made plan", async () => {
    const res = await send(validate.POST, { terms: [{ term: "Spring 2027", courses: ["COP3530"] }] })
    expect(res.status).toBe(200)
    const check = await res.json()
    expect(check.valid).toBe(false)
    expect(check.issues[0]).toMatchObject({ severity: expect.any(String), message: expect.any(String) })
    expect((await send(validate.POST, { terms: [{ term: "soon", courses: [] }] })).status).toBe(400)
  })

  it("compares another major without saving anything", async () => {
    const res = await send(whatIf.POST, { ...request, programId: "uglas-psy_ba_ufo" })
    expect(res.status).toBe(200)
    const view = (await res.json()) as WhatIfView
    expect(view.baseline[0].programId).toBe("ugeng-cps_bscs")
    expect(view.scenario[0].programId).toBe("uglas-psy_ba_ufo")
    expect(view.coursesAdded.length).toBeGreaterThan(0)
    expect(database.queries.some((q) => argsOf(q, "insert") || argsOf(q, "upsert") || argsOf(q, "update") || argsOf(q, "delete"))).toBe(false)
    expect((await send(whatIf.POST, { ...request, programId: "nope" })).status).toBe(400)
  })
})
