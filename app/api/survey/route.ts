import { hasErrors } from "@/lib/forms"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"
import { addSurvey, latestSurvey } from "@/lib/server/survey"
import { validateSurvey } from "@/lib/survey"
import type { SurveySubmission } from "@/lib/api/types"

/** The newest submission, or null when the student hasn't taken the survey. */
export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  const result = await latestSurvey(user.userId)
  return "error" in result ? dbError(result.error, "We couldn't load your survey answers.") : ok(result.survey)
}

/** Saves a new submission (a retake adds one; history is kept). Returns it with the server's submittedAt. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = await readJson(request)
  const errors = validateSurvey(body)
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", "Some answers need fixing.", errors)
  const result = await addSurvey(user.userId, body as SurveySubmission)
  return "error" in result ? dbError(result.error, "We couldn't save your survey answers.") : ok(result.survey, 201)
}
