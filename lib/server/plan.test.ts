import { describe, expect, it, vi } from "vitest"
import { prepareRecord, type RecordInput } from "./academic-record"
import type { PlanRequest } from "@/lib/api/types"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
const { buildPlan } = await import("./plan")

const row = (id: string, code: string, term: string, status: "completed" | "in_progress", grade: string | null, credits: number, source: "uf" | "transfer" = "uf") => ({
  id, course_code: code, grade, credits, term, source, institution: source === "uf" ? null : "Santa Fe College", status, original_label: null,
})

/** Transfer work the summer before UF, a current term, and next term's registration including a course no requirement needs. */
const input: RecordInput = {
  userId: "user_test",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026" },
  record: { version: 3, has_florida_aa: false, language_proficiency: null },
  attempts: [
    row("a1", "MAC2311", "Summer 2026", "completed", "B", 4, "transfer"),
    row("a2", "MAC2312", "Summer 2026", "completed", "A", 4, "transfer"),
    row("a7", "SPC2608", "Summer 2026", "completed", "A", 3, "transfer"),
    row("a3", "COP3502C", "Fall 2026", "in_progress", null, 4),
    row("a4", "MAC2313", "Fall 2026", "in_progress", null, 4),
    row("a5", "COP3503C", "Spring 2027", "in_progress", null, 4),
    row("a6", "ACG2021", "Spring 2027", "in_progress", null, 4),
  ],
  examCredits: [],
  electiveCredits: [],
  now: new Date(2026, 10, 30),
}

const { record, leftOut } = prepareRecord(input)
const built = buildPlan(record, { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }, { leftOut })
if ("response" in built) throw new Error("no plan")
const view = built.view

describe("a course the student is registered for but hasn't taken", () => {
  const plan = (over: Partial<PlanRequest>) => {
    const built = buildPlan(record, { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [], ...over }, { leftOut })
    if ("response" in built) throw new Error("no plan")
    return built.view
  }
  const where = (view: ReturnType<typeof plan>, code: string) => view.terms.find((t) => t.courses.some((c) => c.courseCode === code))?.term

  it("can be taken out of the plan, leaving the saved courses alone", () => {
    const view = plan({ removed: ["ACG2021"] })
    expect(where(view, "ACG2021")).toBeUndefined()
    expect(view.breakdown.removedElsewhere).toContain("ACG2021")
  })

  it("can be moved to another term", () => {
    expect(where(plan({ locks: [{ courseCode: "ACG2021", term: "Fall 2027" }] }), "ACG2021")).toBe("Fall 2027")
  })
})

describe("the plan's timeline", () => {
  it("starts at the first UF term, with the current term's courses", () => {
    expect(view.history.map((t) => [t.term, t.status])).toEqual([["Fall 2026", "now"]])
    expect(view.history[0].courses.map((c) => c.courseCode).sort()).toEqual(["COP3502C", "MAC2313"])
    expect(view.history[0].credits).toBe(8)
  })

  it("gives each term its schedule code, and shows a grade picked early beside the class still in progress", () => {
    expect(view.history[0]).toMatchObject({ code: "2268", published: false })
    const early = prepareRecord({ ...input, attempts: input.attempts.map((a) => (a.id === "a3" ? { ...a, status: "completed" as const, grade: "A-" } : a)) })
    const graded = buildPlan(early.record, { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }, { leftOut: early.leftOut, early: early.early })
    if ("response" in graded) throw new Error("no plan")
    const courses = graded.view.history[0].courses
    expect(courses.find((c) => c.courseCode === "COP3502C")?.grade).toBe("A-")
    expect(courses.find((c) => c.courseCode === "MAC2313")?.grade).toBeNull()
    // Still planned around as taken this term, not planned again.
    expect(graded.view.terms.some((t) => t.courses.some((c) => c.courseCode === "COP3502C"))).toBe(false)
  })

  it("sums what came before the first UF term", () => {
    expect(view.earlier).toEqual({ credits: 11, courses: 3 })
  })

  it("counts exam and transfer credit UF posts under the first term with the earlier credit, not in that term", () => {
    const withExams = prepareRecord({
      ...input,
      attempts: [...input.attempts, row("x1", "PSY2012", "Fall 2026", "completed", null, 3, "transfer"), row("x2", "ECO2013", "Fall 2026", "completed", null, 4, "transfer")],
    })
    const built = buildPlan(withExams.record, { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }, { leftOut: withExams.leftOut })
    if ("response" in built) throw new Error("no plan")
    expect(built.view.history[0]).toMatchObject({ term: "Fall 2026", credits: 8 })
    expect(built.view.earlier).toEqual({ credits: 18, courses: 5 })
  })

  it("counts UF work from before the first UF term in the earlier credit, and skips transfer work that earned none", () => {
    const odd = prepareRecord({
      ...input,
      attempts: [
        ...input.attempts,
        row("u1", "PSY2012", "Spring 2026", "completed", "B", 4),
        row("x1", "STA2023", "Summer 2026", "completed", "E", 3, "transfer"),
        row("x2", "AMH2020", "Summer 2026", "in_progress", null, 3, "transfer"),
      ],
    })
    const built = buildPlan(odd.record, { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }, { leftOut: odd.leftOut })
    if ("response" in built) throw new Error("no plan")
    expect(built.view.history[0]).toMatchObject({ term: "Fall 2026", credits: 8 })
    expect(built.view.earlier).toEqual({ credits: 15, courses: 4 })
  })

  it("keeps next term's registrations in that term, even a course no requirement needs", () => {
    const spring = view.terms.find((t) => t.term === "Spring 2027")!
    const acg = spring.courses.find((c) => c.courseCode === "ACG2021")
    const cop = spring.courses.find((c) => c.courseCode === "COP3503C")
    expect(acg).toMatchObject({ registered: true, locked: false, removable: true, blockedBy: [] })
    expect(cop).toMatchObject({ registered: true, locked: false })
    expect(spring.credits).toBeGreaterThanOrEqual(8)
  })
})

describe("credits described in words", () => {
  it("count a public speaking course already taken as the writing or public speaking course, and say to confirm it", () => {
    const foundational = view.terms.flatMap((t) => t.courses).filter((c) => !c.courseCode && /speaking/i.test(c.label))
    expect(foundational).toEqual([])
    expect(view.checks).toContainEqual(expect.objectContaining({ code: "placeholder_filled", message: expect.stringMatching(/^SPC 2608 counts as your "Writing or public speaking course/) }))
  })
})
