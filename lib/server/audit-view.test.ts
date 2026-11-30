import { describe, expect, it } from "vitest"
import { getEngine } from "./engine"
import { prepareRecord, type RecordInput } from "./academic-record"
import { toDegreeAudit, toTrackingView } from "./audit-view"

const input: RecordInput = {
  userId: "user_test",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Summer 2026" },
  record: { version: 4, has_florida_aa: true, language_proficiency: null },
  attempts: [
    { id: "a1", course_code: "MAC2311", grade: "B", credits: 5, term: "Summer 2026", source: "transfer", institution: "Santa Fe College", status: "completed", original_label: null },
    { id: "a2", course_code: "COP3502C", grade: null, credits: 4, term: "Fall 2026", source: "uf", institution: null, status: "in_progress", original_label: null },
    { id: "a3", course_code: "ENC3246", grade: "A", credits: 3, term: "Summer 2026", source: "uf", institution: null, status: "completed", original_label: null },
    { id: "a4", course_code: "COP3503C", grade: null, credits: 4, term: "Spring 2027", source: "uf", institution: null, status: "in_progress", original_label: null },
  ],
  examCredits: [],
  electiveCredits: [{ id: "l1", label: "CGS L000", credits: 3, source: "transfer", institution: "Santa Fe College" }],
  now: new Date(2026, 10, 29),
}

const engine = getEngine()
const { record, leftOut } = prepareRecord(input)
const audit = toDegreeAudit(engine.audit(record), record, leftOut, new Date("2026-11-29T12:00:00Z"))
const tracking = toTrackingView(engine.tracking(record), "ugeng-cps_bscs")

describe("toDegreeAudit", () => {
  it("copies the engine's totals and never invents them", () => {
    expect(audit.program).toEqual({ id: "ugeng-cps_bscs", name: "Computer Science", catalogYear: "2026-2027" })
    expect(audit.recordVersion).toBe(4)
    expect(audit.credits.earned).toBe(11)
    expect(audit.credits.inProgress).toBe(4)
    expect(audit.credits.required).toBeGreaterThan(100)
    expect(audit.percentComplete).toBeGreaterThanOrEqual(0)
    expect(audit.percentComplete).toBeLessThanOrEqual(100)
  })

  it("says how many earned credits a requirement uses, so the numbers agree with the percentage", () => {
    const { counted, countedInProgress, notCounted, earned, required } = audit.credits
    expect(counted).toBeGreaterThanOrEqual(0)
    expect(countedInProgress).toBeGreaterThanOrEqual(0)
    expect(audit.percentComplete).toBe(Math.min(100, Math.round((counted / required) * 100)))
    expect(notCounted).toBe(Math.max(0, earned - counted))
  })

  it("uses the screen's status words and categories", () => {
    const statuses = new Set(audit.requirements.map((r) => r.status))
    for (const s of statuses) expect(["met", "in_progress", "not_met", "unknown"]).toContain(s)
    expect(audit.requirements.find((r) => r.id === "gened-humanities")).toMatchObject({ category: "gen_ed", status: "met" })
    expect(audit.requirements.find((r) => r.id === "computing-core")?.counted).toContainEqual(
      expect.objectContaining({ courseCode: "COP3502C", inProgress: true, grade: null, term: "Fall 2026", source: "uf" })
    )
  })

  it("lists what it couldn't decide, including the left-out registration, with reasons", () => {
    expect(audit.unknowns.some((u) => u.requirementId === "interdisciplinary-electives")).toBe(true)
    expect(audit.unknowns).toContainEqual({ requirementId: null, message: expect.stringMatching(/^COP 3503C \(Spring 2027\): Registered for Spring 2027/) })
    for (const u of audit.unknowns) expect(u.message.length).toBeGreaterThan(0)
  })

  it("labels GPAs and leaves unknown ones without a value", () => {
    expect(audit.gpa.find((g) => g.kind === "overall")?.value).toBe(4)
    const upper = audit.gpa.find((g) => g.kind === "upper_division")!
    expect(upper.value).toBeNull()
    expect(upper.note).toBeTruthy()
  })

  it("links every requirement to its catalog page", () => {
    for (const r of audit.requirements) expect(r.sources[0]?.url).toMatch(/^https:\/\/catalog\.ufl\.edu/)
  })
})

describe("toTrackingView", () => {
  it("uses the four words and says when each milestone is due", () => {
    expect(tracking.milestones.length).toBeGreaterThan(5)
    for (const m of tracking.milestones) {
      expect(["met", "at_risk", "not_met", "unknown"]).toContain(m.status)
      expect(m.deadlineTerm).toMatch(/^(Spring|Summer|Fall) \d{4}$/)
    }
    expect(tracking.milestones[0]).toMatchObject({ semester: 1, deadlineTerm: "Fall 2026" })
  })

  it("keeps the critical-tracking GPA unknown, not met", () => {
    const ctGpa = tracking.milestones.find((m) => m.semester === 1 && /2\.5 GPA/.test(m.description))!
    expect(ctGpa.status).toBe("unknown")
    expect(ctGpa.reason).toBeTruthy()
  })

  it("points the next deadline at an open milestone", () => {
    expect(tracking.nextDeadline).not.toBeNull()
    expect(tracking.nextDeadline!.status).not.toBe("met")
  })

  it("is empty for a program with no tracking", () => {
    expect(toTrackingView({ ...engine.tracking(record), programs: [] }, "ugeng-cps_bscs")).toEqual({ milestones: [], nextDeadline: null })
  })
})
