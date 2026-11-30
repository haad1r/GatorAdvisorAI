import "server-only"
import { db } from "@/lib/server/db"
import type { SurveyAnswer, SurveySubmission } from "@/lib/api/types"

type Row = { survey_version: string; interest_list_version: string; answers: SurveyAnswer[]; submitted_at: string }

const toSubmission = (r: Row): SurveySubmission => ({
  surveyVersion: r.survey_version as SurveySubmission["surveyVersion"],
  interestListVersion: r.interest_list_version as SurveySubmission["interestListVersion"],
  submittedAt: new Date(r.submitted_at).toISOString(),
  answers: r.answers,
})

const COLUMNS = "survey_version, interest_list_version, answers, submitted_at"

/** The student's newest submission, or null. Older ones stay as history. */
export async function latestSurvey(userId: string) {
  const r = await db().from("survey_submissions").select(COLUMNS).eq("user_id", userId).order("submitted_at", { ascending: false }).limit(1).maybeSingle()
  return r.error ? { error: r.error } : { survey: r.data ? toSubmission(r.data as Row) : null }
}

/** Saves a new submission; the database sets submitted_at, not the browser. A missing profile is a foreign key error. */
export async function addSurvey(userId: string, s: SurveySubmission) {
  const r = await db()
    .from("survey_submissions")
    // Only the three answer fields are kept, whatever else a client sends.
    .insert({
      user_id: userId,
      survey_version: s.surveyVersion,
      interest_list_version: s.interestListVersion,
      answers: s.answers.map(({ questionId, status, value }) => ({ questionId, status, value })),
    })
    .select(COLUMNS)
    .single()
  return r.error ? { error: r.error } : { survey: toSubmission(r.data as Row) }
}
