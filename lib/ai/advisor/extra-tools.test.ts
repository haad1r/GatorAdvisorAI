import { beforeEach, describe, expect, it, vi } from "vitest"
import { recommendationsFixture } from "@/lib/mocks/recommendation-fixtures"
import type { CourseSearchResult, ScheduleList } from "@/lib/api/types"

const service = vi.hoisted(() => ({ search: vi.fn(), recommendations: vi.fn(), terms: vi.fn(), schedules: vi.fn() }))
vi.mock("@/lib/server/courses", () => ({ searchCourses: service.search }))
vi.mock("@/lib/server/recommendations", () => ({ recommendationsResponse: service.recommendations }))
vi.mock("@/lib/server/schedules", () => ({ openTerms: service.terms, listSchedules: service.schedules }))
vi.mock("@/lib/server/engine", () => ({ getEngine: () => ({ catalog: { courses: {} } }) }))
const { extraTool } = await import("./extra-tools")
const { allowedCalls, routeQuestion, MAX_TOOL_CALLS } = await import("./tools")

beforeEach(() => vi.resetAllMocks())

describe("key dates", () => {
  it("answer calendar questions without arguments", () => {
    expect(routeQuestion("When is the last day to drop a class?")).toContainEqual({ name: "get_key_dates" })
    expect(routeQuestion("When does the spring semester start?")).toContainEqual({ name: "get_key_dates" })
    expect(routeQuestion("Can I take COP3530?")).not.toContainEqual({ name: "get_key_dates" })
    expect(allowedCalls([{ name: "get_key_dates", args: { userId: "someone" } }])).toEqual([])
  })
})

describe("additional advisor tools", () => {
  it("rejects forged owners, write arguments and oversized queries", () => {
    expect(allowedCalls([
      { name: "get_recommendations", args: { userId: "other" } },
      { name: "get_schedules", args: { scheduleId: "other", save: true } },
      { name: "search_courses", args: { query: "COP3530", userId: "other" } },
      { name: "search_courses", args: { query: "x".repeat(121) } },
      { name: "search_courses", args: { query: " " } },
      { name: "save_schedule", args: {} },
    ])).toEqual([])
  })

  it("deduplicates valid calls and preserves the total execution cap", () => {
    const calls = allowedCalls([
      { name: "get_recommendations", args: {} }, { name: "get_recommendations", args: {} },
      { name: "get_schedules", args: {} }, { name: "search_courses", args: { query: " COP3530 " } },
      { name: "get_plan", args: {} }, { name: "get_degree_audit", args: {} },
    ])
    expect(calls).toHaveLength(MAX_TOOL_CALLS)
    expect(calls.filter((c) => c.name === "get_recommendations")).toHaveLength(1)
    expect(calls).toContainEqual({ name: "search_courses", query: "COP3530" })
  })

  it("routes explicit search, recommendation and schedule questions without a model", () => {
    expect(routeQuestion("Find courses about programming")).toContainEqual({ name: "search_courses", query: "programming" })
    expect(routeQuestion("Recommend courses")).toContainEqual({ name: "get_recommendations" })
    expect(routeQuestion("Show my saved schedule")).toContainEqual({ name: "get_schedules" })
    expect(routeQuestion("Show my plan")).toEqual([{ name: "get_plan" }])
  })

  it("uses the shared recommendation result without reranking or exposing capture data", async () => {
    const list = recommendationsFixture(new Set(["MUL2010"]))
    list.results[0] = { ...list.results[0], score: 0.73, adjustedScore: 0.70, components: { req: 0.5 }, diversityPenalty: 0.03 }
    list.capture.survey = { interests: ["private-survey-marker"] }
    service.recommendations.mockResolvedValue({ data: list })
    const result = await extraTool("owner", { name: "get_recommendations" })
    const text = result.facts.map((f) => f.text).join("\n")
    expect(service.recommendations).toHaveBeenCalledExactlyOnceWith("owner")
    expect(result.recordVersion).toBe(1)
    expect(text).toContain("Score 0.73; adjusted score 0.7")
    expect(text).toContain('"req":0.5')
    expect(text).toContain("Conditional eligibility")
    expect(text).toContain("only if current courses are passed")
    expect(text).toContain("Fills a requirement: yes")
    expect(text).not.toContain("MUL2010")
    expect(text).not.toContain(list.requestId)
    expect(text).not.toContain("private-survey-marker")
  })

  it("labels course facts separately from model ranking reasons", async () => {
    const list = recommendationsFixture(new Set())
    list.versions.model = "model_logistic_20270301_e95d7e59be88"
    list.results[0].reasonSource = "course_facts"
    list.results[0].reasons = ["Prerequisite check passed"]
    service.recommendations.mockResolvedValue({ data: list })
    const text = (await extraTool("owner", { name: "get_recommendations" })).facts.map((f) => f.text).join("\n")
    expect(text).toContain("Course facts (do not explain the model rank): Prerequisite check passed")
  })

  it("reports an empty result honestly and limits long recommendation lists", async () => {
    const list = recommendationsFixture(new Set())
    list.results = []
    service.recommendations.mockResolvedValue({ data: list })
    expect((await extraTool("owner", { name: "get_recommendations" })).facts).toContainEqual(expect.objectContaining({ status: "unknown" }))
    const row = recommendationsFixture(new Set()).results[0]
    list.results = Array.from({ length: 20 }, (_, i) => ({ ...row, rank: i + 1 }))
    service.recommendations.mockResolvedValue({ data: list })
    expect((await extraTool("owner", { name: "get_recommendations" })).facts.filter((f) => f.text.startsWith("Rank "))).toHaveLength(5)
  })

  it("does not leak backend error bodies or accept an invalid recommendation version", async () => {
    service.recommendations.mockResolvedValue({ response: Response.json({ private: "secret" }, { status: 500 }) })
    expect(JSON.stringify(await extraTool("owner", { name: "get_recommendations" }))).not.toContain("secret")
    const list = recommendationsFixture(new Set())
    list.versions.record = "not-a-version"
    service.recommendations.mockResolvedValue({ data: list })
    expect((await extraTool("owner", { name: "get_recommendations" })).recordVersion).toBeNull()
  })

  it("bounds catalog search and does not send instructor ratings to the provider", async () => {
    const row: CourseSearchResult["results"][number] = { id: "cop3530", code: "COP 3530", name: "Data structures", credits: { min: 3, max: 3 }, genEd: [], quest: null, department: { slug: "cs", name: "CS" }, level: 3000, offeredNextTerm: true, bestRating: { quality: 4.2, instructor: "private-instructor-marker" } }
    service.search.mockResolvedValue({ results: Array(20).fill(row), total: 70, term: { code: "2271", name: "Spring 2027" } })
    const result = await extraTool("owner", { name: "search_courses", query: "data structures" })
    expect(service.search.mock.calls[0][0].toString()).toBe("q=data+structures&page=1")
    expect(result.facts).toHaveLength(6)
    expect(JSON.stringify(result)).not.toContain("private-instructor-marker")
    expect(result.facts[0].text).toContain("not student eligibility")
  })

  it("reads only the trusted owner's newest open term and omits schedule names, ids and locations", async () => {
    const terms = [{ code: "2268", name: "Fall 2026" }, { code: "2271", name: "Spring 2027" }]
    const list: ScheduleList = {
      term: terms[1], terms,
      schedules: [{
        id: "private-id", term: "2271", name: "private-name", isPrimary: true,
        version: 3, updatedAt: "2026-11-30", credits: { min: 3, max: 3 },
        blocks: [{ label: "private-block", day: "MON", start: "09:00", end: "10:00" }],
        sections: [{ courseCode: "COP3530", section: "A", title: "Data", classNumber: "123", credits: null, delivery: null, instructors: [], meetings: [] }],
      }],
    }
    service.terms.mockResolvedValue(terms)
    service.schedules.mockResolvedValue(list)
    const result = await extraTool("owner", { name: "get_schedules" })
    expect(service.schedules).toHaveBeenCalledExactlyOnceWith("owner", terms[1], terms)
    expect(JSON.stringify(result)).not.toContain("private-")
    expect(JSON.stringify(result)).toContain("Meeting times are unknown")
    expect(JSON.stringify(result)).toContain("not schedule generation")
  })

  it("returns unknown for an unavailable schedule term", async () => {
    service.terms.mockResolvedValue([])
    expect((await extraTool("owner", { name: "get_schedules" })).facts[0].status).toBe("unknown")
    expect(service.schedules).not.toHaveBeenCalled()
  })
})
