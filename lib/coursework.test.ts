import { describe, expect, it } from "vitest"
import type { CourseworkRow } from "@/lib/api/types"
import { NOT_LISTED, SCHOOL_NOTE, confirmAll, emptyCoursework, isUpcomingTerm, withSchool } from "./coursework"

const row = (patch: Partial<CourseworkRow> = {}): CourseworkRow => ({
  id: "r1", courseCode: "ENC1101", grade: "A", credits: 3, term: null, source: "transfer", institution: NOT_LISTED,
  status: "completed", reviewStatus: "needs-review", enteredVia: "import", originalLabel: null, reviewNotes: [SCHOOL_NOTE], ...patch,
})

describe("withSchool", () => {
  it("confirms a row whose only doubt was the school", () => {
    expect(withSchool(row(), "Pasco-Hernando State College")).toMatchObject({ institution: "Pasco-Hernando State College", reviewStatus: "confirmed", reviewNotes: [] })
  })
  it("keeps other doubts, and doesn't count \"not listed\" as a school", () => {
    expect(withSchool(row({ reviewNotes: [SCHOOL_NOTE, "Other"] }), "PHSC")).toMatchObject({ reviewStatus: "needs-review", reviewNotes: ["Other"] })
    expect(withSchool(row(), NOT_LISTED).reviewStatus).toBe("needs-review")
  })
})

describe("confirmAll", () => {
  it("marks every list as checked", () => {
    const c = confirmAll({
      ...emptyCoursework(),
      rows: [row()],
      electiveCredits: [{ id: "e", label: "CGS L000", credits: 3, source: "transfer", institution: null, reviewStatus: "needs-review", enteredVia: "import" }],
    })
    expect([...c.rows, ...c.electiveCredits].map((r) => r.reviewStatus)).toEqual(["confirmed", "confirmed"])
    expect(c.rows[0].reviewNotes).toBeUndefined()
  })
})

describe("isUpcomingTerm", () => {
  it("is a term after the calendar's current one", () => {
    expect(isUpcomingTerm("Spring 2027", "2026-11-30")).toBe(true)
    expect(isUpcomingTerm("Fall 2026", "2026-11-30")).toBe(false)
    expect(isUpcomingTerm("Summer 2026", "2026-11-30")).toBe(false)
    expect(isUpcomingTerm("Spring 2027", "2027-01-12")).toBe(false)
    expect(isUpcomingTerm("Summer 2027", "2027-04-30")).toBe(true)
    expect(isUpcomingTerm("not a term", "2026-11-30")).toBe(false)
  })
})
