import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({
  respond: (() => ({ data: null })) as (q: Query) => Result,
  queries: [] as Query[],
}))
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({
    userId: clerk.userId,
    sessionClaims: { email: "a@ufl.edu", email_verified: true },
  }),
}))
vi.mock("@/lib/server/db", () => ({
  db: () => fakeDb((q) => database.respond(q), database.queries).client,
}))

const route = await import("./route")

const get = (query: string) => new Request(`http://test/api/class-details/teachers${query}`)

const tables = (q: Query): Result => {
  if (q.table === "sections" && has(q, "eq", "term", "2258"))
    return {
      data: [{ instructors: ["Missy Shabazz"] }, { instructors: ["Alex Mustard", "Missy Shabazz"] }],
    }
  if (q.table === "sections")
    return {
      data: [{ instructors: ["Julian Michele"] }, { instructors: ["Missy Shabazz"] }, { instructors: [] }],
    }
  if (q.table === "instructor_matches") return { data: [{ instructor_name: "Missy Shabazz", rmp_id: 7 }] }
  if (q.table === "professor_ratings")
    return {
      data: [
        {
          rmp_id: 7,
          quality: 3.5,
          difficulty: 3.3,
          would_take_again: 63,
          num_ratings: 261,
        },
      ],
    }
  return { data: [] }
}

beforeEach(() => {
  clerk.userId = "user_a"
  database.queries.length = 0
  database.respond = tables
})

describe("teacher suggestions", () => {
  it("refuses signed-out requests", async () => {
    clerk.userId = null
    expect((await route.GET(get("?term=2258&courseCode=MAC2311"))).status).toBe(401)
    expect(database.queries).toHaveLength(0)
  })

  it("lists that term's teachers first, then other terms' without repeats, with ratings", async () => {
    const res = await route.GET(get("?term=2258&courseCode=MAC2311"))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.inTerm.map((i: { name: string }) => i.name)).toEqual(["Alex Mustard", "Missy Shabazz"])
    expect(body.otherTerms).toEqual([{ name: "Julian Michele", rating: null }])
    expect(body.inTerm[1].rating).toMatchObject({
      rmpId: 7,
      quality: 3.5,
      numRatings: 261,
    })
    expect(database.queries.filter((q) => q.table === "sections").every((q) => has(q, "eq", "course_id", "mac2311"))).toBe(true)
  })

  it("refuses a bad term or course code", async () => {
    expect((await route.GET(get("?term=Fall&courseCode=MAC2311"))).status).toBe(400)
    expect((await route.GET(get("?term=2258&courseCode=mac 2311"))).status).toBe(400)
    expect((await route.GET(get("?term=2258"))).status).toBe(400)
  })

  it("reports a failed read", async () => {
    database.respond = () => ({ error: { message: "down" } })
    const res = await route.GET(get("?term=2258&courseCode=MAC2311"))
    expect(res.status).toBe(500)
    expect((await res.json()).error.code).toBe("SERVER")
  })
})
