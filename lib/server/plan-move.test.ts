import { describe, expect, it, vi } from "vitest"
import { prepareRecord, type RecordInput } from "./academic-record"
import type { PlanRequest } from "@/lib/api/types"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
const { buildPlan, moveOptions } = await import("./plan")

/** A first-term student taking MAC 2311 in Fall 2026. */
const student = (program_id: string) =>
  prepareRecord({
    userId: "user_test",
    profile: { program_id, catalog_year: "2026-2027", entry_term: "Fall 2026" },
    record: { version: 1, has_florida_aa: false, language_proficiency: null },
    attempts: [{ id: "a1", course_code: "MAC2311", grade: null, credits: 4, term: "Fall 2026", source: "uf", institution: null, status: "in_progress", original_label: null }],
    examCredits: [],
    electiveCredits: [],
    now: new Date(2026, 11, 2),
  } satisfies RecordInput)

const request: PlanRequest = { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: true, locks: [], prefer: [], removed: [] }

function planner(program: string) {
  const { record, leftOut } = student(program)
  const where = (r: PlanRequest) => {
    const built = buildPlan(record, r, { leftOut })
    if ("response" in built) throw new Error("no plan")
    return (code: string) => built.view.terms.find((t) => t.courses.some((c) => c.courseCode === code))?.term
  }
  const option = (r: PlanRequest, code: string, term: string) => {
    const moved = moveOptions(record, r, code, leftOut)
    if ("response" in moved) throw new Error("no options")
    return moved.options.find((o) => o.term === term)!
  }
  return { where, option }
}

/** The request the Plan page saves after a move: the course, and whatever the option keeps with it, pinned there. */
const move = (r: PlanRequest, code: string, term: string, keeps: string[] = []): PlanRequest => ({
  ...r,
  locks: [...r.locks.filter((l) => ![code, ...keeps].includes(l.courseCode)), ...[code, ...keeps].map((courseCode) => ({ courseCode, term }))],
})

// Each move preview plans every term again, so these take a while.
describe("moving a physics lab into the summer its class is in", { timeout: 60_000 }, () => {
  it("leaves the class there when the planner had placed it", () => {
    const { where, option } = planner("ugagl-mcb_bs")
    const before = where(request)
    const summer = before("PHY2048")!
    expect(summer).toMatch(/^Summer/)
    expect(before("PHY2048L")).not.toBe(summer)

    const chosen = option(request, "PHY2048L", summer)
    expect(chosen).toMatchObject({ ok: true, keeps: ["PHY2048"] })
    const after = where(move(request, "PHY2048L", summer, chosen.keeps))
    expect([after("PHY2048"), after("PHY2048L")]).toEqual([summer, summer])
  })

  it("is allowed when the plan already didn't fit and the move adds no problem", () => {
    // A class pinned past its Critical Tracking deadline: the plan doesn't fit before the lab moves.
    const pinned: PlanRequest = { ...request, locks: [{ courseCode: "PHY2048", term: "Summer 2028" }] }
    const { where, option } = planner("ugeng-cps_bscs")
    expect(where(pinned)("PHY2048L")).not.toBe("Summer 2028")

    expect(option(pinned, "PHY2048L", "Summer 2028")).toMatchObject({ ok: true, reason: null })
    expect(where(move(pinned, "PHY2048L", "Summer 2028"))("PHY2048L")).toBe("Summer 2028")
    // A term without the class is allowed too: the lab already sits apart from it, and UF's corequisite
    // is "PHY 2048 or the equivalent", which the engine can't call unmet. Nothing is pinned with it there.
    expect(option(pinned, "PHY2048L", "Summer 2027")).toMatchObject({ ok: true })
    expect(option(pinned, "PHY2048L", "Summer 2027").keeps).toBeUndefined()
  })
})

// moveIssues reads the validator's wording; if that changes, these sentences stop being made.
describe("what a move would break", { timeout: 60_000 }, () => {
  it("shortens the validator's messages", () => {
    const { option } = planner("ugagl-mcb_bs")
    const terms = ["Spring 2027", "Fall 2027", "Spring 2028", "Fall 2028", "Spring 2029", "Fall 2029"]
    const issues = ["MAC2312", "CHM2046", "CHM2210", "PHY2048"].flatMap((code) => terms.flatMap((term) => option(request, code, term)?.issues ?? []))
    // A corequisite with no "or the equivalent" is refused.
    expect(issues).toEqual(expect.arrayContaining([expect.stringMatching(/Corequisite not met: MAC 2312/)]))
    expect(issues).toEqual(expect.arrayContaining([expect.stringMatching(/^Its prerequisites won't be done by then: /)]))
    expect(issues).toEqual(expect.arrayContaining([expect.stringMatching(/later (course needs|courses need) it first/)]))
    expect(issues).toEqual(expect.arrayContaining([expect.stringMatching(/^\d+ credits there, over your 15-credit limit\.$/)]))
    expect(issues.filter((i) => i.includes("Prerequisite not met") || i.includes("-credit cap"))).toEqual([])
  })
})
