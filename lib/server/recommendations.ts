import "server-only"
import { randomUUID } from "node:crypto"
import { db } from "@/lib/server/db"
import { getEngine } from "@/lib/server/engine"
import { prepareRecord, type RecordInput } from "@/lib/server/academic-record"
import { termName } from "@/lib/server/audit-view"
import { loadRecordInput } from "@/lib/server/record"
import { dismissedCourses } from "@/lib/server/recommendation-events"
import { fail } from "@/lib/server/responses"
import { dbError } from "@/lib/server/route"
import { surveyForScoring } from "@/lib/engines/recommendations/inputs"
import { recommendCourses } from "@/lib/engines/recommendations/pipeline"
import { SCORING_VERSION, type Survey, type Tag } from "@/lib/engines/recommendations/scoring"
import { nextRegularTerm, toCourseId } from "@/lib/engines/schemas/common"
import { UNDECLARED } from "@/lib/programs"
import type { RecommendationList } from "@/lib/api/types"

/*
 * GET /api/recommendations (#11). The academic engine decides who is a
 * candidate and the scorer orders them; nothing here judges eligibility.
 */

export const LIST_SIZE = 20

/*
 * No course tag has been reviewed yet. data/recommendations/tag-review-batch-v1.json
 * holds model-assisted proposals awaiting a person (docs/recommendations/tag-review-batch-v1.md),
 * so it must not be read here. Replace both values together when a reviewed set exists.
 */
const COURSE_TAGS: Readonly<Record<string, Tag[]>> = {}
const TAG_VERSION: string | null = null

type Answers = { status: RecommendationList["survey"]; survey: Survey }
type SurveyRow = { survey_version: string; interest_list_version: string; answers: unknown; submitted_at: string }

/** The newest saved answers. Answers that fail validation are ignored, and said to be. */
async function latestSurvey(userId: string): Promise<Answers | { response: Response }> {
  const { data, error } = await db()
    .from("survey_submissions")
    .select("survey_version, interest_list_version, answers, submitted_at")
    .eq("user_id", userId)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return { response: dbError(error, "We couldn't load your interest survey.") }
  if (!data) return { status: "none", survey: {} }
  const row = data as SurveyRow
  try {
    const survey = surveyForScoring({
      surveyVersion: row.survey_version,
      interestListVersion: row.interest_list_version,
      submittedAt: row.submitted_at,
      answers: row.answers,
    })
    return { status: "used", survey }
  } catch {
    return { status: "unreadable", survey: {} }
  }
}

export async function recommendationsResponse(userId: string): Promise<{ data: RecommendationList } | { response: Response }> {
  const loaded = await loadRecordInput(userId)
  if ("response" in loaded) return loaded
  const answers = await latestSurvey(userId)
  if ("response" in answers) return answers
  // A failed read must not bring dismissed courses back.
  const dismissed = await dismissedCourses(userId)
  if ("error" in dismissed) return { response: dbError(dismissed.error, "We couldn't load your dismissed courses.") }

  try {
    return { data: buildRecommendations(loaded.input, answers, dismissed.courseCodes) }
  } catch {
    return { response: fail("SERVER", "We couldn't build recommendations from your record.") }
  }
}

function buildRecommendations(loaded: RecordInput, answers: Answers, dismissed: string[]): RecommendationList {
  const engine = getEngine()
  const { catalog } = engine
  // Without a major the catalog knows, eligibility still works; requirement progress doesn't.
  const declared = loaded.profile.program_id !== UNDECLARED && !!catalog.programs[loaded.profile.program_id]
  const input = declared ? loaded : { ...loaded, profile: { ...loaded.profile, program_id: UNDECLARED } }
  const { record, leftOut } = prepareRecord(input)
  const term = nextRegularTerm(record.currentTerm)

  // Rows the engine's record can't hold (a registration for a later term, a stale
  // "in progress") are still courses the student has, so don't suggest them. A W isn't.
  const withdrawn = new Set(input.attempts.filter((a) => a.grade === "W").map((a) => a.id))
  const held = new Set(leftOut.filter((a) => !withdrawn.has(a.attemptId)).map((a) => toCourseId(a.courseCode)))
  const pool = Object.values(catalog.courses)
    .filter((c) => c.origin === "catalog" && !held.has(c.id))
    .map((c) => c.id)

  // Major scope is hidden for undeclared students (survey_v1).
  const survey = declared ? answers.survey : { ...answers.survey, major_scope: undefined }
  const ranked = recommendCourses(engine, record, pool, term, survey, COURSE_TAGS, dismissed, { requirementsKnown: declared })

  const results = ranked.results.slice(0, LIST_SIZE).map((row): RecommendationList["results"][number] => {
    const course = catalog.courses[row.courseId]
    return {
      rank: row.rank,
      courseCode: row.courseId.toUpperCase(),
      title: course.name,
      credits: course.creditsMin != null && course.creditsMax != null ? { min: course.creditsMin, max: course.creditsMax } : null,
      eligibility: row.eligibility === "eligible" ? "eligible" : "conditional",
      evidence: {
        requisites: [course.prerequisite, course.corequisite]
          .filter((r) => r !== null)
          .map((r) => `${r.kind === "coreq" ? "Corequisite" : "Prerequisite"}: ${r.rawText}`),
        notes: [...new Set(row.eligibilityReasons.filter((r) => r.code !== "offering_unconfirmed").map((r) => r.message))],
      },
      offering: {
        status: row.offering === "confirmed" ? "confirmed" : "historical",
        message: engine.eligibility(record, row.courseId, term).offering.message,
      },
      slot: {
        fillsRequirement: row.fillsRequirement,
        fillsMajorSlot: row.fillsMajorSlot,
        requirements: row.requirements.map((r) => ({
          programName: catalog.programs[r.programId]?.name ?? r.programId,
          name: r.name,
          major: r.programKind === "major" && r.section === "major",
          status: r.status === "unknown" ? "undecided" : "open",
        })),
      },
      reasons: row.reasons,
      score: row.score,
      adjustedScore: row.adjusted_score,
    }
  })

  const used = answers.status === "used"
  return {
    requestId: randomUUID(),
    targetTerm: termName(term),
    results,
    versions: {
      scoring: SCORING_VERSION,
      survey: used ? "survey_v1" : null,
      interestList: used || TAG_VERSION ? "interests_v1" : null,
      tags: TAG_VERSION,
      engine: ranked.versions.engineVersion,
      contract: ranked.versions.contractVersion,
      data: ranked.versions.dataVersion,
      catalogYear: ranked.versions.catalogYear,
      record: ranked.versions.recordVersion,
    },
    survey: answers.status,
    interestMatching: Object.keys(COURSE_TAGS).length > 0,
    requirementProgress: declared,
    excluded: { dismissed: ranked.dismissed.length, needsCheck: ranked.decisions.filter((d) => d.decision === "needs_check").length },
    caveats: declared ? ranked.caveats.map((c) => c.message) : [],
  }
}
