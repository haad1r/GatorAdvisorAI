import type { FieldErrors } from "@/lib/forms"
import type { Coursework, CourseworkRow, CurrentGradeSave, ImportPreview } from "@/lib/api/types"
import { Grade } from "@/lib/engines/schemas/record"

/*
 * The student's saved courses, checked the way the database checks them
 * (public.coursework, exam_credits, elective_credits). Pure, so the Import
 * page, the mock and PUT /api/coursework report the same errors.
 */

/** Three letters, four digits, optional lab letter: "COP3502C". */
export const COURSE_CODE = /^[A-Z]{3}\d{4}[A-Z]?$/

/** "Fall 2025", the form the record converter reads. */
export const TERM = /^(Spring|Summer|Fall) \d{4}$/

/** The grades UF uses, as the engine and the database accept them. */
export const GRADES: readonly string[] = Grade.options

export const NOT_LISTED = "Not listed on the degree audit"

/** The review note an import adds when it can't name a non-UF course's school. Filling the school clears it. */
export const SCHOOL_NOTE = "The document doesn't name the school."

/** A school the student or the document named; the import's "not listed" doesn't count. */
export const hasSchool = (r: Pick<CourseworkRow, "institution">) => !!r.institution?.trim() && r.institution !== NOT_LISTED

/** The row with a school filled in; if that was the only doubt, it no longer needs review. */
export function withSchool(row: CourseworkRow, institution: string): CourseworkRow {
  const next = { ...row, institution }
  if (!hasSchool(next) || !row.reviewNotes?.includes(SCHOOL_NOTE)) return next
  const reviewNotes = row.reviewNotes.filter((n) => n !== SCHOOL_NOTE)
  return { ...next, reviewNotes, ...(reviewNotes.length === 0 && { reviewStatus: "confirmed" as const }) }
}

/** Marks every imported row, exam and elective credit as checked. */
export function confirmAll(c: Coursework): Coursework {
  const ok = <T extends { reviewStatus: string }>(r: T): T => (r.reviewStatus === "needs-review" ? { ...r, reviewStatus: "confirmed", reviewNotes: undefined } : r)
  return { ...c, rows: c.rows.map(ok), examCredits: c.examCredits.map(ok), electiveCredits: c.electiveCredits.map(ok) }
}

const SEASON_ORDER: Record<string, number> = { Spring: 0, Summer: 1, Fall: 2 }

/**
 * True when "Spring 2027" starts after the calendar term containing `today`
 * ("YYYY-MM-DD"; Jan-Apr spring, May-Jul summer, Aug-Dec fall), i.e. the
 * student is registered for it rather than taking it now.
 */
export function isUpcomingTerm(term: string, today: string) {
  const m = TERM.exec(term) && /^(\w+) (\d{4})$/.exec(term)
  if (!m) return false
  const [year, month] = today.split("-").map(Number)
  const now = year * 3 + (month <= 4 ? 0 : month <= 7 ? 1 : 2)
  return Number(m[2]) * 3 + SEASON_ORDER[m[1]] > now
}

/** "cop 3502c" -> "COP3502C". */
export function normalizeCourseCode(value: string) {
  return value.toUpperCase().replace(/\s+/g, "")
}

export function emptyCoursework(): Coursework {
  return { version: 0, rows: [], examCredits: [], electiveCredits: [], facts: { hasFloridaAA: null, languageProficiency: null } }
}

/** Imported rows the student hasn't checked yet, across all three lists. */
export function reviewCount(c: Coursework) {
  return [...c.rows, ...c.examCredits, ...c.electiveCredits].filter((r) => r.reviewStatus === "needs-review").length
}

const credits = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 99

export function validateCoursework(c: Coursework): FieldErrors {
  const errors: FieldErrors = {}
  const add = (key: string, msg: string) => (errors[key] ??= []).push(msg)

  c.rows.forEach((r, i) => {
    const k = (f: string) => `rows.${i}.${f}`
    if (!COURSE_CODE.test(r.courseCode)) add(k("courseCode"), "Use a course code like COP3502C.")
    if (!credits(r.credits)) add(k("credits"), "Credits must be 0 or more.")
    if (r.status === "in_progress" && r.grade) add(k("grade"), "A course in progress has no grade yet.")
    if (r.grade && !GRADES.includes(r.grade)) add(k("grade"), "Use a UF grade like B+, S or W.")
    if (r.term && !TERM.test(r.term)) add(k("term"), "Use a term like Fall 2025.")
    if (r.source === "uf" && !r.term) add(k("term"), "Enter the term you took it.")
    if (r.source !== "uf" && !r.institution?.trim()) add(k("institution"), "Enter the school you took it at.")
  })

  c.examCredits.forEach((e, i) => {
    const k = (f: string) => `examCredits.${i}.${f}`
    if (!e.awardId.trim()) add(k("awardId"), "Choose the exam.")
    if (!Number.isFinite(e.score)) add(k("score"), "Enter your score.")
    if (!e.courseCodes.every((code) => COURSE_CODE.test(code))) add(k("courseCodes"), "Use course codes like AMH2010.")
    if (!credits(e.credits)) add(k("credits"), "Credits must be 0 or more.")
  })

  c.electiveCredits.forEach((e, i) => {
    const k = (f: string) => `electiveCredits.${i}.${f}`
    if (!e.label.trim()) add(k("label"), "Describe the credit, e.g. CGS L000.")
    if (!credits(e.credits)) add(k("credits"), "Credits must be 0 or more.")
  })

  return errors
}

export type MergeSummary = { added: number; updated: number; skipped: number; missing: number }

export const MISSING_NOTE = "It isn't on the document you uploaded. Remove it if you dropped it."

/**
 * Adds an upload to the list without double-counting. A course already listed
 * for the same term stays as the student has it, except that a result replaces
 * "in progress". Each listed entry absorbs only one imported one, so two real
 * credits that look alike are both kept. A course listed as in progress for a
 * term the document covers, but missing from it, is flagged, never removed.
 */
export function mergeImport(current: Coursework, preview: ImportPreview, newId: () => string) {
  const summary: MergeSummary = { added: 0, updated: 0, skipped: 0, missing: 0 }
  const rows = [...current.rows]
  const used = new Set<number>()
  const sameCourse = (a: CourseworkRow, b: CourseworkRow) => a.courseCode === b.courseCode && (a.term === b.term || !a.term || !b.term)

  for (const incoming of preview.rows) {
    const i = rows.findIndex((r, j) => !used.has(j) && sameCourse(r, incoming))
    if (i < 0) {
      used.add(rows.length)
      rows.push({ ...incoming, id: newId() })
      summary.added++
      continue
    }
    used.add(i)
    if (rows[i].status === "in_progress" && incoming.status === "completed") {
      rows[i] = { ...incoming, id: rows[i].id }
      summary.updated++
    } else if (rows[i].institution === NOT_LISTED && incoming.institution && incoming.institution !== NOT_LISTED) {
      // The audit left the school out; this document names it ("Credit by exam" on the transcript).
      // Only a row the student hasn't reviewed takes the document's status and notes; their own answer stays.
      rows[i] = rows[i].reviewStatus === "needs-review" ? { ...rows[i], institution: incoming.institution, reviewStatus: incoming.reviewStatus, reviewNotes: incoming.reviewNotes } : { ...rows[i], institution: incoming.institution }
      summary.updated++
    } else summary.skipped++
  }

  const covered = new Set(preview.rows.map((r) => r.term).filter(Boolean))
  current.rows.forEach((r, j) => {
    if (used.has(j) || r.status !== "in_progress" || !r.term || !covered.has(r.term)) return
    summary.missing++
    if (!r.reviewNotes?.includes(MISSING_NOTE)) rows[j] = { ...r, reviewStatus: "needs-review", reviewNotes: [...(r.reviewNotes ?? []), MISSING_NOTE] }
  })

  const electiveCredits = [...current.electiveCredits]
  const matched = new Set<number>()
  for (const incoming of preview.electiveCredits) {
    const i = electiveCredits.findIndex((e, j) => !matched.has(j) && e.label === incoming.label && e.credits === incoming.credits)
    if (i < 0) {
      matched.add(electiveCredits.length)
      electiveCredits.push({ ...incoming, id: newId() })
      summary.added++
    } else {
      matched.add(i)
      summary.skipped++
    }
  }

  // The document fills in what's unknown; it never overrides the student's answer.
  const facts = {
    hasFloridaAA: current.facts.hasFloridaAA ?? preview.facts.hasFloridaAA ?? null,
    languageProficiency: current.facts.languageProficiency ?? preview.facts.languageProficiency ?? null,
  }
  return { coursework: { ...current, rows, electiveCredits, facts }, summary }
}

/** Why a PUT /api/coursework/grade body can't be saved, or null. */
export function currentGradeError(body: Partial<CurrentGradeSave> | null): string | null {
  if (typeof body?.term !== "string" || !/^(Spring|Summer|Fall) \d{4}$/.test(body.term)) return "Send the term, like Fall 2026."
  if (typeof body.courseCode !== "string" || !/^[A-Z]{3}\d{4}[A-Z]?$/.test(body.courseCode)) return "Send the course code."
  if (body.grade !== null && (typeof body.grade !== "string" || !GRADES.includes(body.grade))) return "Choose a UF grade from the list."
  return null
}
