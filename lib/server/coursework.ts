import "server-only"
import { db } from "@/lib/server/db"
import type { Coursework, CourseworkRow, ElectiveCreditRow, ExamCreditRow } from "@/lib/api/types"

const ATTEMPT_COLUMNS = "id, course_code, grade, credits, term, source, institution, status, entered_via, review_status, original_label"
const EXAM_COLUMNS = "id, award_id, score, course_codes, credits, entered_via, review_status, original_label"
const ELECTIVE_COLUMNS = "id, label, credits, source, institution, entered_via, review_status"

export type CourseworkSnapshot = {
  record: { version: number; has_florida_aa: boolean | null; language_proficiency: boolean | null } | null
  attempts: Record<string, unknown>[]
  exams: Record<string, unknown>[]
  electives: Record<string, unknown>[]
}

type DbError = { code?: string; message?: string }

async function recordRow(userId: string) {
  return db().from("coursework_records").select("version, has_florida_aa, language_proficiency").eq("user_id", userId).maybeSingle()
}

/**
 * The student's coursework tables as one consistent snapshot: if a save lands
 * between the reads (the version moves), read again. `record` is null before
 * the first save.
 */
export async function readCoursework(userId: string): Promise<{ snapshot: CourseworkSnapshot } | { error: DbError | null }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await recordRow(userId)
    if (before.error) return { error: before.error }

    const [attempts, exams, electives] = await Promise.all([
      db().from("coursework").select(ATTEMPT_COLUMNS).eq("user_id", userId).order("created_at"),
      db().from("exam_credits").select(EXAM_COLUMNS).eq("user_id", userId).order("created_at"),
      db().from("elective_credits").select(ELECTIVE_COLUMNS).eq("user_id", userId).order("created_at"),
    ])
    const failed = attempts.error ?? exams.error ?? electives.error
    if (failed) return { error: failed }

    const after = await recordRow(userId)
    if (after.error) return { error: after.error }
    if ((before.data?.version ?? 0) !== (after.data?.version ?? 0)) continue

    return {
      snapshot: {
        record: after.data ?? null,
        attempts: attempts.data ?? [],
        exams: exams.data ?? [],
        electives: electives.data ?? [],
      },
    }
  }
  // Saves kept landing mid-read; report it as a server error rather than mix two versions.
  return { error: null }
}

const num = (v: unknown) => Number(v)

export function toCoursework(s: CourseworkSnapshot): Coursework {
  return {
    version: s.record?.version ?? 0,
    rows: s.attempts.map(
      (r): CourseworkRow => ({
        id: String(r.id),
        courseCode: String(r.course_code),
        grade: (r.grade as string | null) ?? null,
        credits: num(r.credits),
        term: (r.term as string | null) ?? null,
        source: r.source as CourseworkRow["source"],
        institution: (r.institution as string | null) ?? null,
        status: r.status as CourseworkRow["status"],
        reviewStatus: r.review_status as CourseworkRow["reviewStatus"],
        enteredVia: r.entered_via as CourseworkRow["enteredVia"],
        originalLabel: (r.original_label as string | null) ?? null,
      })
    ),
    examCredits: s.exams.map(
      (e): ExamCreditRow => ({
        id: String(e.id),
        awardId: String(e.award_id),
        score: num(e.score),
        courseCodes: (e.course_codes as string[]) ?? [],
        credits: num(e.credits),
        reviewStatus: e.review_status as ExamCreditRow["reviewStatus"],
        enteredVia: e.entered_via as ExamCreditRow["enteredVia"],
        originalLabel: (e.original_label as string | null) ?? null,
      })
    ),
    electiveCredits: s.electives.map(
      (e): ElectiveCreditRow => ({
        id: String(e.id),
        label: String(e.label),
        credits: num(e.credits),
        source: e.source as ElectiveCreditRow["source"],
        institution: (e.institution as string | null) ?? null,
        reviewStatus: e.review_status as ElectiveCreditRow["reviewStatus"],
        enteredVia: e.entered_via as ElectiveCreditRow["enteredVia"],
      })
    ),
    facts: { hasFloridaAA: s.record?.has_florida_aa ?? null, languageProficiency: s.record?.language_proficiency ?? null },
  }
}

/** save_coursework replaces the whole record in one transaction, so a retried save can't double-count credit. */
export async function writeCoursework(userId: string, c: Coursework) {
  return db().rpc("save_coursework", {
    p_user_id: userId,
    p_expected_version: c.version,
    p_attempts: c.rows.map((r) => ({
      course_code: r.courseCode,
      grade: r.grade || null,
      credits: r.credits,
      term: r.term || null,
      source: r.source,
      institution: r.source === "uf" ? null : r.institution,
      status: r.status,
      entered_via: r.enteredVia,
      review_status: r.reviewStatus,
      original_label: r.originalLabel,
    })),
    p_exam_credits: c.examCredits.map((e) => ({
      award_id: e.awardId,
      score: e.score,
      course_codes: e.courseCodes,
      credits: e.credits,
      entered_via: e.enteredVia,
      review_status: e.reviewStatus,
      original_label: e.originalLabel,
    })),
    p_elective_credits: c.electiveCredits.map((e) => ({
      label: e.label,
      credits: e.credits,
      source: e.source,
      institution: e.institution,
      entered_via: e.enteredVia,
      review_status: e.reviewStatus,
    })),
    p_facts: { has_florida_aa: c.facts.hasFloridaAA, language_proficiency: c.facts.languageProficiency },
  })
}
