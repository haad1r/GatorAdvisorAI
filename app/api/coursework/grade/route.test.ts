import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { PUT } = await import("./route")

const attempt = (id: string, code: string, term: string, status: string, grade: string | null) => ({
  id,
  course_code: code,
  grade,
  credits: "3.0",
  term,
  source: "uf",
  institution: null,
  status,
  entered_via: "import",
  review_status: "confirmed",
  original_label: null,
})
const record = (q: Query): Result => {
  if (q.table === "coursework_records") return { data: { version: 4, has_florida_aa: null, language_proficiency: null } }
  if (q.table === "coursework")
    return { data: [attempt("a1", "MAC2311", "Fall 2025", "completed", "B"), attempt("a2", "PHY2048", "Fall 2026", "in_progress", null), attempt("a3", "ECO2013", "Fall 2026", "in_progress", null)] }
  if (q.rpc) return { data: 5 }
  return { data: [] }
}
const put = (body: unknown) => PUT(new Request("http://test/api/coursework/grade", { method: "PUT", body: JSON.stringify(body) }))
const saved = () => (database.queries.find((q) => q.rpc)?.rpc?.args as { p_expected_version: number; p_attempts: { course_code: string; grade: string | null; status: string }[] } | undefined)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 10, 30))
  clerk.userId = "user_a"
  database.respond = record
  database.queries.length = 0
})
afterEach(() => vi.useRealTimers())

describe("PUT /api/coursework/grade", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await put({ term: "Fall 2026", courseCode: "PHY2048", grade: "A" })).status).toBe(401)
  })

  it("completes this term's class with the grade, at the version it read, and leaves the rest alone", async () => {
    const res = await put({ term: "Fall 2026", courseCode: "PHY2048", grade: "B+" })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ term: "Fall 2026", courseCode: "PHY2048", grade: "B+" })
    const args = saved()!
    expect(args.p_expected_version).toBe(4)
    expect(args.p_attempts.map((a) => [a.course_code, a.status, a.grade])).toEqual([
      ["MAC2311", "completed", "B"],
      ["PHY2048", "completed", "B+"],
      ["ECO2013", "in_progress", null],
    ])
  })

  it("takes a grade back, so the class is in progress again", async () => {
    database.respond = (q) =>
      q.table === "coursework" ? { data: [attempt("a2", "PHY2048", "Fall 2026", "completed", "B+"), attempt("a3", "ECO2013", "Fall 2026", "in_progress", null)] } : record(q)
    expect((await put({ term: "Fall 2026", courseCode: "PHY2048", grade: null })).status).toBe(200)
    expect(saved()!.p_attempts[0]).toMatchObject({ course_code: "PHY2048", status: "in_progress", grade: null })
  })

  it("changes an earlier term's grade, keeping the class finished", async () => {
    expect((await put({ term: "Fall 2025", courseCode: "MAC2311", grade: "A-" })).status).toBe(200)
    expect(saved()!.p_attempts[0]).toMatchObject({ course_code: "MAC2311", status: "completed", grade: "A-" })
  })

  it("marks a typed grade as entered by hand and still to be checked", async () => {
    await put({ term: "Fall 2025", courseCode: "MAC2311", grade: "A-" })
    expect(saved()!.p_attempts[0]).toMatchObject({ entered_via: "manual", review_status: "needs-review" })
  })

  it("puts an earlier term's class back in progress when its grade is cleared, so it isn't counted", async () => {
    await put({ term: "Fall 2025", courseCode: "MAC2311", grade: null })
    expect(saved()!.p_attempts[0]).toMatchObject({ status: "in_progress", grade: null })
  })

  it("refuses later terms, grades that aren't UF's, and classes not on the record, saving nothing", async () => {
    expect((await put({ term: "Spring 2027", courseCode: "PHY2048", grade: "A" })).status).toBe(400)
    expect((await put({ term: "Fall 2026", courseCode: "PHY2048", grade: "CR" })).status).toBe(400)
    expect((await put({ term: "fall 2026", courseCode: "PHY2048", grade: "A" })).status).toBe(400)
    expect((await put({ term: "Fall 2026", courseCode: "COP3530", grade: "A" })).status).toBe(404)
    expect(saved()).toBeUndefined()
  })

  it("says so when the record changed in between", async () => {
    database.respond = (q) => (q.rpc ? { error: { code: "P0409" } } : record(q))
    const res = await put({ term: "Fall 2026", courseCode: "PHY2048", grade: "A" })
    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe("STALE_WRITE")
  })
})
