import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { POST } = await import("./route")

warmEngine()
const ID = "11111111-1111-4111-8111-111111111111"
const check = (id = ID) => POST(new Request("http://test", { method: "POST" }), { params: Promise.resolve({ id }) })

const lecture = (day: string, start: string, end: string, section = "ss1") => ({
  schedule_section_id: section, kind: "lecture", day, start_time: `${start}:00`, end_time: `${end}:00`, exam_date: null, location: null, online: false,
})
let meetings: unknown[] = []

const tables = (q: Query): Result => {
  const single = q.calls.some(([m]) => m === "maybeSingle")
  switch (q.table) {
    case "profiles":
      return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2025" } }
    case "terms":
      return { data: [{ term: "2268", name: "Fall 2026" }, { term: "2271", name: "Spring 2027" }] }
    case "schedules":
      return single ? { data: { term: "2271" } } : { data: [{ id: ID, term: "2271", name: "Plan A", is_primary: true, version: 3, updated_at: "2026-11-29T12:00:00Z" }] }
    case "schedule_sections":
      return {
        data: [
          { id: "ss1", schedule_id: ID, course_code: "COP3502C", class_number: "12909", section: "128O" },
          { id: "ss2", schedule_id: ID, course_code: "ENC1101", class_number: "13805", section: "EA46" },
        ],
      }
    case "schedule_meetings":
      return { data: meetings }
    case "schedule_blocks":
      return { data: [{ schedule_id: ID, label: "Work", day: "TUE", start_time: "13:00:00", end_time: "17:00:00" }] }
    case "sections":
      return {
        data: [
          { class_number: "12909", credits_min: 4, credits_max: 4, delivery: "PC", instructors: [] },
          { class_number: "13805", credits_min: 3, credits_max: 3, delivery: "PC", instructors: [] },
        ],
      }
    default:
      return { data: single ? null : [] }
  }
}

beforeAll(() => {
  // The record's current term comes from the clock; Fall 2026 makes Spring 2027 the next term.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-11-30T12:00:00Z"))
})
afterAll(() => vi.useRealTimers())

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = tables
  database.queries.length = 0
  meetings = []
})

describe("POST /api/schedules/:id/check", () => {
  it("is 401 signed out and 404 for someone else's schedule", async () => {
    clerk.userId = null
    expect((await check()).status).toBe(401)
    clerk.userId = "user_a"
    database.respond = (q) => (q.table === "schedules" ? { data: null } : tables(q))
    expect((await check()).status).toBe(404)
    expect((await check("nope")).status).toBe(404)
  })

  it("finds two classes at the same time, using only the user's rows", async () => {
    meetings = [lecture("MON", "10:40", "11:30"), lecture("MON", "11:00", "11:50", "ss2")]
    const r = await (await check()).json()
    expect(r).toMatchObject({ scheduleId: ID, version: 3, status: "fail", timeStatus: "conflict", credits: { min: 7, max: 7 } })
    expect(r.issues.map((i: { code: string }) => i.code)).toContain("time_conflict")
    expect(r.caveats.length).toBeGreaterThan(0)
    for (const q of database.queries.filter((q) => q.schema === "public" && q.table !== "profiles")) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })

  it("flags a class in a blocked time", async () => {
    meetings = [lecture("TUE", "14:00", "14:50"), lecture("WED", "09:35", "10:25", "ss2")]
    const r = await (await check()).json()
    expect(r.issues.map((i: { code: string }) => i.code)).toContain("blocked_time")
  })

  it("never says no conflict while a time is missing", async () => {
    meetings = [lecture("MON", "10:40", "11:30")]
    const r = await (await check()).json()
    expect(r.timeStatus).toBe("unknown")
    expect(r.status).not.toBe("pass")
    expect(r.courses.find((c: { courseCode: string }) => c.courseCode === "ENC1101").times).toBe("unknown")
  })

  it("asks for a class first", async () => {
    database.respond = (q) => (q.table === "schedule_sections" ? { data: [] } : tables(q))
    expect((await check()).status).toBe(400)
  })
})
