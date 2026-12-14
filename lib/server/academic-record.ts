import { createHash } from "node:crypto"
import { CONTRACT_VERSION, compareTerms, toCourseId, type Season, type Term } from "../engines/schemas/common"
import { AcademicRecord, type CourseAttempt, type ElectiveCredit, type ExamCredit } from "../engines/schemas/record"

/*
 * Database rows → the engine's AcademicRecord (lib/engines/schemas/record.ts).
 * The result is validated with the engine's own schema, so if our tables and
 * Shaun's contract ever drift apart this throws instead of feeding the engine
 * a record it would misread.
 */

export type ProfileRow = { program_id: string; catalog_year: string; entry_term: string }

export type RecordRow = { version: number; has_florida_aa: boolean | null; language_proficiency: boolean | null }

export type AttemptRow = {
  id: string
  course_code: string
  grade: string | null
  credits: number | string
  term: string | null
  source: "uf" | "transfer" | "dual_enrollment"
  institution: string | null
  status: "completed" | "in_progress"
  original_label: string | null
}

export type ExamCreditRow = { id: string; award_id: string; score: number | string; course_codes: string[]; credits: number | string }

export type ElectiveCreditRow = {
  id: string
  label: string
  credits: number | string
  source: "transfer" | "dual_enrollment" | "exam"
  institution: string | null
}

export type RecordInput = {
  userId: string
  profile: ProfileRow
  /** null when the student has never saved courses: version 0, nothing known. */
  record: RecordRow | null
  attempts: AttemptRow[]
  examCredits: ExamCreditRow[]
  electiveCredits: ElectiveCreditRow[]
  now?: Date
}

const SEASONS: Record<string, Season> = { spring: "spring", summer: "summer", fall: "fall" }

/** "Fall 2025" → { season: "fall", year: 2025 }. */
export function parseTerm(text: string): Term {
  const m = /^(spring|summer|fall)\s+(\d{4})$/i.exec(text.trim())
  if (!m) throw new RangeError(`"${text}" is not a term like "Fall 2025"`)
  return { season: SEASONS[m[1].toLowerCase()], year: Number(m[2]) }
}

function calendarTerm(date: Date): Term {
  const month = date.getMonth()
  const season: Season = month < 4 ? "spring" : month < 7 ? "summer" : "fall"
  return { season, year: date.getFullYear() }
}

function termAfter(t: Term): Term {
  if (t.season === "spring") return { season: "summer", year: t.year }
  if (t.season === "summer") return { season: "fall", year: t.year }
  return { season: "spring", year: t.year + 1 }
}

/** source defaults to "uf" so callers that only know status and term still work. */
type Dated = { status: string; grade?: string; term?: Term; source?: string }

const isWithdrawal = (a: Dated) => a.status === "completed" && a.grade === "W"
const isUf = (a: Dated) => (a.source ?? "uf") === "uf"

/**
 * The engine never reads the clock, so "now" is decided here: the calendar
 * term, moved past any term the student has finished at UF (a fall course
 * finished in December is completed while the calendar still says fall), or
 * the earliest term they're enrolled in after that, whichever is later.
 *
 * A term counts as finished only if it has a UF grade and nothing still in
 * progress. A W doesn't finish a term (a student can withdraw from one class
 * and keep taking the others); nor does an early grade beside courses still in
 * progress; nor does transfer credit, whose term can be the one UF posted it
 * in. Enrollment never pulls "now" back before the calendar: an in-progress
 * row from a term that has ended is stale, not current.
 */
export function currentTermFor(attempts: Dated[], now: Date): Term {
  const enrolledIn = new Set(attempts.filter((a) => a.status === "in_progress" && a.term).map((a) => termName(a.term!)))
  const done = attempts
    .filter((a) => a.status === "completed" && !isWithdrawal(a) && isUf(a) && a.term && !enrolledIn.has(termName(a.term)))
    .map((a) => a.term!)

  let current = calendarTerm(now)
  for (const t of [...done].sort(compareTerms)) if (compareTerms(t, current) >= 0) current = termAfter(t)

  const enrolled = attempts
    .filter((a) => a.status === "in_progress" && a.term && compareTerms(a.term, current) >= 0)
    .map((a) => a.term!)
    .sort(compareTerms)
  return enrolled[0] ?? current
}

/** A saved row the engine can't take as it stands, with why, so the audit can list it as unknown. */
export type LeftOut = { attemptId: string; courseCode: string; term: string | null; reason: string }

function leftOutReason(a: Dated, current: Term): string | null {
  if (!a.term) return null
  const order = compareTerms(a.term, current)
  const term = termName(a.term)
  if (a.status === "in_progress" && order > 0) return `Registered for ${term}. It counts once that term starts.`
  if (a.status === "in_progress" && order < 0) return `Still marked in progress for ${term}, which has ended. Add its grade.`
  if (isWithdrawal(a) && order === 0) return `Withdrawn this term (W), so it earns no credit and doesn't count in the GPA.`
  if (a.status === "completed" && order >= 0) return `Dated ${term}, which hasn't finished yet. Check its term.`
  return null
}

function withoutTerm(a: CourseAttempt): CourseAttempt {
  const rest = { ...a }
  delete rest.term
  return rest
}

function termName(t: Term) {
  return `${t.season[0].toUpperCase()}${t.season.slice(1)} ${t.year}`
}

function opaqueId(userId: string) {
  return createHash("sha256").update(`gatoradvisor-record:${userId}`).digest("hex").slice(0, 24)
}

export function toAcademicRecord(input: RecordInput): AcademicRecord {
  return prepareRecord(input).record
}

/**
 * Like toAcademicRecord, plus the rows that were left out because the engine's
 * record can only hold the current term's enrollment (#40): a registration for
 * a later term, a stale in-progress row, a W in the current term. `early` has
 * the grades of classes graded before the rest of the current term, by attempt.
 */
export function prepareRecord(input: RecordInput): { record: AcademicRecord; leftOut: LeftOut[]; early: Record<string, string> } {
  const all: CourseAttempt[] = input.attempts.map((row) => ({
    attemptId: row.id,
    courseId: toCourseId(row.course_code),
    status: row.status,
    ...(row.grade !== null && { grade: row.grade as CourseAttempt["grade"] }),
    credits: Number(row.credits),
    source: row.source,
    ...(row.term !== null && { term: parseTerm(row.term) }),
    ...(row.institution !== null && { institution: row.institution }),
    ...(row.source !== "uf" && row.original_label !== null && { originalCode: row.original_label }),
  }))

  const currentTerm = currentTermFor(all, input.now ?? new Date())
  const leftOut: LeftOut[] = []
  const early: Record<string, string> = {}
  const attempts = all
    // Transfer credit already on the record counts even when it's dated this
    // term or later (the term UF posted it). The engine's record only allows
    // completed work before currentTerm, and it uses a transfer course's term
    // for display only, so the course is kept without its term.
    .map((a) => (a.source !== "uf" && a.status === "completed" && a.term && compareTerms(a.term, currentTerm) >= 0 ? withoutTerm(a) : a))
    // A UF grade in before the rest of its term (an A-term class, or one the
    // student entered): the engine only takes grades from finished terms, so it
    // stays in progress until the term ends, and the grade is kept to show.
    .map((a) => {
      if (!isUf(a) || a.status !== "completed" || isWithdrawal(a) || !a.term || compareTerms(a.term, currentTerm) !== 0) return a
      if (a.grade) early[a.attemptId] = a.grade
      const pending: CourseAttempt = { ...a, status: "in_progress" }
      delete pending.grade
      return pending
    })
    .filter((a, i) => {
      const reason = leftOutReason(a, currentTerm)
      if (reason) leftOut.push({ attemptId: a.attemptId, courseCode: input.attempts[i].course_code, term: input.attempts[i].term, reason })
      return !reason
    })

  const examCredits: ExamCredit[] = input.examCredits.map((row) => ({
    examCreditId: row.id,
    awardId: row.award_id,
    score: Number(row.score),
    courseIds: row.course_codes.map(toCourseId),
    credits: Number(row.credits),
  }))

  const electiveCredits: ElectiveCredit[] = input.electiveCredits.map((row) => ({
    entryId: row.id,
    label: row.label,
    credits: Number(row.credits),
    source: row.source,
    ...(row.institution !== null && { institution: row.institution }),
  }))

  const record = input.record
  const parsed = AcademicRecord.parse({
    contractVersion: CONTRACT_VERSION,
    recordId: opaqueId(input.userId),
    recordVersion: String(record?.version ?? 0),
    catalogYear: input.profile.catalog_year,
    currentTerm,
    firstTerm: parseTerm(input.profile.entry_term),
    // An undeclared student has a record with no program: eligibility still works for them.
    programs: input.profile.program_id === "undeclared" ? [] : [{ programId: input.profile.program_id }],
    attempts,
    examCredits,
    electiveCredits,
    // Advisor exceptions aren't stored until there's a verified source (docs/database.md).
    exceptions: [],
    facts: {
      ...(record?.has_florida_aa != null && { hasFloridaAA: record.has_florida_aa }),
      ...(record?.language_proficiency != null && { languageProficiency: record.language_proficiency }),
    },
  })
  return { record: parsed, leftOut, early }
}
