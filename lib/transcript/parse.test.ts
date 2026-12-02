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
const HISTORY_HEADER = ["Term", "Course", "Course Title", "Credits", "Grade", "Requirement Designation"]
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

  it("adds attempts only the history lists, as it states them", () => {
    expect(withHistory.rows.map((r) => [r.courseCode, r.term, r.grade, r.status])).toEqual([
      ["MAC2311", "Spring 2026", "C", "completed"],
      ["MAC2311", "Fall 2025", "E", "completed"],
      ["COP3530", "Fall 2026", null, "in_progress"],
    ])
    expect(withHistory.rows[0].reviewStatus).toBe("confirmed")
    expect(withHistory.rows[1]).toMatchObject({ source: "uf", reviewStatus: "confirmed" })
  })
})

describe("degree audit whose requirements list options, with exam credit in the course history", () => {
  // An invented student: AP and IB credit posted to the first UF term, some of it duplicated.
  const audit = parseDocument("degree_audit", [
    ["Degree Audit"], LIST, HEADER,
    ["ENC 1101 - Expos and Argu Writing", "3", "Fall 2025", "P", "Exam or Test"],
    ["Course History"], HISTORY_HEADER,
    ["Fall 2025", "BSC 2010", "Integra Princ Biol 1", "3", "P"],
    ["Fall 2025", "CHM", "Chem for Liberal Arts", "3", "P"], ["1020"],
    ["Repeat Code:", "N – No Credit Awarded (also"], ["does not count in GPA)"],
    ["Fall 2025", "ENC 1101", "Expos and Argu", "3", "P", "Writing Requirement 6000"],
    ["Fall 2025", "ENC 1101", "Expos and Argu", "3", "P", "Writing Requirement 6000"],
    ["Repeat Code:", "R – Repeated Course (count in"], ["GPA but no credit awarded)"],
    ["Fall 2025", "COP", "Prog Fundamentals 1", "4", "B"], ["3502C"],
    ["Fall 2026", "COP", "Data Struc/Algorithms", "3", "Math Requirement"], ["3530"],
  ])

  it("leaves out credit the audit marks as not awarded, and says which", () => {
    expect(audit.rows.map((r) => r.courseCode)).toEqual(["ENC1101", "BSC2010", "COP3502C", "COP3530"])
    expect(audit.warnings.join(" ")).toMatch(/marks CHM 1020 as no credit awarded/)
    expect(audit.warnings.join(" ")).not.toMatch(/ENC 1101 as no credit/)
  })

  it("trusts a UF grade from the history, and takes P credit as earned", () => {
    expect(audit.rows.find((r) => r.courseCode === "COP3502C")).toMatchObject({ source: "uf", grade: "B", reviewStatus: "confirmed" })
    expect(audit.rows.find((r) => r.courseCode === "COP3530")).toMatchObject({ status: "in_progress", reviewStatus: "confirmed" })
    expect(audit.rows.find((r) => r.courseCode === "BSC2010")).toMatchObject({
      source: "transfer", grade: null, reviewStatus: "confirmed",
    })
    expect(audit.rows.find((r) => r.courseCode === "BSC2010")?.reviewNotes).toBeUndefined()
    expect(audit.warnings.join(" ")).toMatch(/FloridaShines transcript does/)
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

describe("transcript with exam credit", () => {
  // An invented student's AP and IB block: attempted, earned, carried.
  const exams = parseDocument("transcript", [
    ["Transcript Report"],
    ["Fall 2025", "Credit by Exam"],
    ["BSC 2010", "Integra Princ Biol 1", "P", "3.00", "3.00", "0.00"],
    ["CHM 1020", "Chem for Liberal Arts", "P", "3.00", "0.00", "0.00"],
    ["ENC 1101", "Expos and Argu Writing", "P", "3.00", "3.00", "0.00"],
    ["ENC 1101", "Expos and Argu Writing", "R", "P", "3.00", "0.00", "0.00"],
    ["Fall 2025", "University of Florida", "Undergraduate"],
    ["COP 3502C", "Prog Fundamentals 1", "B", "4.00", "4.00", "4.00"],
    ["MAC 2311", "Analyt Geom and Calc 1", "E", "4.00", "0.00", "4.00"],
  ])

  it("saves exam credit as such, with the earned credits", () => {
    expect(exams.rows.find((r) => r.courseCode === "BSC2010")).toMatchObject({ source: "transfer", institution: "Credit by exam", grade: null, credits: 3 })
    expect(exams.rows.filter((r) => r.courseCode === "ENC1101")).toHaveLength(1)
  })

  it("leaves out exam credit that earned nothing, but keeps a failed UF course", () => {
    expect(exams.rows.some((r) => r.courseCode === "CHM1020")).toBe(false)
    expect(exams.rows.find((r) => r.courseCode === "MAC2311")).toMatchObject({ grade: "E", credits: 4, source: "uf" })
    expect(exams.warnings.join(" ")).toMatch(/no credit earned for CHM 1020 \(/)
    expect(exams.warnings.join(" ")).toMatch(/Exam credit \(AP, IB, AICE, CLEP\) is saved/)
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

describe("degree audit repeat codes", () => {
  const audit = (history: string[][]) => parseDocument("degree_audit", [["Degree Audit"], LIST, HEADER, ["WRT 1000 - Writing", "3", "Fall 2024", "A", "Completed at UF"], ["Course History"], HISTORY_HEADER, ...history])

  it("keeps a graded UF attempt marked R, with no credit, since it counts in the GPA", () => {
    const out = audit([
      ["Fall 2025", "MAC 2311", "Analyt Geom and Calc 1", "4", "E", "Math Requirement"],
      ["Repeat Code:", "R – Repeated Course (count in GPA but"], ["no credit awarded)"],
      ["Spr 2026", "MAC 2311", "Analyt Geom and Calc 1", "4", "C", "Math Requirement"],
    ])
    expect(out.rows.slice(1).map((r) => [r.courseCode, r.term, r.grade, r.credits])).toEqual([
      ["MAC2311", "Fall 2025", "E", 0],
      ["MAC2311", "Spring 2026", "C", 4],
    ])
  })

  it("leaves out an R row that is not a graded UF attempt, and any N row", () => {
    const out = audit([
      ["Fall 2025", "BSC 2010", "Integra Princ Biol 1", "3", "P"],
      ["Repeat Code:", "R – Repeated Course (count in GPA but"], ["no credit awarded)"],
      ["Fall 2025", "CHM 2045", "General Chem 1", "3", "S"],
      ["Repeat Code:", "R – Repeated Course (count in GPA but"], ["no credit awarded)"],
      ["Fall 2025", "PHY 2048", "Physics 1", "3", "E"],
      ["Repeat Code:", "N – No Credit Awarded (also"], ["does not count in GPA)"],
    ])
    expect(out.rows.map((r) => r.courseCode)).toEqual(["WRT1000"])
  })

  it("applies a repeat code to the row it follows, not an earlier row when that one was skipped", () => {
    const out = audit([
      ["Fall 2025", "ENC 1101", "Expos and Argu", "3", "B"],
      // No course number anywhere, so this row can't be read and is skipped.
      ["Fall 2025", "MAC", "Mystery", "3", "B"],
      ["Repeat Code:", "N – No Credit Awarded (also"], ["does not count in GPA)"],
    ])
    expect(out.rows.map((r) => r.courseCode)).toEqual(["WRT1000", "ENC1101"])
  })
})
