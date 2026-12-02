import { GRADES, NOT_LISTED } from "@/lib/coursework"
import type { CourseworkRow, ElectiveCreditRow } from "@/lib/api/types"

/** A PDF's text: one array of pieces per printed line, top to bottom, left to right. */
export type Lines = string[][]

export { NOT_LISTED }

/** The school given for credit the degree audit lists as "Exam or Test". */
export const EXAM = "Credit by exam"
export const EXAM_NOTE =
  "Credit by exam (AP, IB, AICE or CLEP). It has no grade, so a later course that needs a minimum grade in this one may show its prerequisite as unconfirmed."

const SEASON: Record<string, string> = { spr: "Spring", spring: "Spring", sum: "Summer", summer: "Summer", fall: "Fall" }

/** "Spr 2027" or "Sum 2026" -> "Spring 2027", "Summer 2026"; null if it isn't a term. */
export function normalizeTerm(text: string): string | null {
  const m = /^(spr|spring|sum|summer|fall)\s+(\d{4})$/i.exec(text.trim())
  return m ? `${SEASON[m[1].toLowerCase()]} ${m[2]}` : null
}

export const asGrade = (text: string) => (GRADES.includes(text) ? text : null)

/** A real UF course number ("COP 3502C"). Placeholders such as "CGS L000" aren't one. */
export const REAL_COURSE = /^[A-Z]{3}\s?\d{4}[A-Z]?$/

export type Found = {
  code: string
  title: string
  credits: number
  term: string | null
  grade: string | null
  source: CourseworkRow["source"]
  institution: string | null
  status: CourseworkRow["status"]
  /** What the reader itself wasn't sure of, in words for the student. */
  doubts?: string[]
}

/** Why a found course needs the student's check; none means it's taken as read. A missing school isn't one: nothing is decided by it. */
function doubtsAbout(f: Found) {
  const notes = [...(f.doubts ?? [])]
  if (f.source === "uf" && f.status === "completed" && !f.grade && !notes.length) notes.push("The document shows no grade UF uses.")
  if (f.source === "uf" && !f.term) notes.push("The document shows no term.")
  return notes
}

/** Courses become attempts; hours with no UF course number become elective credit. Only rows with a doubt need review. */
const review = (notes: string[]) =>
  notes.length ? { reviewStatus: "needs-review" as const, reviewNotes: notes } : { reviewStatus: "confirmed" as const }

export function toRows(found: Found[]) {
  const rows: CourseworkRow[] = []
  const electiveCredits: ElectiveCreditRow[] = []
  for (const f of found) {
    const label = `${f.code} - ${f.title}`
    if (REAL_COURSE.test(f.code)) {
      rows.push({
        id: `import-${rows.length + 1}`,
        courseCode: f.code.replace(/\s/g, ""),
        grade: f.status === "in_progress" ? null : f.grade,
        credits: f.credits,
        term: f.term,
        source: f.source,
        institution: f.source === "uf" ? null : (f.institution ?? NOT_LISTED),
        status: f.status,
        ...review(doubtsAbout(f)),
        enteredVia: "import",
        originalLabel: label,
      })
    } else {
      electiveCredits.push({
        id: `import-elective-${electiveCredits.length + 1}`,
        label,
        credits: f.credits,
        source: f.institution === EXAM ? "exam" : f.source === "dual_enrollment" ? "dual_enrollment" : "transfer",
        institution: f.institution === EXAM ? null : f.institution,
        // Hours with no UF course number only count toward total credits, so there's nothing to misread.
        reviewStatus: f.doubts?.length ? "needs-review" : "confirmed",
        enteredVia: "import",
      })
    }
  }
  return { rows, electiveCredits }
}
