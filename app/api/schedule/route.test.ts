import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET } = await import("./route")

warmEngine()
const get = (week: string) => GET(new Request(`http://test/api/schedule?week=${week}`))

const tables = (q: Query): Result => {
  if (q.table === "schedules") return { data: { id: "s1" } }
  if (q.table === "schedule_sections") return { data: [{ id: "ss1", course_code: "COP3530", class_number: "12345", section: "1A" }] }
  if (q.table === "schedule_meetings")
    return {
      data: [
        { id: "m1", schedule_section_id: "ss1", kind: "lecture", day: "MON", start_time: "10:40:00", end_time: "11:30:00", exam_date: null, location: "CSE A101", online: false },
        { id: "m2", schedule_section_id: "ss1", kind: "exam", day: null, start_time: "20:20:00", end_time: "22:10:00", exam_date: "2027-02-17", location: null, online: false },
        { id: "m3", schedule_section_id: "ss1", kind: "discussion", day: null, start_time: null, end_time: null, exam_date: null, location: null, online: true },
      ],
    }
  if (q.table === "sections") return { data: [{ class_number: "12345", instructors: ["Ana Good"] }] }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = tables
  database.queries.length = 0
})

describe("GET /api/schedule", () => {
  it("is 401 signed out and 400 for a day that isn't a Monday", async () => {
    clerk.userId = null
    expect((await get("2027-02-15")).status).toBe(401)
    clerk.userId = "user_a"
    expect((await get("2027-02-16")).status).toBe(400)
  })

  it("is an empty week without a primary schedule for that term", async () => {
    database.respond = () => ({ data: null })
    expect(await (await get("2027-02-15")).json()).toEqual({ termCode: "2271", term: "Spring 2027", weekStart: "2027-02-15", meetings: [] })
  })

  it("reads the term's primary schedule, only the user's rows", async () => {
    const week = await (await get("2027-02-15")).json()
    const schedules = database.queries.find((q) => q.table === "schedules")!
    expect(has(schedules, "eq", "term", "2271")).toBe(true)
    expect(has(schedules, "eq", "is_primary", true)).toBe(true)
    for (const q of database.queries.filter((q) => q.schema === "public")) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    expect(week.meetings[0]).toMatchObject({
      courseCode: "COP3530",
      title: "Data Structures and Algorithm",
      section: "1A",
      time: { day: "MON", start: "10:40", end: "11:30" },
      instructors: [{ name: "Ana Good", rating: null }],
    })
  })

  it("shows an exam only in its week, on its weekday; a TBA meeting has no time", async () => {
    const examWeek = await (await get("2027-02-15")).json()
    expect(examWeek.meetings.find((m: { kind: string }) => m.kind === "exam").time).toEqual({ day: "WED", start: "20:20", end: "22:10" })
    expect(examWeek.meetings.find((m: { kind: string }) => m.kind === "discussion").time).toBeNull()
    const otherWeek = await (await get("2027-02-22")).json()
    expect(otherWeek.meetings.some((m: { kind: string }) => m.kind === "exam")).toBe(false)
  })
})
