import { describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const database = vi.hoisted(() => ({ respond: (() => ({ data: [] })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { dismissedCourses } = await import("./recommendation-events")

const T = "2026-11-30T12:00:00Z"
const rows = (...r: { course_code: string; event: string; created_at: string }[]) => {
  database.respond = () => ({ data: r })
}

describe("dismissedCourses", () => {
  it("lets not_interested win over liked at the same instant, whatever order the rows come in", async () => {
    const liked = { course_code: "COP3530", event: "liked", created_at: T }
    const no = { course_code: "COP3530", event: "not_interested", created_at: T }
    rows(liked, no)
    expect(await dismissedCourses("u")).toEqual({ courseCodes: ["COP3530"] })
    rows(no, liked)
    expect(await dismissedCourses("u")).toEqual({ courseCodes: ["COP3530"] })
  })

  it("still lets a strictly later like bring a course back", async () => {
    rows(
      { course_code: "COP3530", event: "liked", created_at: "2026-11-30T12:00:01Z" },
      { course_code: "COP3530", event: "not_interested", created_at: T }
    )
    expect(await dismissedCourses("u")).toEqual({ courseCodes: [] })
  })

  it("orders ties so the row limit drops a like before its dismissal", async () => {
    rows()
    database.queries.length = 0
    await dismissedCourses("u")
    // "not_interested" sorts after "liked" and "added_to_plan", so descending puts it first within a tie.
    expect(has(database.queries[0], "order", "created_at", { ascending: false })).toBe(true)
    expect(has(database.queries[0], "order", "event", { ascending: false })).toBe(true)
  })
})
