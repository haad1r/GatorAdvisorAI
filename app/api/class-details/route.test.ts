import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const route = await import("./route")

const send = (method: string, body?: unknown, query = "") =>
  new Request(`http://test/api/class-details${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } })

const section = { term: "2271", class_number: "12909", course_id: "cop3503c", section: "128O", credits_min: "4.0", credits_max: "4.0", delivery: "PC", instructors: ["Ana Tavassoli"] }
const meeting = { kind: "lecture", day: "MON", start: "10:40", end: "11:30", examDate: null, location: "CSE E119", online: false }
const save = { term: "2271", courseCode: "COP3503C", classNumber: "12909", meetings: [meeting] }

const tables = (q: Query): Result => {
  if (q.table === "terms") return { data: [{ term: "2271", name: "Spring 2027" }] }
  if (q.table === "sections") return { data: [section] }
  if (q.table === "class_details" && q.calls.some(([m]) => m === "select"))
    return { data: [{ term: "2271", course_code: "COP3503C", class_number: "12909", meetings: [meeting] }] }
  return { data: [] }
}
const written = (method: "upsert" | "delete") => database.queries.find((q) => q.table === "class_details" && q.calls.some(([m]) => m === method))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 10, 30))
  clerk.userId = "user_a"
  database.queries.length = 0
  database.respond = tables
})
afterEach(() => vi.useRealTimers())

describe("class details", () => {
  it("refuses signed-out requests", async () => {
    clerk.userId = null
    expect((await route.GET(send("GET"))).status).toBe(401)
    expect((await route.PUT(send("PUT", save))).status).toBe(401)
    expect((await route.DELETE(send("DELETE", undefined, "?term=2271&courseCode=COP3503C"))).status).toBe(401)
    expect(database.queries).toHaveLength(0)
  })

  it("saves the section and times for the signed-in student, and reads back the instructor", async () => {
    const res = await route.PUT(send("PUT", { ...save, userId: "user_b" }))
    expect(res.status).toBe(200)
    expect(argsOf(written("upsert")!, "upsert")![0]).toEqual({ user_id: "user_a", term: "2271", course_code: "COP3503C", class_number: "12909", meetings: [meeting] })
    expect(await res.json()).toMatchObject({ section: "128O", instructors: [{ name: "Ana Tavassoli" }], credits: { min: 4, max: 4 }, delivery: "PC", meetings: [meeting] })
  })

  it("saves times with no section yet", async () => {
    const res = await route.PUT(send("PUT", { ...save, classNumber: null }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ classNumber: null, section: null, instructors: [] })
  })

  it("refuses another course's section, a later term that isn't open and bad meetings", async () => {
    expect((await route.PUT(send("PUT", { ...save, courseCode: "COT3100" }))).status).toBe(400)
    expect((await route.PUT(send("PUT", { ...save, term: "2288", classNumber: null }))).status).toBe(400)
    expect((await route.PUT(send("PUT", { ...save, meetings: [{ ...meeting, end: "09:00" }] }))).status).toBe(400)
    expect((await route.PUT(send("PUT", { ...save, courseCode: "cop 3503c" }))).status).toBe(400)
    expect(written("upsert")).toBeUndefined()
  })

  it("saves a class from a term already over, with the teacher typed in", async () => {
    const res = await route.PUT(send("PUT", { term: "2258", courseCode: "MAC2311", classNumber: null, meetings: [meeting], instructor: "  Kevin Knudson " }))
    expect(res.status).toBe(200)
    expect(argsOf(written("upsert")!, "upsert")![0]).toEqual({ user_id: "user_a", term: "2258", course_code: "MAC2311", class_number: null, meetings: [meeting], instructor: "Kevin Knudson" })
    expect(await res.json()).toMatchObject({ classNumber: null, instructor: "Kevin Knudson", instructors: [{ name: "Kevin Knudson" }] })
  })

  it("this term's class can be saved even after its registration closed", async () => {
    expect((await route.PUT(send("PUT", { ...save, term: "2268", classNumber: null }))).status).toBe(200)
  })

  it("refuses a typed teacher beside a picked section, or one too long", async () => {
    expect((await route.PUT(send("PUT", { ...save, instructor: "Someone" }))).status).toBe(400)
    expect((await route.PUT(send("PUT", { ...save, classNumber: null, instructor: "x".repeat(81) }))).status).toBe(400)
    expect(written("upsert")).toBeUndefined()
  })

  it("still lists classes before the teacher column exists", async () => {
    database.respond = (q) => {
      const columns = q.calls.find(([m]) => m === "select")?.[1]?.[0]
      if (q.table === "class_details" && typeof columns === "string" && columns.includes("instructor")) return { error: { code: "42703", message: "column does not exist" } }
      return tables(q)
    }
    const res = await route.GET(send("GET"))
    expect(res.status).toBe(200)
    expect((await res.json()).details).toHaveLength(1)
  })

  it("lists and clears only the signed-in student's classes", async () => {
    expect((await route.GET(send("GET", undefined, "?term=2271"))).status).toBe(200)
    expect((await route.GET(send("GET", undefined, "?term=Spring"))).status).toBe(400)
    expect((await route.DELETE(send("DELETE", undefined, "?term=2271&courseCode=COP3503C"))).status).toBe(200)
    for (const q of database.queries.filter((q) => q.table === "class_details" && argsOf(q, "eq"))) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    expect(has(written("delete")!, "eq", "course_code", "COP3503C")).toBe(true)
  })
})
