import { describe, expect, it } from "vitest"
import { emptyCoursework, mergeImport, NOT_LISTED } from "@/lib/coursework"
import { EXAM } from "@/lib/transcript/common"
import type { CourseworkRow, ElectiveCreditRow, ImportPreview } from "@/lib/api/types"

const row = (id: string, courseCode: string, over: Partial<CourseworkRow> = {}): CourseworkRow => ({
  id, courseCode, grade: "A", credits: 3, term: "Fall 2025", source: "uf", institution: null, status: "completed",
  reviewStatus: "needs-review", enteredVia: "import", originalLabel: null, ...over,
})
const elective = (id: string): ElectiveCreditRow => ({ id, label: "PSY L000", credits: 3, source: "transfer", institution: null, reviewStatus: "needs-review", enteredVia: "import" })
const preview = (rows: CourseworkRow[], electiveCredits: ElectiveCreditRow[] = [], facts = {}): ImportPreview => ({ document: "degree_audit", rows, electiveCredits, facts, warnings: [] })
let n = 0
const id = () => `new-${++n}`

describe("mergeImport", () => {
  const imported = preview([row("import-1", "CHM2045"), row("import-2", "MAC2311")], [elective("e1"), elective("e2")])

  it("doesn't count anything twice when the same file is uploaded again", () => {
    const first = mergeImport(emptyCoursework(), imported, id)
    expect(first.summary).toEqual({ added: 4, updated: 0, skipped: 0, missing: 0 })
    const again = mergeImport(first.coursework, imported, id)
    expect(again.summary).toEqual({ added: 0, updated: 0, skipped: 4, missing: 0 })
    expect(again.coursework).toEqual(first.coursework)
  })

  it("keeps the student's version of a listed course", () => {
    const mine = { ...emptyCoursework(), rows: [row("a", "CHM2045", { grade: "B", reviewStatus: "confirmed" })] }
    const out = mergeImport(mine, preview([row("i", "CHM2045", { grade: "A" })]), id)
    expect(out.coursework.rows).toEqual(mine.rows)
  })

  it("replaces in progress with the result, keeping the row's id", () => {
    const mine = { ...emptyCoursework(), rows: [row("a", "CHM2045", { status: "in_progress", grade: null })] }
    const out = mergeImport(mine, preview([row("i", "CHM2045", { grade: "A-" })]), id)
    expect(out.summary.updated).toBe(1)
    expect(out.coursework.rows).toMatchObject([{ id: "a", status: "completed", grade: "A-" }])
  })

  it("fills in the school the audit left out when the transcript names it, and never overrides the student's", () => {
    const fromAudit = { ...emptyCoursework(), rows: [row("a", "BSC2010", { source: "transfer", grade: null, institution: NOT_LISTED, reviewNotes: ["The audit shows P"] })] }
    const transcript = preview([row("i", "BSC2010", { source: "transfer", grade: null, institution: EXAM, reviewStatus: "confirmed" })])
    const out = mergeImport(fromAudit, transcript, id)
    expect(out.summary.updated).toBe(1)
    expect(out.coursework.rows).toMatchObject([{ id: "a", institution: EXAM, reviewStatus: "confirmed" }])
    const mine = { ...emptyCoursework(), rows: [row("a", "BSC2010", { source: "transfer", institution: "Santa Fe College" })] }
    expect(mergeImport(mine, transcript, id).coursework.rows[0].institution).toBe("Santa Fe College")
  })

  it("keeps the student's own review status and notes when the school was left out of the audit", () => {
    const transcript = preview([row("i", "BSC2010", { source: "transfer", grade: null, institution: EXAM, reviewStatus: "confirmed" })])
    const mine = { ...emptyCoursework(), rows: [row("a", "BSC2010", { source: "transfer", grade: null, institution: NOT_LISTED, reviewStatus: "confirmed", reviewNotes: ["Checked with my advisor"] })] }
    expect(mergeImport(mine, transcript, id).coursework.rows[0]).toMatchObject({ institution: EXAM, reviewStatus: "confirmed", reviewNotes: ["Checked with my advisor"] })
  })

  it("keeps a retake in another term", () => {
    const mine = { ...emptyCoursework(), rows: [row("a", "CHM2045", { grade: "E" })] }
    expect(mergeImport(mine, preview([row("i", "CHM2045", { term: "Spring 2026" })]), id).coursework.rows).toHaveLength(2)
  })

  it("flags a course in progress that the document leaves out of a term it covers, without removing it", () => {
    const mine = { ...emptyCoursework(), rows: [row("a", "CHM2045", { status: "in_progress", grade: null }), row("b", "PHY2048", { status: "in_progress", grade: null, term: "Spring 2026" })] }
    const out = mergeImport(mine, preview([row("i", "MAC2311", { status: "in_progress", grade: null })]), id)
    expect(out.summary.missing).toBe(1)
    expect(out.coursework.rows[0]).toMatchObject({ id: "a", reviewStatus: "needs-review", reviewNotes: ["It isn't on the document you uploaded. Remove it if you dropped it."] })
    // The document lists nothing for Spring 2026, so it says nothing about PHY 2048.
    expect(out.coursework.rows[1]).toEqual(mine.rows[1])
    expect(mergeImport(out.coursework, preview([row("i", "MAC2311", { status: "in_progress", grade: null })]), id).coursework.rows[0].reviewNotes).toHaveLength(1)
  })

  it("fills unknown facts but never overrides an answer", () => {
    const answered = { ...emptyCoursework(), facts: { hasFloridaAA: false, languageProficiency: null } }
    expect(mergeImport(answered, preview([], [], { hasFloridaAA: true }), id).coursework.facts.hasFloridaAA).toBe(false)
    expect(mergeImport(emptyCoursework(), preview([], [], { hasFloridaAA: true }), id).coursework.facts.hasFloridaAA).toBe(true)
  })
})
