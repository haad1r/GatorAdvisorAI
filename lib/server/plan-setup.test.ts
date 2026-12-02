import { describe, expect, it, vi } from "vitest"
import { prepareRecord, type RecordInput } from "./academic-record"
import type { PlanEstimate, PlanRequest } from "@/lib/api/types"
import { validatePlanRequest } from "@/lib/plan"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
const { buildPlan, regularFirst, summerOnly } = await import("./plan")
const { getEngine } = await import("./engine")
const { estimatePrograms } = await import("./plan-estimate")

const row = (id: string, code: string, grade: string, credits: number) => ({
  id, course_code: code, grade, credits, term: "Summer 2026", source: "transfer" as const, institution: "Santa Fe College", status: "completed" as const, original_label: null,
})

/** Declared CS, calculus done by transfer. */
const input: RecordInput = {
  userId: "user_test",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026" },
  record: { version: 1, has_florida_aa: true, language_proficiency: null },
  attempts: [row("a1", "MAC2311", "A", 4), row("a2", "MAC2312", "A", 4), row("a3", "MAC2313", "B", 4)],
  examCredits: [],
  electiveCredits: [],
  now: new Date(2026, 10, 30),
}
const { record, leftOut } = prepareRecord(input)
const base: PlanRequest = { targetTerm: "Spring 2032", targetMode: "earliest", creditCap: 18, summer: false, locks: [], prefer: [], removed: [] }
const build = (over: Partial<PlanRequest>) => {
  const built = buildPlan(record, { ...base, ...over }, { leftOut })
  if ("response" in built) throw new Error("no plan")
  return built.view
}

describe("what each program adds", () => {
  const estimate = estimatePrograms(record, ["ugeng-cps_bscs", "uglas-sta_umn"]) as PlanEstimate

  it("adds up to the total, with a shared course counted once", () => {
    expect(estimate.programs.map((p) => p.id)).toEqual(["ugeng-cps_bscs", "uglas-sta_umn"])
    expect(estimate.programs.reduce((n, p) => n + p.adds, 0)).toBe(estimate.total)
    const alone = estimatePrograms(record, ["uglas-sta_umn"]) as PlanEstimate
    // The minor shares statistics and math with CS, so on top of CS it adds less than by itself.
    expect(estimate.programs[1].adds).toBeLessThanOrEqual(alone.total)
  })

  it("changes the adds with the order, not the total", () => {
    const flipped = estimatePrograms(record, ["uglas-sta_umn", "ugeng-cps_bscs"]) as PlanEstimate
    expect(Math.abs(flipped.total - estimate.total)).toBeLessThanOrEqual(3)
  })

  it("refuses an empty list or a program the catalog doesn't have", () => {
    expect(estimatePrograms(record, [])).toBeInstanceOf(Response)
    expect(estimatePrograms(record, ["nope"])).toBeInstanceOf(Response)
  })
})

describe("a plan with its own programs and summers", () => {
  it("can leave the declared major out", () => {
    const view = build({ programIds: ["uglas-sta_ba"] })
    expect(view.program.id).toBe("uglas-sta_ba")
    expect(view.programs).toEqual([expect.objectContaining({ id: "uglas-sta_ba", declared: false })])
    expect(view.breakdown.programs.map((p) => p.id)).toEqual(["uglas-sta_ba"])
    expect(view.terms.flatMap((t) => t.courses).some((c) => c.courseCode === "COP3530")).toBe(false)
  })

  it("plans only the summers chosen", () => {
    const view = build({ summer: true, summerTerms: ["Summer 2028"] })
    const summers = view.terms.filter((t) => t.summer).map((t) => t.term)
    expect(summers.every((t) => t === "Summer 2028")).toBe(true)
  })

  it("leaves a summer-only course for last when a requirement has year-round options", () => {
    // FRE 1180 runs only in summers; picked to make the CLAS language credits exactly, it couldn't fit and maxed the summers out.
    const { catalog } = getEngine()
    expect(summerOnly(catalog, "fre1180")).toBe(true)
    expect(summerOnly(catalog, "fre1130")).toBe(false)
    const first = regularFirst(record, catalog, ["ugeng-cps_bscs", "uglas-sta_ba"])
    expect(first).toContain("fre1130")
    expect(first).not.toContain("fre1180")
  })

  it("shows light summers when the graduation term can't be met anyway", () => {
    const view = build({ programs: ["uglas-sta_ba"], summer: true, summerTerms: ["Summer 2027", "Summer 2028"], targetMode: "chosen", targetTerm: "Spring 2028", creditCap: 15 })
    expect(view.status).toBe("infeasible")
    for (const t of view.terms.filter((x) => x.summer)) expect(t.credits).toBeLessThanOrEqual(6)
  })

  it("still plans every summer for a plan saved with summers on and no list", () => {
    const summers = build({ summer: true }).terms.filter((t) => t.summer)
    expect(summers.length).toBeGreaterThan(1)
  })

  it("checks the new choices", () => {
    expect(validatePlanRequest({ ...base, programIds: [] }).programIds).toBeDefined()
    expect(validatePlanRequest({ ...base, programIds: ["a", "a"] }).programIds).toBeDefined()
    expect(validatePlanRequest({ ...base, programIds: ["a", "b", "c", "d", "e", "f", "g"] }).programIds).toBeDefined()
    expect(validatePlanRequest({ ...base, summerTerms: ["Fall 2027"] }).summerTerms).toBeDefined()
    expect(validatePlanRequest({ ...base, programIds: ["ugeng-cps_bscs"], summerTerms: ["Summer 2027"] })).toEqual({})
  })
})
