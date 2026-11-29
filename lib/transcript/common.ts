import { GRADES, NOT_LISTED } from "@/lib/coursework"
import type { CourseworkRow, ElectiveCreditRow } from "@/lib/api/types"

/** A PDF's text: one array of pieces per printed line, top to bottom, left to right. */
export type Lines = string[][]

export { NOT_LISTED }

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
}

/** Courses become attempts; hours with no UF course number become elective credit. Everything needs review. */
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
        reviewStatus: "needs-review",
        enteredVia: "import",
        originalLabel: label,
      })
    } else {
      electiveCredits.push({
        id: `import-elective-${electiveCredits.length + 1}`,
        label,
        credits: f.credits,
        source: f.source === "dual_enrollment" ? "dual_enrollment" : "transfer",
        institution: f.institution,
        reviewStatus: "needs-review",
        enteredVia: "import",
      })
    }
  }
  return { rows, electiveCredits }
}
