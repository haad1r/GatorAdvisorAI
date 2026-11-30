import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { validateCoursework } from "@/lib/coursework"
import type { Coursework, CourseworkRow } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET, PUT } = await import("./route")

const row: CourseworkRow = {
  id: "new-1",
  courseCode: "COP3502C",
  grade: "A",
  credits: 4,
  term: "Fall 2025",
  source: "uf",
  institution: null,
  status: "completed",
  reviewStatus: "confirmed",
  enteredVia: "manual",
  originalLabel: null,
}
const body: Coursework = { version: 2, rows: [row], examCredits: [], electiveCredits: [], facts: { hasFloridaAA: true, languageProficiency: null } }
const put = (b: unknown) => PUT(new Request("http://test/api/coursework", { method: "PUT", body: JSON.stringify(b) }))

const saved = (q: Query): Result => {
  if (q.table === "coursework_records") return { data: { version: 3, has_florida_aa: true, language_proficiency: null } }
  if (q.table === "coursework")
    return { data: [{ id: "uuid-1", course_code: "COP3502C", grade: "A", credits: "4.0", term: "Fall 2025", source: "uf", institution: null, status: "completed", entered_via: "manual", review_status: "confirmed", original_label: null }] }
  if (q.rpc) return { data: 3 }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = () => ({ data: null })
  database.queries.length = 0
})

describe("validateCoursework", () => {
  it("accepts the shapes the database accepts", () => {
    expect(validateCoursework(body)).toEqual({})
    const transfer = { ...row, source: "transfer" as const, institution: "Santa Fe College", term: null, grade: null }
    const inProgress = { ...row, status: "in_progress" as const, grade: null }
    expect(validateCoursework({ ...body, rows: [transfer, inProgress, { ...row, credits: 0, courseCode: "MUS1010" }] })).toEqual({})
  })

  it("mirrors each database check", () => {
    const bad = validateCoursework({
      ...body,
      rows: [
        { ...row, courseCode: "cop 3502" },
        { ...row, grade: "CR" },
        { ...row, status: "in_progress" },
        { ...row, term: null },
        { ...row, term: "fall25" },
        { ...row, source: "transfer", institution: " " },
      ],
    })
    expect(Object.keys(bad).sort()).toEqual(["rows.0.courseCode", "rows.1.grade", "rows.2.grade", "rows.3.term", "rows.4.term", "rows.5.institution"])
  })
})

describe("GET /api/coursework", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await GET()).status).toBe(401)
  })

  it("is version 0 with nothing saved yet", async () => {
    database.respond = (q) => ({ data: q.table === "coursework_records" ? null : [] })
    expect(await (await GET()).json()).toEqual({ version: 0, rows: [], examCredits: [], electiveCredits: [], facts: { hasFloridaAA: null, languageProficiency: null } })
  })

  it("reads only the user's rows and maps them", async () => {
    database.respond = saved
    const c = await (await GET()).json()
    expect(c.version).toBe(3)
    expect(c.rows[0]).toMatchObject({ id: "uuid-1", courseCode: "COP3502C", credits: 4, reviewStatus: "confirmed", enteredVia: "manual" })
    for (const q of database.queries) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })
})

describe("PUT /api/coursework", () => {
  it("saves through save_coursework with the user from Clerk and the version sent", async () => {
    database.respond = saved
    const res = await put({ ...body, userId: "user_b" })
    expect(res.status).toBe(200)
    const rpc = database.queries.find((q) => q.rpc)!.rpc!
    expect(rpc.name).toBe("save_coursework")
    expect(rpc.args).toMatchObject({
      p_user_id: "user_a",
      p_expected_version: 2,
      p_attempts: [{ course_code: "COP3502C", grade: "A", term: "Fall 2025", source: "uf", institution: null, status: "completed", entered_via: "manual", review_status: "confirmed" }],
      p_facts: { has_florida_aa: true, language_proficiency: null },
    })
    expect((await res.json()).version).toBe(3)
  })

  it("is 409 when the version moved, and 404 without a profile", async () => {
    database.respond = (q) => (q.rpc ? { error: { code: "P0409" } } : { data: null })
    expect((await put(body)).status).toBe(409)
    database.respond = (q) => (q.rpc ? { error: { code: "23503" } } : { data: null })
    expect((await put(body)).status).toBe(404)
  })

  it("rejects bad rows with field errors and saves nothing", async () => {
    const res = await put({ ...body, rows: [{ ...row, grade: "CR" }] })
    expect(res.status).toBe(400)
    expect((await res.json()).error.fieldErrors["rows.0.grade"]).toBeTruthy()
    expect(database.queries.some((q) => q.rpc)).toBe(false)
  })

  it("rejects a body without a version", async () => {
    expect((await put({ rows: [] })).status).toBe(400)
  })
})
