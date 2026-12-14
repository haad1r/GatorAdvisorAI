import { beforeEach, describe, expect, it, vi } from "vitest"

// Each case plans a whole degree against the real catalog, several times over; under a busy parallel run that can pass 5 s.
vi.setConfig({ testTimeout: 30_000 })
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import type { PlanMoveOption, PlanRequest, PlanResponse, PlanView, WhatIfView } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const plan = await import("./route")
const generate = await import("./generate/route")
const validate = await import("./validate/route")
const whatIf = await import("../what-if/route")
const move = await import("./move/route")
const programs = await import("../programs/route")
const plansRoute = await import("../plans/route")
const planById = await import("../plans/[id]/route")
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never

const request: PlanRequest = { targetTerm: "Spring 2030", creditCap: 15, summer: false, locks: [] }
const send = (handler: (r: Request) => Promise<Response>, body: unknown, method = "POST") =>
  handler(new Request("http://test/api/plan", { method, body: JSON.stringify(body) }))

type Saved = { plan: Record<string, unknown> | null; courses: Record<string, unknown>[] }
function student(saved: Saved = { plan: null, courses: [] }) {
  // A plan inserted during the test is there for the reads after it.
  let inserted: Record<string, unknown> | null = null
  return (q: Query): Result => {
    if (q.table === "profiles") return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026", expected_graduation: "Spring 2030" } }
    if (q.table === "plans") {
      const insert = argsOf(q, "insert")
      if (insert) {
        inserted = { id: "00000000-0000-4000-8000-000000000001", name: "My plan", is_primary: true, extra_programs: [], version: 1, updated_at: "2026-11-30T00:00:00Z", ...(insert[0] as Record<string, unknown>) }
        return { data: { id: inserted.id } }
      }
      if (argsOf(q, "update")) return { data: { id: "plan-1" } }
      if (inserted) return { data: [inserted] }
      return { data: saved.plan ? [{ name: "My plan", is_primary: true, extra_programs: [], ...saved.plan }] : [] }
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

describe("POST /api/plan/generate", () => {
  it("answers an unexpected throw in the documented shape, without leaking it", async () => {
    database.respond = () => {
      throw new Error("connection string postgres://secret")
    }
    const res = await send(generate.POST, request)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error.code).toBe("SERVER")
    expect(JSON.stringify(body)).not.toMatch(/secret|postgres/)
  })
})

describe("plan routes", () => {
  it("are 401 signed out", async () => {
    clerk.userId = null
    const all = [plan.GET(new Request("http://test/api/plan")), send(plan.PUT, request, "PUT"), send(generate.POST, request), send(validate.POST, { terms: [] }), send(whatIf.POST, request), send(move.POST, request)]
    expect((await Promise.all(all)).map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401])
  })

  it("offers the expected graduation term when nothing is saved", async () => {
    const body = (await (await plan.GET(new Request("http://test/api/plan"))).json()) as PlanResponse
    expect(body).toMatchObject({ saved: null, plan: null, defaults: request })
    expect(body.termOptions[0]).toBe("Spring 2027")
    expect(body.termOptions).toContain("Spring 2030")
    expect(body.firstTerm).toBe("Spring 2027")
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
    ["too few credits", { creditCap: 3 }, "creditCap"],
    ["an unknown graduation choice", { targetMode: "soon" }, "targetMode"],
    ["a swap that isn't a course code", { prefer: ["math"] }, "prefer"],
    ["a course that doesn't exist", { locks: [{ courseCode: "ZZZ9999", term: "Fall 2027" }] }, "locks"],
    ["a lock after graduation", { locks: [{ courseCode: "COP3502C", term: "Fall 2035" }] }, "locks"],
  ])("rejects %s", async (_name, change, field) => {
    const res = await send(generate.POST, { ...request, ...change })
    expect(res.status).toBe(400)
    expect((await res.json()).error.fieldErrors[field]).toBeTruthy()
  })

  it("graduates as early as the load allows, with even terms", async () => {
    const view = (await (await send(generate.POST, { ...request, targetMode: "earliest" })).json()) as PlanView
    expect(view.status).toBe("feasible")
    expect(view.targetMode).toBe("earliest")
    expect(view.targetTerm).toBe(view.earliestTerm)
    const loads = view.terms.slice(0, -1).map((t) => t.credits)
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(3)
    expect(view.room).toBeGreaterThanOrEqual(0)
    expect(view.checks.some((c) => c.code === "placeholder")).toBe(true)
    // This student's semester 1 milestone has passed: it's reported, but planning goes on around it.
    expect(view.checks.some((c) => c.code === "tracking_missed" && c.severity === "error")).toBe(true)
    expect(view.checks.some((c) => c.code === "offering_unconfirmed" && c.severity !== "info")).toBe(false)
    const keyCourse = view.terms.flatMap((t) => t.courses).find((c) => c.courseCode === "COP3502C")
    expect(keyCourse?.unlocks).toBeGreaterThan(3)
  })

  it("never chooses arranged courses (individual study, research, co-op, practical work) or 0-credit ones for a student", async () => {
    const view = (await (await send(generate.POST, { ...request, targetMode: "earliest" })).json()) as PlanView
    const chosen = view.terms.flatMap((t) => t.courses).filter((c) => c.courseCode && !c.locked)
    expect(chosen.length).toBeGreaterThan(20)
    for (const c of chosen) {
      expect(c.title ?? "").not.toMatch(/individual study|independent research|practical work|co-op|internship|overseas/i)
      expect(c.credits).toBeGreaterThan(0)
    }
    const electives = chosen.filter((c) => c.fills.some((f) => /Major Electives/.test(f)))
    expect(electives.reduce((n, c) => n + c.credits, 0)).toBeGreaterThanOrEqual(18)
  })

  it("puts the senior project in the last term, as the planner's choice", async () => {
    const view = (await (await send(generate.POST, { ...request, targetMode: "earliest" })).json()) as PlanView
    const last = view.terms.filter((t) => !t.summer).at(-1)!
    const senior = last.courses.find((c) => c.courseCode === "CIS4914")
    expect(senior).toMatchObject({ locked: false, why: "requirement" })
  })

  it("lets a chosen course take the place of interdisciplinary credits, and labels it", async () => {
    const group = "ugeng-cps_bscs/interdisciplinary-electives"
    const hours = (v: PlanView) => v.terms.flatMap((t) => t.courses).filter((c) => c.hoursFor === group && !c.courseCode).reduce((n, c) => n + c.credits, 0)
    const before = (await (await send(generate.POST, { ...request, targetMode: "earliest" })).json()) as PlanView
    expect(hours(before)).toBe(14)
    const term = before.terms[3].term
    const after = (await (await send(generate.POST, { ...request, targetMode: "earliest", locks: [{ courseCode: "PSY2012", term, forHours: group }] })).json()) as PlanView
    expect(hours(after)).toBe(11)
    const psy = after.terms.find((t) => t.term === term)!.courses.find((c) => c.courseCode === "PSY2012")!
    expect(psy).toMatchObject({ requirement: "Interdisciplinary Electives", hoursFor: group, removable: true })
    expect((await send(generate.POST, { ...request, locks: [{ courseCode: "PSY2012", term, forHours: "not a group" }] })).status).toBe(400)
  })

  it("keeps a lab in the same term as its lecture", async () => {
    const view = (await (await send(generate.POST, { ...request, targetMode: "earliest" })).json()) as PlanView
    const termOf = (code: string) => view.terms.find((t) => t.courses.some((c) => c.courseCode === code))?.term
    for (const [lab, lecture] of [["PHY2048L", "PHY2048"], ["PHY2049L", "PHY2049"]]) expect(termOf(lab)).toBe(termOf(lecture))
  })

  it("labels every chosen course with what it counts toward", async () => {
    const first = (await (await send(generate.POST, { ...request, targetMode: "earliest" })).json()) as PlanView
    const courses = first.terms.flatMap((t) => t.courses).filter((c) => c.courseCode)
    for (const c of courses) expect(c.requirement).toBeTruthy()
    expect(courses.every((c) => c.removable === !c.registered)).toBe(true)
  })

  it("removes any course, leaves a gap and marks the courses that need it first", async () => {
    const after = (await (await send(generate.POST, { ...request, targetMode: "earliest", removed: ["COP3530"] })).json()) as PlanView
    const now = after.terms.flatMap((t) => t.courses)
    expect(now.some((c) => c.courseCode === "COP3530")).toBe(false)
    const blocked = now.filter((c) => c.blockedBy.length)
    expect(blocked.length).toBeGreaterThan(0)
    for (const c of blocked) expect(c.blockedBy).toEqual(["COP3530"])
    // A plan saved before this sent `avoid`; it means the same now.
    const old = (await (await send(generate.POST, { ...request, targetMode: "earliest", avoid: ["COP3530"] })).json()) as PlanView
    expect(old.terms.flatMap((t) => t.courses).some((c) => c.courseCode === "COP3530")).toBe(false)
    expect((await send(generate.POST, { ...request, removed: ["nope"] })).status).toBe(400)
  })

  it("shows a plan just saved, or loaded within a minute, without planning it again", async () => {
    await send(plan.PUT, { version: 0, ...request, creditCap: 13 }, "PUT")
    const res = await plan.GET(new Request("http://test/api/plan"))
    expect(res.status).toBe(200)
    expect(((await res.json()) as PlanResponse).plan).not.toBeNull()
    expect(res.headers.get("Server-Timing")).not.toMatch(/(^|, )build;/)
  })

  it("plans again when the student, their coursework or their profile is different", async () => {
    const built = async () => {
      const res = await plan.GET(new Request("http://test/api/plan"))
      expect(res.status).toBe(200)
      return /(^|, )build;/.test(res.headers.get("Server-Timing")!)
    }
    const base = student()
    database.respond = base
    await send(plan.PUT, { version: 0, ...request, creditCap: 14 }, "PUT")
    expect(await built()).toBe(false)

    clerk.userId = "user_b"
    expect(await built()).toBe(true)
    clerk.userId = "user_a"

    database.respond = (q) => (q.table === "coursework_records" ? { data: { version: 2, has_florida_aa: false, language_proficiency: null } } : base(q))
    expect(await built()).toBe(true)

    database.respond = (q) =>
      q.table === "profiles" ? { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2025", expected_graduation: "Spring 2030" } } : base(q)
    expect(await built()).toBe(true)
  })

  it("never serves a grade or a class detail from before an edit", async () => {
    const read = async () => {
      const res = await plan.GET(new Request("http://test/api/plan"))
      const data = (await res.json()) as PlanResponse
      return { built: /(^|, )build;/.test(res.headers.get("Server-Timing")!), courses: data.plan!.terms[0].courses }
    }
    const base = student()
    database.respond = base
    await send(plan.PUT, { version: 0, ...request, creditCap: 12 }, "PUT")
    const [first] = (await read()).courses

    const term = (await read()).courses
    expect(term.every((c) => !c.details)).toBe(true)
    database.respond = (q) =>
      q.table === "terms"
        ? { data: [{ term: "2271", name: "Spring 2027" }] }
        : q.table === "class_details"
          ? { data: [{ term: "2271", course_code: first.courseCode, class_number: null, meetings: [], instructor: "Ada Lovelace" }] }
          : base(q)
    const edited = await read()
    expect(edited.built).toBe(false)
    expect(edited.courses[0].details).toMatchObject({ instructor: "Ada Lovelace" })
    database.respond = base
    expect((await read()).courses.every((c) => !c.details)).toBe(true)

    database.respond = (q) =>
      q.table === "coursework"
        ? { data: [{ id: "a1", course_code: "MAC2311", grade: "A", credits: 4, term: "Fall 2025", source: "uf", institution: null, status: "completed", original_label: null }] }
        : base(q)
    expect((await read()).built).toBe(true)
  })

  it("saves a first plan with its courses and settings, only for the signed-in student", async () => {
    const res = await send(plan.PUT, { version: 0, ...request, summer: true, prefer: ["ENC2210"], avoid: ["CIS4930"], userId: "user_b" }, "PUT")
    expect(res.status).toBe(200)
    // The plan the save built is the one sent back: built once, the record read once.
    const timing = res.headers.get("Server-Timing")!
    expect(timing).toMatch(/(^|, )build;dur=[\d.]+(,|$)/)
    expect(timing).toMatch(/(^|, )record;dur=[\d.]+(,|$)/)
    expect(((await res.json()) as PlanResponse).plan).not.toBeNull()
    expect(argsOf(wrote("insert", "plans")!, "insert")![0]).toMatchObject({
      user_id: "user_a",
      target_graduation: "Spring 2030",
      max_credits: 15,
      summer: true,
      target_mode: "chosen",
      prefer: ["ENC2210"],
      avoid: ["CIS4930"],
      record_version: 0,
    })
    const rows = argsOf(wrote("upsert", "plan_courses")!, "upsert")![0] as { user_id: string; plan_id: string; course_code: string }[]
    expect(rows.length).toBeGreaterThan(10)
    expect(rows.every((r) => r.user_id === "user_a" && r.plan_id === "00000000-0000-4000-8000-000000000001" && /^[A-Z]{3}\d{4}[A-Z]?$/.test(r.course_code))).toBe(true)
    // The schedule's open terms are public catalog data, not a student's rows.
    for (const q of database.queries.filter((q) => q.table !== "terms" && argsOf(q, "eq"))) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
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
    const body = (await (await plan.GET(new Request("http://test/api/plan"))).json()) as PlanResponse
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

  it("says whether a minor fits by the same graduation term, and by how many credits", async () => {
    const res = await send(whatIf.POST, { ...request, targetMode: "earliest", programId: "uglas-mat_umn", mode: "add" })
    expect(res.status).toBe(200)
    const view = (await res.json()) as WhatIfView
    expect(view.mode).toBe("add")
    expect(view.fit).toMatchObject({ programName: expect.any(String), kind: "minor", by: view.currentPlan.targetTerm })
    expect(view.fit.extraCredits).toBeGreaterThan(0)
    expect(view.scenarioPlan.targetTerm).toBe(view.currentPlan.targetTerm)
    if (!view.fit.fits) expect(view.fit.suggestions).not.toBeNull()
    expect(database.queries.some((q) => argsOf(q, "insert") || argsOf(q, "upsert") || argsOf(q, "update") || argsOf(q, "delete"))).toBe(false)
    expect((await send(whatIf.POST, { ...request, programId: "ugeng-cps_bscs", mode: "add" })).status).toBe(400)
  })

  it("counts a minor's own courses toward CS's interdisciplinary electives instead of planning both", async () => {
    const view = (await (await send(whatIf.POST, { ...request, targetMode: "earliest", programId: "uglas-mat_umn", mode: "add" })).json()) as WhatIfView
    expect(view.currentPlan.shared).toBeNull()
    expect(view.scenarioPlan.shared).toMatchObject({ requirement: "Interdisciplinary Electives", needsApproval: false })
    expect(view.scenarioPlan.shared!.credits).toBeGreaterThan(0)
    const hours = (p: PlanView) => p.terms.flatMap((t) => t.courses).filter((c) => c.why === "placeholder" && /Interdisciplinary/.test(c.label)).reduce((n, c) => n + c.credits, 0)
    expect(hours(view.scenarioPlan)).toBeLessThanOrEqual(hours(view.currentPlan) - view.scenarioPlan.shared!.credits)
  })

  it("lets a second major's 3000-level courses fill them too, with an advisor's approval", async () => {
    const view = (await (await send(whatIf.POST, { ...request, targetMode: "earliest", programId: "uglas-sta_bs", mode: "add" })).json()) as WhatIfView
    expect(view.scenarioPlan.shared).toMatchObject({ requirement: "Interdisciplinary Electives", needsApproval: true })
  })

  it("keeps every other class where it was when one moves with the rest held", async () => {
    const base = { ...request, targetMode: "earliest" as const }
    const before = (await (await send(generate.POST, base)).json()) as PlanView
    const placed = before.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode ? [{ courseCode: c.courseCode, term: t.term }] : [])))
    const moving = placed.find((c) => c.courseCode === "ENC3246") ?? placed.at(-1)!
    const others = placed.filter((c) => c !== moving)
    const to = before.terms.at(-1)!.term === moving.term ? before.terms.at(-2)!.term : before.terms.at(-1)!.term
    const after = (await (await send(generate.POST, { ...base, locks: [{ courseCode: moving.courseCode, term: to }], hold: others })).json()) as PlanView
    const where = new Map(after.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode ? [[c.courseCode, t.term] as const] : []))))
    expect(where.get(moving.courseCode)).toBe(to)
    for (const c of others) expect(where.get(c.courseCode), c.courseCode).toBe(c.term)
    // Held classes look like the planner's, not pinned by the student.
    expect(after.terms.flatMap((t) => t.courses).filter((c) => c.locked).map((c) => c.courseCode)).toEqual([moving.courseCode])
  })

  it("drops held classes that don't apply instead of refusing the plan", async () => {
    const res = await send(generate.POST, { ...request, hold: [{ courseCode: "ZZZ9999", term: "Fall 2027" }, { courseCode: "bad", term: "x" }, { courseCode: "COP3530", term: "Fall 2020" }] })
    expect(res.status).toBe(200)
  })

  it("lists where a course can move, quickly, with what each term would break", async () => {
    const res = await send(move.POST, { ...request, targetMode: "earliest", courseCode: "COP3530" })
    expect(res.status).toBe(200)
    const { options } = (await res.json()) as { options: PlanMoveOption[] }
    expect(options.filter((o) => o.current)).toHaveLength(1)
    // Too early: allowed, with what it breaks.
    const spring27 = options.find((o) => o.term === "Spring 2027")!
    expect(spring27.ok).toBe(false)
    expect(spring27.issues.join(" ")).toMatch(/prerequisite/i)
    // Later: the courses that need it would move later on save.
    expect(options.find((o) => o.term === "Spring 2029")!.issues).toEqual(["3 later courses need it first and would move later."])
    // One full build for the plan as it stands; each term is only validated.
    const timing = res.headers.get("Server-Timing")!
    expect(timing).toMatch(/build;dur=[\d.]+(,|$)/)
    expect(timing).toMatch(/validate;dur=[\d.]+;desc="\d+ runs"/)
    expect(database.queries.some((q) => argsOf(q, "insert") || argsOf(q, "upsert") || argsOf(q, "update"))).toBe(false)
    expect((await send(move.POST, { ...request, courseCode: "nope" })).status).toBe(400)
    expect((await send(move.POST, { ...request, courseCode: "ABC1234" })).status).toBe(400)
  })

  it("makes a new plan tab that adds a second major, without touching the main plan", async () => {
    const res = await send(plansRoute.POST, { addProgram: "uglas-sta_bs" })
    expect(res.status).toBe(201)
    const body = (await res.json()) as PlanResponse
    expect(body.saved).toMatchObject({ name: "Computer Science + Statistics", request: { programs: ["uglas-sta_bs"] } })
    expect(body.plan!.adds).toEqual([{ id: "uglas-sta_bs", name: "Statistics", kind: "major" }])
    expect(argsOf(wrote("insert", "plans")!, "insert")![0]).toMatchObject({ user_id: "user_a", extra_programs: ["uglas-sta_bs"] })
    expect((await send(plansRoute.POST, { addProgram: "nope" })).status).toBe(400)
  }, 90_000)

  it("renames, picks the main plan and deletes by id, only for the signed-in student", async () => {
    const id = "00000000-0000-4000-8000-000000000009"
    const patch = (body: unknown, planId = id) => planById.PATCH(new Request("http://test/api/plans/x", { method: "PATCH", body: JSON.stringify(body) }), ctx(planId))
    expect((await patch({ name: "Stats" }, "bad")).status).toBe(400)
    expect((await patch({})).status).toBe(400)
    expect((await patch({ name: "Stats" })).status).toBe(404)
    // Already gone (a second click, another tab): deleted is deleted, and the main plan comes back.
    const gone = await planById.DELETE(new Request("http://test"), ctx(id))
    expect(gone.status).toBe(200)
    expect(((await gone.json()) as PlanResponse).plans).toBeDefined()
    for (const q of database.queries.filter((q) => q.table === "plans" && argsOf(q, "eq"))) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    clerk.userId = null
    expect((await patch({ name: "Stats" })).status).toBe(401)
    expect((await send(plansRoute.POST, {})).status).toBe(401)
  })

  it("lists minors when asked, and majors by default", async () => {
    const get = (q = "") => programs.GET(new Request(`http://test/api/programs${q}`))
    const minors = await (await get("?kind=minor")).json()
    expect(minors.programs.length).toBeGreaterThan(100)
    expect(minors.programs.some((p: { id: string }) => p.id === "uglas-mat_umn")).toBe(true)
    const majors = await (await get()).json()
    expect(majors.programs.some((p: { id: string }) => p.id === "ugeng-cps_bscs")).toBe(true)
    expect((await get("?kind=everything")).status).toBe(400)
  })
})
