import "server-only"
import { db } from "@/lib/server/db"
import { dbError } from "@/lib/server/route"
import { fail } from "@/lib/server/responses"
import type { AttemptRow, ElectiveCreditRow, ExamCreditRow, ProfileRow, RecordInput, RecordRow } from "@/lib/server/academic-record"

const ATTEMPT_COLUMNS = "id, course_code, grade, credits, term, source, institution, status, original_label"
const EXAM_COLUMNS = "id, award_id, score, course_codes, credits"
const ELECTIVE_COLUMNS = "id, label, credits, source, institution"

async function recordVersion(userId: string) {
  return db().from("coursework_records").select("version, has_florida_aa, language_proficiency").eq("user_id", userId).maybeSingle()
}

/**
 * Everything the engine needs about one student, read as one consistent
 * snapshot: if a save lands between the reads (the version moves), read again.
 */
export async function loadRecordInput(userId: string): Promise<{ input: RecordInput } | { response: Response }> {
  const profile = await db().from("profiles").select("program_id, catalog_year, entry_term").eq("user_id", userId).maybeSingle()
  if (profile.error) return { response: dbError(profile.error, "We couldn't load your profile.") }
  if (!profile.data) return { response: fail("NOT_FOUND", "You haven't set up your profile yet.") }

  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await recordVersion(userId)
    if (before.error) return { response: dbError(before.error, "We couldn't load your courses.") }

    const [attempts, exams, electives] = await Promise.all([
      db().from("coursework").select(ATTEMPT_COLUMNS).eq("user_id", userId).order("created_at"),
      db().from("exam_credits").select(EXAM_COLUMNS).eq("user_id", userId).order("created_at"),
      db().from("elective_credits").select(ELECTIVE_COLUMNS).eq("user_id", userId).order("created_at"),
    ])
    const failed = attempts.error ?? exams.error ?? electives.error
    if (failed) return { response: dbError(failed, "We couldn't load your courses.") }

    const after = await recordVersion(userId)
    if (after.error) return { response: dbError(after.error, "We couldn't load your courses.") }
    if ((before.data?.version ?? 0) !== (after.data?.version ?? 0)) continue

    return {
      input: {
        userId,
        profile: profile.data as ProfileRow,
        record: (after.data as RecordRow | null) ?? null,
        attempts: (attempts.data ?? []) as AttemptRow[],
        examCredits: (exams.data ?? []) as ExamCreditRow[],
        electiveCredits: (electives.data ?? []) as ElectiveCreditRow[],
      },
    }
  }
  return { response: fail("SERVER", "Your courses kept changing while we read them. Try again.") }
}
