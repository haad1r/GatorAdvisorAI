import { describe, expect, it } from "vitest"
import { emptyCoursework, mergeImport } from "@/lib/coursework"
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
    expect(first.summary).toEqual({ added: 4, updated: 0, skipped: 0 })
    const again = mergeImport(first.coursework, imported, id)
    expect(again.summary).toEqual({ added: 0, updated: 0, skipped: 4 })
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

  it("keeps a retake in another term", () => {
    const mine = { ...emptyCoursework(), rows: [row("a", "CHM2045", { grade: "E" })] }
    expect(mergeImport(mine, preview([row("i", "CHM2045", { term: "Spring 2026" })]), id).coursework.rows).toHaveLength(2)
  })

  it("fills unknown facts but never overrides an answer", () => {
    const answered = { ...emptyCoursework(), facts: { hasFloridaAA: false, languageProficiency: null } }
    expect(mergeImport(answered, preview([], [], { hasFloridaAA: true }), id).coursework.facts.hasFloridaAA).toBe(false)
    expect(mergeImport(emptyCoursework(), preview([], [], { hasFloridaAA: true }), id).coursework.facts.hasFloridaAA).toBe(true)
  })
})
