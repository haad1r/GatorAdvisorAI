import "server-only"
import { db } from "@/lib/server/db"
import type { FieldErrors } from "@/lib/forms"
import type { SurveyAnswer, SurveyQuestionId, SurveySubmission } from "@/lib/api/types"

const QUESTIONS: SurveyQuestionId[] = ["interests", "lower_interest_topics", "major_scope", "course_level", "requirement_progress", "exploration_mode"]
const LISTS: SurveyQuestionId[] = ["interests", "lower_interest_topics"]
const MAX_PICKS = 60
const MAX_VALUE = 64

/**
 * The shape the database stores, checked before saving. Interim: #39's
 * validateSurvey() (lib/survey.ts) also checks each value against its option
 * lists, and replaces this once #39 merges.
 */
export function checkSurvey(body: unknown): FieldErrors {
  const errors: FieldErrors = {}
  const add = (key: string, msg: string) => (errors[key] ??= []).push(msg)
  if (!body || typeof body !== "object") return { survey: ["Send the survey as JSON."] }
  const s = body as Partial<SurveySubmission>
  if (s.surveyVersion !== "survey_v1") add("survey", "Unknown survey version. Expected survey_v1.")
  if (s.interestListVersion !== "interests_v1") add("survey", "Unknown interest list version. Expected interests_v1.")
  if (!Array.isArray(s.answers)) {
    add("survey", "answers must be a list.")
    return errors
  }
  const seen = new Set<string>()
  for (const raw of s.answers as unknown[]) {
    const a = (raw ?? {}) as Partial<SurveyAnswer>
    const id = String(a.questionId)
    if (!QUESTIONS.includes(a.questionId as SurveyQuestionId)) {
      add("survey", `Unknown question: ${id.slice(0, 40)}.`)
      continue
    }
    if (seen.has(id)) add(id, "This question was answered twice.")
    seen.add(id)
    if (a.status === "skipped" || a.status === "hidden") {
      if (a.value !== null) add(id, "Skipped and hidden answers can't have a value.")
    } else if (a.status !== "answered") add(id, "Unknown answer status.")
    else if (LISTS.includes(a.questionId as SurveyQuestionId)) {
      const v = a.value
      if (!Array.isArray(v) || v.length === 0 || v.length > MAX_PICKS || v.some((x) => typeof x !== "string" || !x || x.length > MAX_VALUE))
        add(id, "Pick topics from the list.")
      else if (new Set(v).size !== v.length) add(id, "Each topic can only be picked once.")
    } else if (typeof a.value !== "string" || !a.value || a.value.length > MAX_VALUE) add(id, "Pick one of the options.")
  }
  for (const id of QUESTIONS) if (!seen.has(id)) add(id, "This question is missing from the submission.")
  const picks = (id: SurveyQuestionId) => {
    const a = (s.answers as SurveyAnswer[]).find((x) => x?.questionId === id)
    return a?.status === "answered" && Array.isArray(a.value) ? a.value : []
  }
  if (picks("interests").some((x) => picks("lower_interest_topics").includes(x))) add("lower_interest_topics", "A topic can't be in both lists.")
  return errors
}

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
    .insert({ user_id: userId, survey_version: s.surveyVersion, interest_list_version: s.interestListVersion, answers: s.answers })
    .select(COLUMNS)
    .single()
  return r.error ? { error: r.error } : { survey: toSubmission(r.data as Row) }
}
