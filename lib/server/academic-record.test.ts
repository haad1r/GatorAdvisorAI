import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { createAcademicEngine } from "../engines"
import { loadCatalog } from "../engines/catalog/load"
import { currentTermFor, prepareRecord, toAcademicRecord, type RecordInput } from "./academic-record"

const base: RecordInput = {
  userId: "user_test123",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2024" },
  record: { version: 3, has_florida_aa: true, language_proficiency: null },
  attempts: [
    { id: "a1", course_code: "COP3502C", grade: "A", credits: 4, term: "Fall 2025", source: "uf", institution: null, status: "completed", original_label: null },
    { id: "a2", course_code: "COP3503C", grade: null, credits: "4.0", term: "Fall 2026", source: "uf", institution: null, status: "in_progress", original_label: null },
    { id: "a3", course_code: "ENC1101", grade: null, credits: 3, term: null, source: "transfer", institution: "Santa Fe College", status: "completed", original_label: "ENC1101 at SFC" },
  ],
  examCredits: [{ id: "e1", award_id: "ap-united-states-history-4-5", score: 5, course_codes: ["AMH2010", "AMH2020"], credits: 6 }],
  electiveCredits: [{ id: "l1", label: "SPN 1XXX elective", credits: 3, source: "transfer", institution: "Santa Fe College" }],
  now: new Date(2026, 9, 15),
}

describe("toAcademicRecord", () => {
  it("builds a record the engine's own schema accepts", () => {
    const r = toAcademicRecord(base)
    expect(r.recordVersion).toBe("3")
    expect(r.firstTerm).toEqual({ season: "fall", year: 2024 })
    expect(r.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(r.programs).toEqual([{ programId: "ugeng-cps_bscs" }])
    expect(r.exceptions).toEqual([])
  })

  it("converts course codes, terms and numbers to the engine's forms", () => {
    const [uf, inProgress, transfer] = toAcademicRecord(base).attempts
    expect(uf).toEqual({ attemptId: "a1", courseId: "cop3502c", status: "completed", grade: "A", credits: 4, source: "uf", term: { season: "fall", year: 2025 } })
    expect(inProgress).toEqual({ attemptId: "a2", courseId: "cop3503c", status: "in_progress", credits: 4, source: "uf", term: { season: "fall", year: 2026 } })
    expect(transfer).toEqual({ attemptId: "a3", courseId: "enc1101", status: "completed", credits: 3, source: "transfer", institution: "Santa Fe College", originalCode: "ENC1101 at SFC" })
  })

  it("passes exam and elective credit through", () => {
    const r = toAcademicRecord(base)
    expect(r.examCredits).toEqual([{ examCreditId: "e1", awardId: "ap-united-states-history-4-5", score: 5, courseIds: ["amh2010", "amh2020"], credits: 6 }])
    expect(r.electiveCredits).toEqual([{ entryId: "l1", label: "SPN 1XXX elective", credits: 3, source: "transfer", institution: "Santa Fe College" }])
  })

  it("leaves an unknown fact out instead of saying no", () => {
    expect(toAcademicRecord(base).facts).toEqual({ hasFloridaAA: true })
  })

  it("treats a student who never saved courses as version 0 with nothing known", () => {
    const r = toAcademicRecord({ ...base, record: null, attempts: [], examCredits: [], electiveCredits: [] })
    expect(r.recordVersion).toBe("0")
    expect(r.facts).toEqual({})
    expect(r.attempts).toEqual([])
  })

  it("never puts the Clerk id in the record", () => {
    const r = toAcademicRecord(base)
    expect(JSON.stringify(r)).not.toContain("user_test123")
    expect(r.recordId).toBe(toAcademicRecord(base).recordId)
    expect(r.recordId).not.toBe(toAcademicRecord({ ...base, userId: "user_other" }).recordId)
  })

  it("throws when the rows break the engine's rules", () => {
    const noInstitution = { ...base.attempts[2], institution: null }
    expect(() => toAcademicRecord({ ...base, attempts: [noInstitution] })).toThrow(/institution/)
    expect(() => toAcademicRecord({ ...base, profile: { ...base.profile, entry_term: "2024" } })).toThrow(/not a term/)
  })
})

describe("currentTermFor", () => {
  const term = (season: "spring" | "summer" | "fall", year: number) => ({ season, year })
  // Noon, so the day is the same in Gainesville whatever the machine's zone.
  const at = (y: number, m: number, d: number) => new Date(y, m, d, 12)
  const dates = [
    { term: "Fall 2026", session: "", kind: "classes", label: "Fall classes", starts: "2026-08-20", ends: "2026-12-02" },
    { term: "Spring 2027", session: "", kind: "classes", label: "Spring classes", starts: "2027-01-11", ends: "2027-04-21" },
    { term: "Summer 2027", session: "A", kind: "classes", label: "Summer A classes", starts: "2027-05-10", ends: "2027-06-17" },
    { term: "Summer 2027", session: "B", kind: "classes", label: "Summer B classes", starts: "2027-06-28", ends: "2027-08-06" },
  ]

  it("moves on only when the next term's classes begin", () => {
    expect(currentTermFor(at(2026, 11, 14), dates)).toEqual(term("fall", 2026))
    expect(currentTermFor(at(2027, 0, 5), dates)).toEqual(term("fall", 2026))
    expect(currentTermFor(at(2027, 0, 11), dates)).toEqual(term("spring", 2027))
    expect(currentTermFor(at(2027, 4, 9), dates)).toEqual(term("spring", 2027))
    expect(currentTermFor(at(2027, 4, 10), dates)).toEqual(term("summer", 2027))
  })

  it("goes by the month outside the dates on file", () => {
    expect(currentTermFor(at(2026, 1, 1), [])).toEqual(term("spring", 2026))
    expect(currentTermFor(at(2026, 5, 1), [])).toEqual(term("summer", 2026))
    expect(currentTermFor(at(2026, 10, 1), [])).toEqual(term("fall", 2026))
    expect(currentTermFor(at(2026, 7, 10), dates)).toEqual(term("summer", 2026))
    expect(currentTermFor(at(2027, 8, 1), dates)).toEqual(term("fall", 2027))
  })

  it("reads the scraped calendar by default", () => {
    expect(currentTermFor(at(2027, 0, 8))).toEqual(term("fall", 2026))
    expect(currentTermFor(at(2027, 0, 12))).toEqual(term("spring", 2027))
  })
})

describe("rows the engine's record can't hold (#40)", () => {
  const uf = (id: string, code: string, term: string, status: "completed" | "in_progress", grade: string | null = null) =>
    ({ id, course_code: code, grade, credits: 3, term, source: "uf" as const, institution: null, status, original_label: null })

  it("keeps this term and leaves a registration for next term out, with why", () => {
    const { record, leftOut } = prepareRecord({
      ...base,
      attempts: [uf("a1", "COP3502C", "Fall 2026", "in_progress"), uf("a2", "COP3503C", "Spring 2027", "in_progress")],
    })
    expect(record.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(record.attempts.map((a) => a.attemptId)).toEqual(["a1"])
    expect(leftOut).toEqual([{ attemptId: "a2", courseCode: "COP3503C", term: "Spring 2027", reason: expect.stringMatching(/^Registered for Spring 2027/) }])
  })

  it("leaves a W from this term out while the other classes count", () => {
    const { record, leftOut } = prepareRecord({
      ...base,
      attempts: [uf("a1", "MAC2311", "Fall 2026", "completed", "W"), uf("a2", "PHY2048", "Fall 2026", "in_progress")],
    })
    expect(record.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(record.attempts.map((a) => a.attemptId)).toEqual(["a2"])
    expect(leftOut[0]).toMatchObject({ attemptId: "a1", reason: expect.stringMatching(/Withdrawn this term/) })
  })

  it("keeps a W from an earlier term, since it's part of the history", () => {
    const { record, leftOut } = prepareRecord({
      ...base,
      attempts: [uf("a1", "MAC2311", "Spring 2026", "completed", "W"), uf("a2", "PHY2048", "Fall 2026", "in_progress")],
    })
    expect(record.attempts.map((a) => a.attemptId)).toEqual(["a1", "a2"])
    expect(leftOut).toEqual([])
  })

  it("flags an in-progress row from a term that has ended instead of failing the record", () => {
    const { record, leftOut } = prepareRecord({
      ...base,
      attempts: [uf("a1", "CHM2045", "Spring 2025", "in_progress"), uf("a2", "COP3502C", "Fall 2025", "completed", "A")],
      now: new Date(2026, 1, 10),
    })
    expect(record.currentTerm).toEqual({ season: "spring", year: 2026 })
    expect(record.attempts.map((a) => a.attemptId)).toEqual(["a2"])
    expect(leftOut[0].reason).toMatch(/^Still marked in progress for Spring 2025/)
  })

  it("doesn't let a forgotten in-progress row pull the current term back before the calendar", () => {
    // Spring 2026 never got a grade; by November it's stale, not current.
    const { record, leftOut } = prepareRecord({
      ...base,
      attempts: [uf("a1", "COP3502C", "Fall 2025", "completed", "A"), uf("a2", "COP3503C", "Spring 2026", "in_progress")],
      now: new Date(2026, 10, 30),
    })
    expect(record.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(leftOut).toEqual([expect.objectContaining({ attemptId: "a2", reason: expect.stringMatching(/^Still marked in progress for Spring 2026/) })])
  })

  it("keeps transfer credit dated this term without moving the current term past the student's classes", () => {
    // A new transfer student's AA courses can carry the term UF posted them in.
    const transfer = { ...uf("t1", "ENC1101", "Fall 2026", "completed", "A"), source: "transfer" as const, institution: "Santa Fe College" }
    const { record, leftOut } = prepareRecord({
      ...base,
      attempts: [transfer, uf("a1", "MAC2311", "Fall 2026", "in_progress"), uf("a2", "CHM2045", "Fall 2026", "in_progress")],
      now: new Date(2026, 10, 30),
    })
    expect(record.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(record.attempts.map((a) => a.attemptId)).toEqual(["t1", "a1", "a2"])
    expect(record.attempts[0].term).toBeUndefined()
    expect(leftOut).toEqual([])
  })

  it("doesn't end a term because one of its courses already has a grade, and keeps that course in progress", () => {
    // A first-half (A-term) course graded, or a grade the student entered, while the rest of the term is still running.
    const { record, leftOut, early } = prepareRecord({
      ...base,
      attempts: [uf("a1", "MAC2311", "Fall 2026", "completed", "B"), uf("a2", "PHY2048", "Fall 2026", "in_progress")],
      now: new Date(2026, 10, 30),
    })
    expect(record.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(record.attempts.map((a) => [a.attemptId, a.status, a.grade])).toEqual([
      ["a1", "in_progress", undefined],
      ["a2", "in_progress", undefined],
    ])
    expect(early).toEqual({ a1: "B" })
    expect(leftOut).toEqual([])
  })

  it("keeps a fully graded term current until spring classes begin, then counts every grade", () => {
    const attempts = [uf("a1", "MAC2311", "Fall 2026", "completed", "B"), uf("a2", "PHY2048", "Fall 2026", "completed", "A")]
    const graded = prepareRecord({ ...base, attempts, now: new Date(2026, 11, 14) })
    expect(graded.record.currentTerm).toEqual({ season: "fall", year: 2026 })
    expect(graded.record.attempts.map((a) => a.status)).toEqual(["in_progress", "in_progress"])
    expect(graded.early).toEqual({ a1: "B", a2: "A" })

    const before = prepareRecord({ ...base, attempts, now: new Date(2027, 0, 8, 12) })
    expect(before.record.currentTerm).toEqual({ season: "fall", year: 2026 })

    const ended = prepareRecord({ ...base, attempts, now: new Date(2027, 0, 11, 12) })
    expect(ended.record.currentTerm).toEqual({ season: "spring", year: 2027 })
    expect(ended.record.attempts.map((a) => [a.attemptId, a.status, a.grade])).toEqual([
      ["a1", "completed", "B"],
      ["a2", "completed", "A"],
    ])
    expect(ended.early).toEqual({})
  })

  it("leaves nothing out of an ordinary record", () => {
    expect(prepareRecord(base).leftOut).toEqual([])
  })
})

describe("with Shaun's engine and the real catalog", () => {
  const engine = createAcademicEngine(loadCatalog(join(__dirname, "..", "..", "data")))
  const record = toAcademicRecord({
    ...base,
    attempts: [{ id: "a1", course_code: "MAC2311", grade: "A", credits: 4, term: "Fall 2025", source: "uf", institution: null, status: "completed", original_label: null }],
  })

  it("waives gen ed for a Florida AA", () => {
    const groups = engine.audit(record).programs[0].requirements
    const genEd = groups.filter((g) => /Gen Ed|Quest/.test(g.name))
    expect(genEd.length).toBeGreaterThan(0)
    for (const g of genEd) expect(g.status).toBe("satisfied")
  })

  it("lets a saved course unlock the next one", () => {
    expect(engine.eligibility(record, "MAC2312").status).toBe("eligible")
  })
})
