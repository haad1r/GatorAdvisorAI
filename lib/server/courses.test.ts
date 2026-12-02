import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const database = vi.hoisted(() => ({ respond: (() => ({ data: [] })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { getCourse, searchCourses, openTerms } = await import("./courses")

warmEngine()

const section = (course_id: string, term: string, section: string, instructors: string[], extra: object = {}) => ({
  course_id, term, section, class_number: `${section}0`, delivery: "PC", instructors, credits_min: 3, credits_max: 3, dept_name: "Computer and Information Science and Engineering", ...extra,
})
const rated = { "Ana Good": { rmp_id: 1, quality: 4.6, difficulty: 3, would_take_again: 88.4, num_ratings: 40 }, "Ben Few": { rmp_id: 2, quality: 5, difficulty: 1, would_take_again: 100, num_ratings: 2 } }

function catalogTables(sections: ReturnType<typeof section>[]) {
  return (q: Query): Result => {
    if (q.table === "sections") return { data: sections }
    if (q.table === "instructor_matches")
      return { data: Object.entries(rated).map(([instructor_name, r]) => ({ instructor_name, rmp_id: r.rmp_id })) }
    if (q.table === "professor_ratings") return { data: Object.values(rated) }
    return { data: [] }
  }
}

beforeEach(() => {
  database.queries.length = 0
  database.respond = () => ({ data: [] })
})

describe("searchCourses", () => {
  it("uses the two newest open terms", () => {
    expect(openTerms()).toEqual({ upcoming: { code: "2271", name: "Spring 2027" }, current: { code: "2268", name: "Fall 2026" } })
  })

  it("finds by code with code hits first, and by words in the name", async () => {
    const byCode = await searchCourses(new URLSearchParams("q=COP 3530"))
    expect(byCode.results[0].id).toBe("cop3530")
    const byWords = await searchCourses(new URLSearchParams("q=calculus"))
    expect(byWords.total).toBeGreaterThan(3)
    expect(byWords.results.every((c) => c.name.toLowerCase().includes("calculus"))).toBe(true)
  })

  it("filters by department, level, Gen Ed and credits", async () => {
    const r = await searchCourses(new URLSearchParams("department=mathematics&level=2000&credits=4"))
    expect(r.total).toBeGreaterThan(0)
    for (const c of r.results) {
      expect(c.department.slug).toBe("mathematics")
      expect(c.level).toBe(2000)
      expect(c.credits!.min).toBeLessThanOrEqual(4)
      expect(c.credits!.max).toBeGreaterThanOrEqual(4)
    }
    const quest = await searchCourses(new URLSearchParams("genEd=quest1"))
    expect(quest.total).toBeGreaterThan(0)
  })

  it("caps a page past the end at the last page", async () => {
    const r = await searchCourses(new URLSearchParams("department=mathematics&page=999"))
    expect(r.page).toBe(Math.ceil(r.total / r.pageSize))
    expect(r.results.length).toBeGreaterThan(0)
  })

  it("rates by the best next-term instructor with enough ratings", async () => {
    database.respond = catalogTables([section("cop3530", "2271", "1", ["Ben Few"]), section("cop3530", "2271", "2", ["Ana Good"])])
    const [c] = (await searchCourses(new URLSearchParams("q=cop3530"))).results
    expect(c.offeredNextTerm).toBe(true)
    expect(c.bestRating).toEqual({ quality: 4.6, instructor: "Ana Good" })
    const sections = database.queries.find((q) => q.table === "sections")!
    expect(sections.calls).toContainEqual(["eq", ["career", "UGRD"]])
  })

  it("lists every department once, sorted", async () => {
    const { departments } = await searchCourses(new URLSearchParams())
    expect(departments.length).toBeGreaterThan(50)
    expect(new Set(departments.map((d) => d.slug)).size).toBe(departments.length)
    expect([...departments].sort((a, b) => a.name.localeCompare(b.name))).toEqual(departments)
  })
})

describe("getCourse", () => {
  it("groups sections by instructor team, best rated first, with seasons and source", async () => {
    database.respond = catalogTables([
      section("cop3530", "2271", "1", ["Ben Few"]),
      section("cop3530", "2271", "2", ["Ana Good"]),
      section("cop3530", "2271", "3", ["Ana Good"]),
      section("cop3530", "2268", "9", []),
    ])
    const c = (await getCourse("COP3530"))!
    expect(c.code).toBe("COP 3530")
    expect(c.terms.map((t) => t.code)).toEqual(["2271", "2268"])
    const [best, few] = c.terms[0].groups
    expect(best.instructors.map((i) => i.name)).toEqual(["Ana Good"])
    expect(best.sections.map((s) => s.section)).toEqual(["2", "3"])
    expect(best.instructors[0].rating).toEqual({ rmpId: 1, quality: 4.6, difficulty: 3, wouldTakeAgainPercent: 88, numRatings: 40 })
    expect(few.instructors[0].name).toBe("Ben Few")
    expect(c.terms[1].groups[0].instructors).toEqual([])
    expect(c.seasons.length).toBeGreaterThan(0)
    expect(c.source.url).toMatch(/^https:\/\//)
    expect(c.requisites[0]).toMatchObject({ kind: "prereq" })
  })

  it("takes a schedule-only course's credits from its sections", async () => {
    const { getEngine } = await import("./engine")
    const scheduleOnly = Object.values(getEngine().catalog.courses).find((x) => x.origin === "schedule")!
    database.respond = catalogTables([section(scheduleOnly.id, "2271", "1", [], { credits_min: 1, credits_max: 3 })])
    const c = (await getCourse(scheduleOnly.id))!
    expect(c.credits).toEqual({ min: 1, max: 3 })
    expect(c.description).toMatch(/^Not in the/)
  })

  it("doesn't report 0 credits for a schedule-only course with no sections in the open terms (#40)", async () => {
    const { getEngine } = await import("./engine")
    const scheduleOnly = Object.values(getEngine().catalog.courses).find((x) => x.origin === "schedule")!
    database.respond = catalogTables([])
    const c = (await getCourse(scheduleOnly.id))!
    expect(c.credits).toBeNull()
  })

  it("returns null for an unknown course", async () => {
    expect(await getCourse("zzz9999")).toBeNull()
  })
})
