import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET } = await import("./route")

warmEngine()
const get = (term?: string) => GET(new Request(`http://test/api/schedule${term === undefined ? "" : `?term=${term}`}`))

const tables = (q: Query): Result => {
  if (q.table === "terms") return { data: [{ term: "2268", name: "Fall 2026" }, { term: "2271", name: "Spring 2027" }] }
  if (q.table === "schedules") return { data: [{ id: "s0", term: "2258", is_primary: true }, { id: "s1", term: "2271", is_primary: true }, { id: "s2", term: "2271", is_primary: false }] }
  if (q.table === "schedule_sections") return { data: [{ id: "ss1", course_code: "COP3530", class_number: "12345", section: "1A" }] }
  if (q.table === "schedule_meetings")
    return {
      data: [
        { id: "m1", schedule_section_id: "ss1", kind: "lecture", day: "MON", start_time: "10:40:00", end_time: "11:30:00", exam_date: null, location: "CSE A101", online: false },
        { id: "m2", schedule_section_id: "ss1", kind: "exam", day: null, start_time: "20:20:00", end_time: "22:10:00", exam_date: "2027-04-28", location: null, online: false },
        { id: "m3", schedule_section_id: "ss1", kind: "discussion", day: null, start_time: null, end_time: null, exam_date: null, location: null, online: true },
        { id: "m4", schedule_section_id: "ss1", kind: "exam", day: null, start_time: "20:20:00", end_time: "22:10:00", exam_date: "2027-02-17", location: null, online: false },
      ],
    }
  if (q.table === "sections") return { data: [{ class_number: "12345", instructors: ["Ana Good"] }] }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = tables
  database.queries.length = 0
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-11-10T12:00:00-05:00"))
})
afterEach(() => vi.useRealTimers())

describe("GET /api/schedule", () => {
  it("is 401 signed out and 400 for something that isn't a term code", async () => {
    clerk.userId = null
    expect((await get("2271")).status).toBe(401)
    clerk.userId = "user_a"
    for (const bad of ["", "2272", "Spring 2027"]) expect((await get(bad)).status).toBe(400)
  })

  it("is the current semester without a term, empty when it has no primary schedule", async () => {
    expect(await (await get()).json()).toEqual({
      termCode: "2268",
      term: "Fall 2026",
      terms: [
        { code: "2258", name: "Fall 2025" },
        { code: "2268", name: "Fall 2026" },
        { code: "2271", name: "Spring 2027" },
      ],
      meetings: [],
      exams: [],
    })
  })

  it("without a saved schedule, lists the classes with times entered from the plan", async () => {
    database.respond = (q) =>
      q.table === "class_details"
        ? {
            data: [
              {
                term: "2268",
                course_code: "ECO2013",
                class_number: null,
                instructor: null,
                meetings: [
                  { kind: "lecture", day: "TUE", start: "09:35", end: "10:25", examDate: null, location: "MAT 18", online: false },
                  { kind: "discussion", day: null, start: null, end: null, examDate: null, location: null, online: true },
                ],
              },
            ],
          }
        : tables(q)
    const term = await (await get()).json()
    expect(term.meetings).toEqual([
      expect.objectContaining({ courseCode: "ECO2013", title: "Principles of Macroeconomics", time: { day: "TUE", start: "09:35", end: "10:25" }, location: "MAT 18" }),
      expect.objectContaining({ courseCode: "ECO2013", kind: "discussion", time: null, online: true }),
    ])
    const details = database.queries.find((q) => q.table === "class_details")!
    expect(has(details, "eq", "user_id", "user_a") && has(details, "eq", "term", "2268")).toBe(true)
  })

  it("reads the term's primary schedule, only the user's rows", async () => {
    const term = await (await get("2271")).json()
    const sections = database.queries.find((q) => q.table === "schedule_sections")!
    expect(has(sections, "eq", "schedule_id", "s1")).toBe(true)
    for (const q of database.queries.filter((q) => q.schema === "public")) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    expect(term).toMatchObject({ termCode: "2271", term: "Spring 2027" })
    expect(term.meetings[0]).toMatchObject({
      courseCode: "COP3530",
      title: "Data Structures and Algorithm",
      section: "1A",
      time: { day: "MON", start: "10:40", end: "11:30" },
      instructors: [{ name: "Ana Good", rating: null }],
    })
  })

  it("keeps exams out of the weekly meetings and lists every one by date; a TBA meeting has no time", async () => {
    const term = await (await get("2271")).json()
    expect(term.meetings.map((m: { id: string }) => m.id)).toEqual(["m1", "m3"])
    expect(term.meetings[1].time).toBeNull()
    expect(term.exams.map((e: { date: string }) => e.date)).toEqual(["2027-02-17", "2027-04-28"])
    expect(term.exams[0].time).toEqual({ day: "WED", start: "20:20", end: "22:10" })
  })
})
