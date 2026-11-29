import "server-only"
import { db } from "@/lib/server/db"
import { readCoursework } from "@/lib/server/coursework"
import { dbError } from "@/lib/server/route"
import { fail } from "@/lib/server/responses"
import type { AttemptRow, ElectiveCreditRow, ExamCreditRow, ProfileRow, RecordInput } from "@/lib/server/academic-record"

/** Everything the engine needs about one student, from one consistent snapshot of their coursework. */
export async function loadRecordInput(userId: string): Promise<{ input: RecordInput } | { response: Response }> {
  const profile = await db().from("profiles").select("program_id, catalog_year, entry_term").eq("user_id", userId).maybeSingle()
  if (profile.error) return { response: dbError(profile.error, "We couldn't load your profile.") }
  if (!profile.data) return { response: fail("NOT_FOUND", "You haven't set up your profile yet.") }

  const read = await readCoursework(userId)
  if ("error" in read) return { response: dbError(read.error, "We couldn't load your courses. Try again.") }
  const { snapshot } = read

  return {
    input: {
      userId,
      profile: profile.data as ProfileRow,
      record: snapshot.record,
      attempts: snapshot.attempts as AttemptRow[],
      examCredits: snapshot.exams as ExamCreditRow[],
      electiveCredits: snapshot.electives as ElectiveCreditRow[],
    },
  }
}
