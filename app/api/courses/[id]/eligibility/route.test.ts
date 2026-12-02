import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET } = await import("./route")

warmEngine()
const check = (id: string) => GET(new Request("http://test"), { params: Promise.resolve({ id }) })

const student = (programId: string, courses: string[] = []) => (q: Query): Result => {
  if (q.table === "profiles") return { data: { program_id: programId, catalog_year: "2026-2027", entry_term: "Fall 2025" } }
  if (q.table === "coursework_records") return { data: null }
  if (q.table === "coursework")
    return { data: courses.map((course_code, i) => ({ id: `a${i}`, course_code, grade: "A", credits: 4, term: "Fall 2025", source: "uf", institution: null, status: "completed", original_label: null })) }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = student("ugeng-cps_bscs")
  database.queries.length = 0
})

describe("GET /api/courses/:id/eligibility", () => {
  it("is 401 signed out and 404 for an unknown course", async () => {
    expect((await check("zzz9999")).status).toBe(404)
    clerk.userId = null
    expect((await check("cop3503c")).status).toBe(401)
  })

  it("says not yet without the prerequisite, and yes with it", async () => {
    const before = await (await check("COP3503C")).json()
    expect(before.status).toBe("not_eligible")
    expect(before.reasons.length).toBeGreaterThan(0)
    // It needs COP 3502C and MAC 2311, both with a C or better.
    database.respond = student("ugeng-cps_bscs", ["COP3502C", "MAC2311"])
    const after = await (await check("cop3503c")).json()
    expect(after.status).toBe("eligible")
    expect(after.term).toMatch(/^(Spring|Fall) \d{4}$/)
  })

  it("reports an earlier pass", async () => {
    database.respond = student("ugeng-cps_bscs", ["COP3502C"])
    expect((await (await check("cop3502c")).json()).taken).toBe("passed")
  })

  it.each(["undeclared", "computer-science"])("works for a student whose major is %s", async (major) => {
    database.respond = student(major)
    expect((await check("cop3503c")).status).toBe(200)
  })

  it("never calls an unreadable prerequisite eligible", async () => {
    const { getEngine } = await import("@/lib/server/engine")
    const hard = Object.values(getEngine().catalog.courses).find((c) => c.prerequisite?.status === "unparsed")!
    expect((await (await check(hard.id)).json()).status).toBe("unknown")
  })
})
