import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const list = await import("./route")
const one = await import("./[id]/route")
const primary = await import("./[id]/primary/route")

warmEngine()

const ID = "11111111-1111-4111-8111-111111111111"
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const json = (method: string, body?: unknown) =>
  new Request("http://test/api/schedules", { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } })

let rpc: (name: string, args: Record<string, unknown>) => Result = () => ({ data: null })

const tables = (q: Query): Result => {
  if (q.rpc) return rpc(q.rpc.name, q.rpc.args as Record<string, unknown>)
  if (q.table === "terms") return { data: [{ term: "2268", name: "Fall 2026" }, { term: "2271", name: "Spring 2027" }] }
  if (q.table === "schedules" && q.calls.some(([m]) => m === "maybeSingle")) return { data: { term: "2271" } }
  if (q.table === "schedules")
    return { data: [{ id: ID, term: "2271", name: "Plan A", is_primary: true, version: 2, updated_at: "2026-11-29T12:00:00Z" }] }
  if (q.table === "schedule_sections") return { data: [{ id: "ss1", schedule_id: ID, course_code: "COP3502C", class_number: "12909", section: "128O" }] }
  if (q.table === "schedule_blocks") return { data: [{ schedule_id: ID, label: "Work", day: "TUE", start_time: "13:00:00", end_time: "17:00:00" }] }
  if (q.table === "schedule_meetings")
    return {
      data: [
        { schedule_section_id: "ss1", kind: "exam", day: "WED", start_time: "20:20:00", end_time: "22:10:00", exam_date: "2027-02-17", location: null, online: false },
        { schedule_section_id: "ss1", kind: "lecture", day: "MON", start_time: "10:40:00", end_time: "11:30:00", exam_date: null, location: "CSE A101", online: false },
      ],
    }
  if (q.table === "sections") return { data: [{ class_number: "12909", credits_min: "4.0", credits_max: "4.0", delivery: "PC", instructors: ["Amanpreet Kapoor"] }] }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = tables
  database.queries.length = 0
  rpc = () => ({ data: null })
})

const body = {
  version: 2,
  name: " Plan A ",
  sections: [
    {
      classNumber: "12909",
      meetings: [
        { kind: "lecture", day: "MON", start: "10:40", end: "11:30", examDate: null, location: " CSE A101 ", online: false },
        { kind: "exam", day: null, start: "20:20", end: "22:10", examDate: "2027-02-17", location: null, online: false },
      ],
    },
  ],
  blocks: [{ label: "Work ", day: "TUE", start: "13:00", end: "17:00" }],
}

describe("/api/schedules", () => {
  it("is 401 signed out everywhere", async () => {
    clerk.userId = null
    expect((await list.GET(new Request("http://test/api/schedules"))).status).toBe(401)
    expect((await list.POST(json("POST", { term: "2271", name: "x" }))).status).toBe(401)
    expect((await one.PUT(json("PUT", body), ctx())).status).toBe(401)
    expect((await one.DELETE(json("DELETE"), ctx())).status).toBe(401)
    expect((await primary.POST(json("POST"), ctx())).status).toBe(401)
    expect(database.queries).toEqual([])
  })

  it("lists the latest open term by default, only the user's rows", async () => {
    const r = await (await list.GET(new Request("http://test/api/schedules"))).json()
    expect(r.term).toEqual({ code: "2271", name: "Spring 2027" })
    for (const q of database.queries.filter((q) => q.schema === "public")) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    expect(r.schedules[0]).toMatchObject({
      id: ID,
      isPrimary: true,
      credits: { min: 4, max: 4 },
      blocks: [{ label: "Work", day: "TUE", start: "13:00", end: "17:00" }],
      sections: [
        {
          courseCode: "COP3502C",
          title: "Programming Fundamentals 1",
          delivery: "PC",
          instructors: [{ name: "Amanpreet Kapoor", rating: null }],
          meetings: [
            { kind: "lecture", day: "MON", start: "10:40", end: "11:30", examDate: null },
            { kind: "exam", day: null, start: "20:20", end: "22:10", examDate: "2027-02-17" },
          ],
        },
      ],
    })
  })

  it("refuses a term that isn't open", async () => {
    expect((await list.GET(new Request("http://test/api/schedules?term=2261"))).status).toBe(400)
    expect((await list.POST(json("POST", { term: "2261", name: "x" }))).status).toBe(400)
  })

  it("creates through create_schedule with the session's user", async () => {
    rpc = (name) => (name === "create_schedule" ? { data: ID } : { data: null })
    const r = await list.POST(json("POST", { term: "2271", name: " Plan A ", copyFrom: ID }))
    expect(r.status).toBe(201)
    const call = database.queries.find((q) => q.rpc)!
    expect(call.rpc).toEqual({ name: "create_schedule", args: { p_user_id: "user_a", p_term: "2271", p_name: "Plan A", p_copy_from: ID } })
    expect((await r.json()).id).toBe(ID)
  })

  it("explains the create errors", async () => {
    expect((await list.POST(json("POST", { term: "2271", name: "" }))).status).toBe(400)
    rpc = () => ({ error: { code: "P0413" } })
    expect(await (await list.POST(json("POST", { term: "2271", name: "x" }))).json()).toMatchObject({ error: { code: "VALIDATION_ERROR", message: expect.stringContaining("10") } })
    rpc = () => ({ error: { code: "P0002" } })
    expect((await list.POST(json("POST", { term: "2271", name: "x", copyFrom: ID }))).status).toBe(404)
    rpc = () => ({ error: { code: "23503" } })
    expect(await (await list.POST(json("POST", { term: "2271", name: "x" }))).json()).toMatchObject({ error: { code: "NOT_FOUND", message: "Finish setting up your profile first." } })
  })
})

describe("/api/schedules/:id", () => {
  it("saves with the exam's day taken from its date, trimmed text, and the session's user", async () => {
    let args: Record<string, unknown> = {}
    rpc = (name, a) => ((args = a), { data: 3 })
    expect((await one.PUT(json("PUT", body), ctx())).status).toBe(200)
    expect(args).toEqual({
      p_user_id: "user_a",
      p_schedule_id: ID,
      p_expected_version: 2,
      p_name: "Plan A",
      p_sections: [
        {
          class_number: "12909",
          meetings: [
            { kind: "lecture", day: "MON", start_time: "10:40", end_time: "11:30", exam_date: null, location: "CSE A101", online: false },
            { kind: "exam", day: "WED", start_time: "20:20", end_time: "22:10", exam_date: "2027-02-17", location: null, online: false },
          ],
        },
      ],
      p_blocks: [{ label: "Work", day: "TUE", start_time: "13:00", end_time: "17:00" }],
    })
  })

  it("rejects invalid bodies before touching the database", async () => {
    const r = await one.PUT(json("PUT", { ...body, blocks: [{ label: "", day: "TUE", start: "17:00", end: "13:00" }] }), ctx())
    expect(r.status).toBe(400)
    expect((await r.json()).error.fieldErrors["blocks.0.end"]).toBeDefined()
    expect((await one.PUT(json("PUT", { name: "x" }), ctx())).status).toBe(400)
    expect(database.queries).toEqual([])
  })

  it("maps stale, missing and not-offered", async () => {
    rpc = () => ({ error: { code: "P0409" } })
    expect((await one.PUT(json("PUT", body), ctx())).status).toBe(409)
    rpc = () => ({ error: { code: "P0002" } })
    expect((await one.PUT(json("PUT", body), ctx())).status).toBe(404)
    rpc = () => ({ error: { code: "23514" } })
    expect((await one.PUT(json("PUT", body), ctx())).status).toBe(400)
    expect((await one.PUT(json("PUT", body), ctx("not-a-uuid"))).status).toBe(404)
  })

  it("deletes only the user's schedule and returns the term's list", async () => {
    const r = await one.DELETE(json("DELETE"), ctx())
    expect(r.status).toBe(200)
    expect(database.queries.find((q) => q.rpc)!.rpc).toEqual({ name: "delete_schedule", args: { p_user_id: "user_a", p_schedule_id: ID } })
    expect((await r.json()).term.code).toBe("2271")
  })

  it("is 404 for someone else's schedule", async () => {
    database.respond = (q) => (q.table === "schedules" ? { data: null } : tables(q))
    expect((await one.DELETE(json("DELETE"), ctx())).status).toBe(404)
    expect((await primary.POST(json("POST"), ctx())).status).toBe(404)
    expect(database.queries.some((q) => q.rpc)).toBe(false)
  })

  it("makes a schedule primary", async () => {
    const r = await primary.POST(json("POST"), ctx())
    expect(r.status).toBe(200)
    expect(database.queries.find((q) => q.rpc)!.rpc).toEqual({ name: "set_primary_schedule", args: { p_user_id: "user_a", p_schedule_id: ID } })
  })

  it("keeps class details in step with the saved schedule", async () => {
    const res = await one.PUT(json("PUT", { version: 2, name: "Plan A", sections: [{ classNumber: "12909", meetings: [] }], blocks: [] }), ctx())
    expect(res.status).toBe(200)
    const write = database.queries.find((q) => q.table === "class_details")!
    expect(argsOf(write, "upsert")![0]).toEqual([expect.objectContaining({ user_id: "user_a", term: "2271", course_code: "COP3502C", class_number: "12909" })])
  })
})
