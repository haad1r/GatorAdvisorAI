import { describe, expect, it } from "vitest"
import { getEngine } from "./engine"
import { prepareRecord, type RecordInput } from "./academic-record"
import { termCredits, toDegreeAudit, toTrackingView } from "./audit-view"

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
    expect(audit.percentComplete).toBe(Math.min(100, Math.round((counted / required!) * 100)))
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

  it("shows only the overall GPA, the one the engine computes", () => {
    expect(audit.gpa).toEqual([{ kind: "overall", value: 4 }])
  })

  it("links every requirement to its catalog page", () => {
    for (const r of audit.requirements) expect(r.sources[0]?.url).toMatch(/^https:\/\/catalog\.ufl\.edu/)
  })
})

describe("a program whose credit total the catalog doesn't give", () => {
  // This degree states no credit total: the engine says null, and the view must not turn that into 0.
  const unknownId = "ugdcp-sub_bsub_bsub01"
  const unknownInput: RecordInput = { ...input, profile: { ...input.profile, program_id: unknownId }, attempts: [], electiveCredits: [] }
  const prepared = prepareRecord(unknownInput)
  const engineAudit = engine.audit(prepared.record)
  const view = toDegreeAudit(engineAudit, prepared.record, prepared.leftOut, new Date("2026-11-29T12:00:00Z"))

  it("starts from an engine result with unknown totals", () => {
    expect(engineAudit.programs[0].totals.required.credits).toBeNull()
    expect(engineAudit.programs[0].totals.remaining.credits).toBeNull()
  })

  it("keeps the total, the remaining credits and the percentage unknown instead of 0", () => {
    expect(view.credits.required).toBeNull()
    expect(view.credits.remaining).toBeNull()
    expect(view.percentComplete).toBeNull()
    expect(view.unknowns.some((u) => u.requirementId === null && /total credits/.test(u.message))).toBe(true)
  })
})

describe("Gen Ed progress", () => {
  it("counts transfer credit by its UF course's Gen Ed area, with in-progress work apart", () => {
    const math = audit.genEd.areas.find((a) => a.area === "mathematics")!
    expect(math.credits).toBe(5)
    expect(math.courses).toContain("MAC 2311")
    expect(audit.genEd.areas.map((a) => a.area)).toEqual(["composition", "humanities", "mathematics", "biological", "physical", "social", "international"])
    expect(audit.genEd.floridaAA).toBe(true)
    expect(audit.genEd.writingWords).toBeGreaterThan(0)
  })
})

describe("toTrackingView", () => {
  it("uses the four words and says when each milestone is due", () => {
    expect(tracking.milestones.length).toBeGreaterThan(5)
    for (const m of tracking.milestones) {
      expect(["met", "at_risk", "not_met", "upcoming", "unknown"]).toContain(m.status)
      expect(m.deadlineTerm).toMatch(/^(Spring|Summer|Fall) \d{4}$/)
    }
    expect(tracking.milestones[0]).toMatchObject({ semester: 1, deadlineTerm: "Fall 2026" })
  })

  it("shows a milestone that isn't due yet as upcoming, never not met", () => {
    const engineTracking = engine.tracking(record).programs[0]
    const upcoming = engineTracking.milestones.map((m, i) => ({ m, i })).filter(({ m }) => m.status === "upcoming")
    expect(upcoming.length).toBeGreaterThan(0)
    for (const { m, i } of upcoming) {
      expect(tracking.milestones[i]).toMatchObject({ status: "upcoming", semester: m.semester })
      expect(tracking.milestones[i].status).not.toBe("not_met")
    }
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

describe("termCredits", () => {
  const at = (season: "spring" | "summer" | "fall", year: number) => ({ season, year })
  const attempt = (over: Record<string, unknown>) => ({ attemptId: "a", courseId: "mac2311", status: "completed", credits: 3, source: "uf", term: at("fall", 2025), grade: "A", ...over })
  const record = (attempts: Record<string, unknown>[]) => ({ attempts }) as unknown as Parameters<typeof termCredits>[0]

  it("counts passing grades by the engine's rule, per term, oldest first", () => {
    const terms = termCredits(record([
      attempt({ term: at("spring", 2026), credits: 4, grade: "B" }),
      attempt({ credits: 4 }),
      attempt({ grade: "D-" }),
      attempt({ grade: "S", credits: 1 }),
      attempt({ grade: "W" }),
      attempt({ grade: "E" }),
      attempt({ grade: "U", credits: 2 }),
    ]))
    expect(terms).toEqual([
      { term: "Fall 2025", passed: 8, inProgress: 0 },
      { term: "Spring 2026", passed: 4, inProgress: 0 },
    ])
  })

  it("adds in-progress credits and is unknown for an ungraded UF course", () => {
    expect(termCredits(record([attempt({ status: "in_progress", grade: undefined, credits: 4, term: at("fall", 2026) })]))).toEqual([{ term: "Fall 2026", passed: 0, inProgress: 4 }])
    expect(termCredits(record([attempt({}), attempt({ grade: undefined })]))[0].passed).toBeNull()
    expect(termCredits(record([attempt({ term: undefined })]))).toEqual([])
  })

  it("leaves AP, IB, dual enrollment and transfer credit out of the term UF posts it under", () => {
    const posted = [
      attempt({ source: "transfer", grade: undefined }),
      attempt({ source: "transfer", grade: "A", credits: 4 }),
      attempt({ source: "dual_enrollment", grade: "B" }),
    ]
    expect(termCredits(record(posted))).toEqual([])
    expect(termCredits(record([...posted, attempt({ credits: 4 }), attempt({ credits: 2 })]))).toEqual([{ term: "Fall 2025", passed: 6, inProgress: 0 }])
  })
})
