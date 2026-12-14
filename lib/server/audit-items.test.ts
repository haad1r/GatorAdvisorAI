import { describe, expect, it } from "vitest"
import { auditItems } from "./audit-items"
import type { StudentAudit } from "@/lib/engines/schemas/student"
import type { LeftOut } from "./academic-record"
import type { TrackingProgram } from "@/lib/api/types"

const unknown = (requirementKey: string, name: string, code: string, message: string, courseIds?: string[], programId = "p1") => ({
  programId,
  requirementKey,
  name,
  reasons: [{ code, message, ...(courseIds && { courseIds }) }],
})
const program = (programId: string, programName: string, over: Record<string, unknown> = {}) => ({
  programId,
  programName,
  caveats: [],
  totals: { required: { credits: 120 }, remaining: { credits: 60 } },
  ...over,
})
const audit = (programs: object[], unknowns: object[] = []) => ({ programs, unknowns }) as unknown as StudentAudit
const waiver = "The record doesn't say whether the student has a Florida AA degree, which would waive this requirement."
const left = (courseCode: string, reason: string): LeftOut => ({ attemptId: courseCode, courseCode, term: "Spring 2026", reason })

describe("auditItems", () => {
  it("turns a missing answer into one fix, however many requirements it waives", () => {
    const items = auditItems(audit([program("p1", "Computer Science")], [unknown("a", "Humanities", "missing_input", waiver), unknown("b", "Social", "missing_input", waiver)]), [], [])
    expect(items).toEqual([expect.objectContaining({ kind: "fix", title: "Do you have a Florida AA degree?", requirementId: null, action: { label: "Answer it", href: "/import#import-facts" } })])
  })

  it("names the course in a missing grade or unknown course", () => {
    const items = auditItems(
      audit([program("p1", "Computer Science")], [unknown("a", "Core", "missing_grade", "No grade on record.", ["mac2312"]), unknown("b", "Core", "unknown_course", "Not in the catalog.", ["xyz1234"])]),
      [],
      []
    )
    expect(items.map((i) => [i.kind, i.title, i.action?.href])).toEqual([
      ["fix", "MAC 2312 has no grade", "/import#import-courses"],
      ["fix", "XYZ 1234 isn't in UF's catalog", "/import#import-courses"],
    ])
  })

  it("leaves progress reasons to the requirement rows and warns about rules it can't check", () => {
    const items = auditItems(
      audit([program("p1", "Computer Science")], [unknown("a", "Electives", "requirements_remaining", "0 of 3 credits."), unknown("b", "Electives", "rule_not_modeled", "Described in prose.")]),
      [],
      []
    )
    expect(items).toEqual([expect.objectContaining({ kind: "warning", title: "Ask your advisor: Electives", action: null })])
  })

  it("keeps a caveat shared by two programs once", () => {
    const caveats = [{ code: "grade_minimums_not_checked", message: "Minimum grades aren't in the data." }]
    const items = auditItems(audit([program("p1", "Computer Science", { caveats }), program("p2", "Statistics", { caveats })]), [], [])
    expect(items).toEqual([expect.objectContaining({ title: "Minimum course grades aren't checked", programId: null })])
  })

  it("asks to fix stale and misdated rows, and skips a later registration", () => {
    const items = auditItems(
      audit([program("p1", "Computer Science")]),
      [
        left("COP3503C", "Still marked in progress for Spring 2026, which has ended. Add its grade."),
        left("MAC2313", "Dated Spring 2027, which hasn't finished yet. Check its term."),
        left("ENC1101", "Withdrawn this term (W), so it earns no credit and doesn't count in the GPA."),
        left("COP3530", "Registered for Spring 2027. It counts once that term starts."),
      ],
      []
    )
    expect(items.map((i) => [i.kind, i.title])).toEqual([
      ["fix", "COP 3503C still shows in progress"],
      ["fix", "MAC 2313: check its term"],
      ["warning", "ENC 1101 withdrawn: no credit"],
    ])
  })

  it("makes a missed milestone a fix and an at-risk one a note", () => {
    const milestone = (status: "not_met" | "at_risk" | "upcoming") => ({ id: status, semester: 3, description: `Complete ${status}`, deadlineTerm: "Fall 2026", status, reason: "Why.", sources: [] })
    const tracking: TrackingProgram[] = [{ programId: "p1", programName: "CS", nextDeadline: null, milestones: [milestone("not_met"), milestone("at_risk"), milestone("upcoming")] }]
    const items = auditItems(audit([program("p1", "Computer Science")]), [], tracking)
    expect(items.map((i) => [i.kind, i.title])).toEqual([
      ["fix", "Critical Tracking: Complete not_met"],
      ["warning", "Due Fall 2026: Complete at_risk"],
    ])
  })

  it("keeps an unknown milestone listed, and doesn't let advisor notes be dismissed", () => {
    const milestone = { id: "m1", semester: 3, description: "Complete MAC 2312", deadlineTerm: "Fall 2026", status: "unknown" as const, reason: "No grade to check.", sources: [] }
    const tracking: TrackingProgram[] = [{ programId: "p1", programName: "CS", nextDeadline: null, milestones: [milestone] }]
    const items = auditItems(audit([program("p1", "Computer Science")], [unknown("a", "Core", "rule_not_modeled", "Prose.")]), [], tracking)
    expect(items.map((i) => [i.title, i.kind, i.stays])).toEqual(expect.arrayContaining([["Couldn't check: Complete MAC 2312", "warning", true], ["Ask your advisor: Core", "warning", true]]))
  })

  it("orders fixes first and gives each item a stable key short enough to save", () => {
    const run = () =>
      auditItems(
        audit([program("p1", "Computer Science")], [unknown("x".repeat(300), "Electives", "rule_not_modeled", "Prose."), unknown("a", "Core", "missing_grade", "No grade.")]),
        [],
        []
      )
    expect(run().map((i) => i.kind)).toEqual(["fix", "warning"])
    expect(run().map((i) => i.key)).toEqual(run().map((i) => i.key))
    for (const item of run()) {
      expect(item.key.length).toBeLessThanOrEqual(200)
      expect(item.title.length).toBeLessThanOrEqual(60)
    }
  })
})
