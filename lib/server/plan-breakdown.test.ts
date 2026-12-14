import { describe, expect, it, vi } from "vitest"
import { prepareRecord, type RecordInput } from "./academic-record"
import type { PlanRequest } from "@/lib/api/types"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
const { buildPlan } = await import("./plan")

const row = (id: string, code: string, term: string, grade: string | null, credits: number) => ({
  id, course_code: code, grade, credits, term, source: "transfer" as const, institution: "Santa Fe College", status: "completed" as const, original_label: null,
})

/** CS, calculus done by transfer, with no Florida AA so Gen Ed is open. */
const input: RecordInput = {
  userId: "user_test",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026" },
  record: { version: 1, has_florida_aa: false, language_proficiency: null },
  attempts: [row("a1", "MAC2311", "Summer 2026", "A", 4), row("a2", "MAC2312", "Summer 2026", "A", 4), row("a3", "MAC2313", "Summer 2026", "B", 4)],
  examCredits: [],
  electiveCredits: [],
  now: new Date(2026, 10, 30),
}
const { record, leftOut } = prepareRecord(input)
const request: PlanRequest = { targetTerm: "Spring 2031", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }
const build = (over: Partial<PlanRequest> = {}) => {
  const built = buildPlan(record, { ...request, ...over }, { leftOut })
  if ("response" in built) throw new Error("no plan")
  return built.view
}

const view = build()
const cs = view.breakdown.programs[0]
const find = (id: string) => cs.areas.flatMap((a) => a.requirements).find((r) => r.id === `ugeng-cps_bscs/${id}`)!

describe("the plan by requirement", () => {
  it("adds up done, in-progress and planned credits for each requirement", () => {
    const foundation = find("foundational")
    expect(foundation.done).toBe(12)
    expect(foundation.courses.filter((c) => c.state === "done").map((c) => c.courseCode)).toEqual(["MAC2311", "MAC2312", "MAC2313"])
    for (const r of cs.areas.flatMap((a) => a.requirements)) {
      if (r.status === "covered") expect(r.done + r.inProgress + r.planned).toBeGreaterThanOrEqual(r.needed.credits ?? 0)
      expect(r.planned).toBe(r.courses.filter((c) => c.state === "planned").reduce((n, c) => n + c.credits, 0))
    }
  })

  it("counts a minor's courses toward the interdisciplinary electives", { timeout: 30_000 }, () => {
    const electives = build({ programs: ["uglas-sta_umn"], targetTerm: "Spring 2032" }).breakdown.programs[0].areas.flatMap((a) => a.requirements).find((r) => r.id.endsWith("/interdisciplinary-electives"))!
    expect(electives.courses.some((c) => c.label === "Courses from your minor")).toBe(true)
    expect(electives).toMatchObject({ status: "covered", short: 0 })
  })

  it("shows Gen Ed once, apart from the programs", () => {
    expect(view.breakdown.genEd.length).toBeGreaterThan(0)
    expect(cs.areas.flatMap((a) => a.requirements).some((r) => r.id.includes("gened-"))).toBe(false)
    expect(new Set(view.breakdown.genEd.map((r) => r.id)).size).toBe(view.breakdown.genEd.length)
  })

  it("leaves a gap where a removed course was, with it listed to put back", () => {
    const after = build({ removed: ["COP3530"] })
    const core = after.breakdown.programs[0].areas.flatMap((a) => a.requirements).find((r) => r.removed.includes("COP3530"))!
    expect(core.status).toBe("short")
    expect(core.short).toBeGreaterThanOrEqual(3)
    expect(after.breakdown.removedElsewhere).toEqual([])
  })

  it("keeps a removed course that filled no requirement where it can be put back", () => {
    expect(build({ removed: ["CHM2045"] }).breakdown.removedElsewhere).toEqual(["CHM2045"])
  })

  it("maps Critical Tracking with the planned courses due by each milestone", () => {
    const map = view.breakdown.tracking.find((t) => t.programId === "ugeng-cps_bscs")!
    expect(map.milestones.length).toBeGreaterThan(5)
    const due = map.milestones.flatMap((m) => m.plannedIn)
    expect(due.length).toBeGreaterThan(0)
    for (const c of due) expect(c.late).toBe(false)
  })

  // Plans a second program's whole catalog: about 2 s alone, over vitest's 5 s default when every core is busy.
  // The engine is already warm (the module-level build() above), so this is the test's own work: give it room.
  it("covers a second program's college requirement, such as CLAS foreign language", { timeout: 30_000 }, () => {
    const stats = build({ programs: ["uglas-sta_ba"], targetTerm: "Spring 2032" }).breakdown.programs.find((p) => p.id === "uglas-sta_ba")!
    const language = stats.areas.find((a) => a.kind === "college")!.requirements[0]
    expect(language.name).toMatch(/Foreign Language/)
    expect(language.needed.credits).toBe(8)
  })
})
