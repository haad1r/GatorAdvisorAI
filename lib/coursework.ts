import type { FieldErrors } from "@/lib/forms"
import type { Coursework } from "@/lib/api/types"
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
