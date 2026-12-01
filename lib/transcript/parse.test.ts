import { describe, expect, it } from "vitest"
import { validateCoursework } from "@/lib/coursework"
import { parseDocument, UnreadableDocument } from "@/lib/transcript"

/* Invented students and grades, laid out like the real documents. */

const header = [["1/5/27, 9:00 AM", "Degree Audit - one.uf"]]
const footer = [["https://one.uf.edu/degreeaudit/", "1/2"]]
const LIST = ["The following courses were used to satisfy this requirement:"]
const block = (course: string, credits: string, term: string, grade: string, status: string) => [
  ["Course"], [course], ["Credits"], [credits], ["Term"], [term],
  ...(grade === "IP" ? [["Grade"], ["IP"], ["Status", "IP"]] : [["Grade"], [grade], ["Status"]]),
  [status],
]
const audit = [
  ...header,
  ["Degree Audit"],
  LIST,
  ...block("STA 2023 - Intro Statistics", "3", "Sum 2026", "B+", "Transfer Credit"),
  ...block("CHM 2045 - General Chemistry", "3", "Fall 2026", "A", "Completed at UF"),
  ...footer,
  LIST,
  // The same course again under another requirement, split by a page break.
  ["Course"], ["STA 2023 - Intro Statistics"], ["Credits"], ["3"], ["Term"], ["Sum 2026", "Guide"],
  ...footer,
  ...header,
  ["Grade"], ["B+"], ["Status"], ["Transfer Credit"],
  ...block("PSY L000 - Transfer PSY Course", "3", "Sum 2026", "A", "Transfer Credit"),
  ...block("PSY L000 - Transfer PSY Course", "3", "Sum 2026", "A", "Transfer Credit"),
  ...block("MAC 2312 - Analyt Geom and Calc 2", "4", "Spr 2027", "IP", "In Progress"),
  ["Requirement Met Via Articulated Associate of Arts"],
]

describe("degree audit", () => {
  const preview = parseDocument("degree_audit", audit)

  it("reads each course once, even when it repeats and spans pages", () => {
    expect(preview.rows.map((r) => r.courseCode)).toEqual(["STA2023", "CHM2045", "MAC2312"])
    expect(preview.rows[0]).toMatchObject({ grade: "B+", credits: 3, term: "Summer 2026", source: "transfer", institution: "Not listed on the degree audit", status: "completed", reviewStatus: "confirmed", enteredVia: "import" })
    expect(preview.warnings.join(" ")).toMatch(/doesn't name the school/)
    expect(preview.rows[1]).toMatchObject({ source: "uf", institution: null })
    expect(preview.rows[2]).toMatchObject({ status: "in_progress", grade: null, term: "Spring 2027", source: "uf" })
  })

  it("keeps two identical credits that one requirement lists twice, as elective credit", () => {
    expect(preview.electiveCredits).toHaveLength(2)
    expect(preview.electiveCredits[0]).toMatchObject({ label: "PSY L000 - Transfer PSY Course", credits: 3, source: "transfer" })
  })

  it("reads the AA fact only when the audit states it", () => {
    expect(preview.facts).toEqual({ hasFloridaAA: true })
    expect(parseDocument("degree_audit", audit.slice(0, -1)).facts).toEqual({})
  })

  it("flags a status it doesn't know instead of guessing quietly", () => {
    const odd = parseDocument("degree_audit", [["Degree Audit"], LIST, ...block("BSC 2010 - Biology 1", "3", "Sum 2026", "A", "Advanced Placement")])
    expect(odd.rows[0]).toMatchObject({ source: "transfer", reviewStatus: "needs-review" })
    expect(odd.warnings.join(" ")).toMatch(/BSC 2010 \(“Advanced Placement”\)/)
  })

  it("produces rows the save accepts", () => {
    expect(validateCoursework({ version: 0, rows: preview.rows, examCredits: [], electiveCredits: preview.electiveCredits, facts: { hasFloridaAA: true, languageProficiency: null } })).toEqual({})
  })
})

/* The same audit printed wide: one header row per list, a row of values per course, the status underneath. */
const HEADER = ["Course", "Credits", "Term", "Grade", "Status"]
const wide = [
  ...header,
  ["Degree Audit"],
  LIST,
  HEADER,
  ["MAC 2311 - Analyt Geom and Calc 1", "4", "Fall 2025", "P"],
  ["Exam or Test"],
  ["COP 3502C - Prog Fundamentals 1", "4", "Fall 2025", "A"],
  ["Completed at UF"],
  LIST,
  HEADER,
  ["COP 3502C - Prog Fundamentals 1", "4", "Fall 2025", "A"],
  ["Completed at UF", "Guide"],
  // "IP" can print just above its row instead of in it.
  ["IP"],
  ["COP 3530 - Data Struc/Algorithms", "3", "Fall 2026"],
  ["In Progress"],
  ["CIS L000 - Transfer CIS Course", "3", "Fall 2025", "P"],
  ["Transfer Credit"],
  ...footer,
]

describe("degree audit printed wide", () => {
  const preview = parseDocument("degree_audit", wide)

  it("reads each row once", () => {
    expect(preview.rows.map((r) => r.courseCode)).toEqual(["MAC2311", "COP3502C", "COP3530"])
    expect(preview.rows[1]).toMatchObject({ grade: "A", credits: 4, term: "Fall 2025", source: "uf", status: "completed", reviewStatus: "confirmed" })
    expect(preview.rows[2]).toMatchObject({ status: "in_progress", grade: null, term: "Fall 2026", source: "uf" })
    expect(preview.electiveCredits).toMatchObject([{ label: "CIS L000 - Transfer CIS Course", credits: 3 }])
  })

  it("saves exam credit for the UF course with no grade, and says why a prerequisite may stay unconfirmed", () => {
    expect(preview.rows[0]).toMatchObject({ source: "transfer", institution: "Credit by exam", grade: null, reviewStatus: "needs-review" })
    expect(preview.rows[0].reviewNotes).toEqual([expect.stringMatching(/^Credit by exam .* minimum grade/)])
    expect(preview.warnings.join(" ")).toMatch(/Exam or Test/)
    expect(preview.warnings.join(" ")).not.toMatch(/doesn't name the school/)
  })

  it("produces rows the save accepts", () => {
    expect(validateCoursework({ version: 0, rows: preview.rows, examCredits: [], electiveCredits: preview.electiveCredits, facts: { hasFloridaAA: null, languageProficiency: null } })).toEqual({})
  })

  it("saves exam credit with no UF course number as exam elective credit", () => {
    const exam = parseDocument("degree_audit", [["Degree Audit"], LIST, HEADER, ["WOH L000 - Transfer WOH Course", "3", "Fall 2025", "P"], ["Exam or Test"]])
    expect(exam.electiveCredits).toMatchObject([{ source: "exam", institution: null, reviewStatus: "confirmed" }])
  })

  it("finds the term by its shape when a row has none", () => {
    const noTerm = parseDocument("degree_audit", [["Degree Audit"], LIST, HEADER, ["ENC 1101 - Expos & Argum Writing", "3", "A"], ["Transfer Credit"]])
    expect(noTerm.rows[0]).toMatchObject({ term: null, grade: "A", status: "completed" })
  })
})

describe("degree audit course history", () => {
  const HISTORY_HEADER = ["Term", "Course", "Course Title", "Credits", "Grade", "Requirement Designation"]
  const withHistory = parseDocument("degree_audit", [
    ["Degree Audit"], LIST, HEADER,
    ["MAC 2311 - Analyt Geom and Calc 1", "4", "Spr 2026", "C", "Completed at UF"],
    ["Course History"], HISTORY_HEADER,
    // A failed first attempt no requirement uses, with its number wrapped onto the next line.
    ["Fall 2025", "MAC", "Analyt Geom and Calc 1", "4", "E", "Math Requirement"], ["2311"],
    ["Spr 2026", "MAC 2311", "Analyt Geom and Calc 1", "4", "C", "Math Requirement"],
    ["Spr 2026", "MAC 2311", "Analyt Geom and Calc 1", "4", "C", "Math Requirement"],
    ["Repeat Code:", "R – Repeated Course (count in GPA but"], ["no credit awarded)"],
    ["Fall 2026", "COP 3530", "Data Struc/Algorithms", "3", "Math Requirement"],
  ])

  it("adds attempts only the history lists, and flags them", () => {
    expect(withHistory.rows.map((r) => [r.courseCode, r.term, r.grade, r.status])).toEqual([
      ["MAC2311", "Spring 2026", "C", "completed"],
      ["MAC2311", "Fall 2025", "E", "completed"],
      ["COP3530", "Fall 2026", null, "in_progress"],
    ])
    expect(withHistory.rows[0].reviewStatus).toBe("confirmed")
    expect(withHistory.rows[1]).toMatchObject({ source: "uf", reviewStatus: "needs-review", reviewNotes: [expect.stringMatching(/only in the audit's course history/)] })
  })
})

describe("degree audit with a block missing its status", () => {
  it("doesn't take the next block's label as the status", () => {
    const broken = parseDocument("degree_audit", [
      ["Degree Audit"], LIST,
      ["Course"], ["MAC 2311 - Analyt Geom and Calc 1"], ["Credits"], ["4"], ["Term"], ["Fall 2025"], ["Grade"], ["A"], ["Status"],
      ...block("COP 3502C - Prog Fundamentals 1", "4", "Fall 2025", "A", "Completed at UF"),
    ])
    expect(broken.rows[0]).toMatchObject({ courseCode: "MAC2311", reviewStatus: "needs-review", reviewNotes: ["The audit shows no status for it, so it's marked as transfer credit."] })
    expect(broken.rows[1]).toMatchObject({ courseCode: "COP3502C", source: "uf", reviewStatus: "confirmed" })
  })
})

const transcript = [
  ["Transcript Report"],
  ["Name:", "Sample Student"],
  ["Sum 2026", "University of Florida", "Undergraduate"],
  ["Enrolled Coursework"],
  ["STA 3032", "Engineer Statistics", "B", "3.00", "3.00", "3.00"],
  ["Fall 2026", "University of Florida", "Undergraduate"],
  ["CHM 2046", "General Chemistry 2", "3.00"],
  ["UF Earned Hours:", "3.00", "Transfer Hours:", "30.00"],
  ["End of Florida Shine Academic Records"],
]

describe("transcript", () => {
  const preview = parseDocument("transcript", transcript)

  it("reads graded and current courses", () => {
    expect(preview.rows).toMatchObject([
      { courseCode: "STA3032", grade: "B", credits: 3, term: "Summer 2026", source: "uf", status: "completed" },
      { courseCode: "CHM2046", grade: null, credits: 3, term: "Fall 2026", status: "in_progress" },
    ])
  })

  it("says what the transcript leaves out", () => {
    expect(preview.warnings[0]).toMatch(/30 transfer hours/)
    expect(preview.warnings.join(" ")).toMatch(/AP, IB/)
    expect(preview.facts).toEqual({})
  })

  it("never carries personal details", () => {
    expect(JSON.stringify(preview)).not.toContain("Sample Student")
  })

  it("joins a title printed in pieces instead of reading its second half as a grade", () => {
    const split = parseDocument("transcript", [["Transcript Report"], ["Fall 2026", "University of Florida"], ["MAC 2311", "Analytic Geometry and", "Calculus 1", "4.00"]])
    expect(split.rows[0]).toMatchObject({ courseCode: "MAC2311", status: "in_progress", grade: null, originalLabel: "MAC 2311 - Analytic Geometry and Calculus 1" })
    const graded = parseDocument("transcript", [["Transcript Report"], ["Fall 2025", "University of Florida"], ["MAC 2311", "Analytic Geometry and", "Calculus 1", "B+", "4.00", "4.00", "4.00"]])
    expect(graded.rows[0]).toMatchObject({ status: "completed", grade: "B+", reviewStatus: "confirmed" })
  })

  it("reads the grade before a notation such as R for a repeat", () => {
    const repeat = parseDocument("transcript", [["Transcript Report"], ["Fall 2025", "University of Florida"], ["MAC 2311", "Analyt Geom and Calc 1", "E", "R", "4.00", "0.00", "4.00"]])
    expect(repeat.rows[0]).toMatchObject({ grade: "E", status: "completed", reviewStatus: "confirmed", originalLabel: "MAC 2311 - Analyt Geom and Calc 1" })
  })

  it("decides in progress by the hours shown, not by a short last word in the title", () => {
    const now = parseDocument("transcript", [["Transcript Report"], ["Fall 2026", "University of Florida"], ["AMH 2020", "History of the", "US", "3.00"]])
    expect(now.rows[0]).toMatchObject({ status: "in_progress", grade: null, originalLabel: "AMH 2020 - History of the US" })
  })

  it("keeps a finished transfer course with no grade as finished, and says so", () => {
    const none = parseDocument("transcript", [["Transcript Report"], ["Fall 2025", "Santa Fe College"], ["ENC 1101", "Composition", "3.00", "3.00", "3.00"]])
    expect(none.rows[0]).toMatchObject({ status: "completed", grade: null, reviewStatus: "needs-review", reviewNotes: ["The transcript shows no grade."] })
  })

  it("flags a grade UF doesn't use instead of saving it quietly", () => {
    const pass = parseDocument("transcript", [["Transcript Report"], ["Fall 2025", "Santa Fe College"], ["ENC 1101", "Composition", "P", "3.00", "3.00", "3.00"]])
    expect(pass.rows[0]).toMatchObject({ status: "completed", grade: null, reviewStatus: "needs-review", reviewNotes: ["The transcript shows “P” where the grade goes."] })
  })

  it("marks another school's courses as transfer", () => {
    const other = parseDocument("transcript", [["Transcript Report"], ["Fall 2025", "Santa Fe College"], ["ENC 1101", "Composition", "A", "3.00", "3.00", "3.00"]])
    expect(other.rows[0]).toMatchObject({ source: "transfer", institution: "Santa Fe College" })
  })
})

describe("parseDocument", () => {
  it("says when the other document was uploaded", () => {
    expect(() => parseDocument("transcript", audit)).toThrow(/looks like a degree audit/)
  })

  it("rejects files with nothing to read", () => {
    expect(() => parseDocument("degree_audit", [["A grocery list"]])).toThrow(UnreadableDocument)
    expect(() => parseDocument("degree_audit", [["Degree Audit"]])).toThrow(/couldn't find any courses/)
  })
})
