import "server-only"
import { serveRecommendationModel } from "./recommendation-model"
import { provenanceKey, signRecommendationList } from "./recommendation-provenance"
import { randomUUID } from "node:crypto"
import { getEngine } from "@/lib/server/engine"
import { prepareRecord, type RecordInput } from "@/lib/server/academic-record"
import { termName } from "@/lib/server/audit-view"
import { loadRecordInput } from "@/lib/server/record"
import { courseVectors } from "@/lib/server/course-vectors"
import { db } from "@/lib/server/db"
import { dismissedCourses } from "@/lib/server/recommendation-events"
import { fail } from "@/lib/server/responses"
import { dbError } from "@/lib/server/route"
import { latestSurvey } from "@/lib/server/survey"
import { ARRANGED_COURSES, ARRANGED_VERSION } from "@/lib/engines/recommendations/arranged-courses"
import { COURSE_TAGS, TAG_VERSION } from "@/lib/engines/recommendations/course-tags"
import { courseFeatures, FEATURE_VERSION, SIMILARITY_FEATURE_VERSION } from "@/lib/engines/recommendations/features"
import { surveyForScoring } from "@/lib/engines/recommendations/inputs"
import { recommendCourses } from "@/lib/engines/recommendations/pipeline"
import { SCORING_VERSION, SIMILARITY_SCORING_VERSION, type Survey } from "@/lib/engines/recommendations/scoring"
import { nextRegularTerm, toCourseId } from "@/lib/engines/schemas/common"
import { UNDECLARED } from "@/lib/programs"
import type { RecommendationList } from "@/lib/api/types"

/*
 * GET /api/recommendations (#11). The academic engine decides who is a
 * candidate and the scorer orders them; nothing here judges eligibility.
 */

/** Q2 was answered, but no candidate has a reviewed tag for any of its topics, so it can't lower anything. */
function lowerInterestIgnored(pool: string[], lower: string[]) {
  if (!lower.length) return false
  return !pool.some((id) => (COURSE_TAGS[id] ?? []).some((t) => t.source === "description_reviewed" && lower.includes(t.interest)))
}

export const LIST_SIZE = 20

type Answers = { status: RecommendationList["survey"]; survey: Survey }

/** The newest saved answers. Answers that fail validation are ignored, and said to be. */
async function savedAnswers(userId: string): Promise<Answers | { response: Response }> {
  const result = await latestSurvey(userId)
  if ("error" in result) return { response: dbError(result.error, "We couldn't load your interest survey.") }
  if (!result.survey) return { status: "none", survey: {} }
  try {
    // A stored row can predate today's checks, so it is validated again here.
    return { status: "used", survey: surveyForScoring(result.survey) }
  } catch {
    return { status: "unreadable", survey: {} }
  }
}

export async function recommendationsResponse(userId: string): Promise<{ data: RecommendationList } | { response: Response }> {
  const loaded = await loadRecordInput(userId)
  if ("response" in loaded) return loaded
  const answers = await savedAnswers(userId)
  if ("response" in answers) return answers
  // A failed read must not bring dismissed courses back.
  const dismissed = await dismissedCourses(userId)
  if ("error" in dismissed) return { response: dbError(dismissed.error, "We couldn't load your dismissed courses.") }
  const planned = await plannedCourses(userId)
  if ("error" in planned) return { response: dbError(planned.error, "We couldn't load your plan.") }

  try {
    const baseline = buildRecommendations(loaded.input, answers, dismissed.courseCodes, planned.courseIds)
    const served = serveRecommendationModel(userId, baseline, { canSign: !!provenanceKey() })
    return { data: signRecommendationList(userId, served) }
  } catch {
    return { response: fail("SERVER", "We couldn't build recommendations from your record.") }
  }
}

/** The main plan's courses, which the student already means to take. */
async function plannedCourses(userId: string): Promise<{ courseIds: Set<string> } | { error: { code?: string } }> {
  const plan = await db().from("plans").select("id").eq("user_id", userId).eq("is_primary", true).maybeSingle()
  if (plan.error) return { error: plan.error }
  if (!plan.data) return { courseIds: new Set() }
  const rows = await db().from("plan_courses").select("course_code").eq("user_id", userId).eq("plan_id", (plan.data as { id: string }).id)
  if (rows.error) return { error: rows.error }
  return { courseIds: new Set(((rows.data ?? []) as { course_code: string }[]).map((r) => toCourseId(r.course_code))) }
}

function buildRecommendations(loaded: RecordInput, answers: Answers, dismissed: string[], planned: Set<string> = new Set()): RecommendationList {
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
    .filter((c) => c.origin === "catalog" && !held.has(c.id) && !planned.has(c.id))
    .map((c) => c.id)

  // Major scope is hidden for undeclared students (survey_v1).
  const survey = declared ? answers.survey : { ...answers.survey, major_scope: undefined }
  // null when switched off, the artifact doesn't match today's catalog, or no interest was picked.
  const picked = survey.interests ?? []
  const vectors = picked.length ? courseVectors() : null
  const ranked = recommendCourses(engine, record, pool, term, survey, COURSE_TAGS, dismissed, {
    requirementsKnown: declared,
    similarity: vectors ? (courseId) => vectors.match(courseId, picked) : undefined,
    arranged: (courseId) => courseId in ARRANGED_COURSES,
  })

  const results = ranked.results.slice(0, LIST_SIZE).map((row): RecommendationList["results"][number] => {
    const course = catalog.courses[row.courseId]
    const level = Number(row.courseId[3]) < 3 ? "intro" as const : "advanced" as const
    const tags = COURSE_TAGS[row.courseId] ?? []
    const fillsRequirement = row.fillsRequirement === "unknown" ? null : row.fillsRequirement === "yes"
    return {
      capture: {
        level,
        tags,
        features: courseFeatures({ level, tags, fillsRequirement, similarity: row.similarity }, survey, !!vectors),
        ...(vectors ? { similarity: row.similarity ?? null } : {}),
      },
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
      components: row.components,
      diversityPenalty: row.diversity_penalty,
    }
  })

  const used = answers.status === "used"
  return {
    requestId: randomUUID(),
    targetTerm: termName(term),
    results,
    versions: {
      scoring: vectors ? SIMILARITY_SCORING_VERSION : SCORING_VERSION,
      vectors: vectors?.version ?? null,
      survey: used ? "survey_v1" : null,
      interestList: "interests_v1",
      tags: TAG_VERSION,
      arranged: ARRANGED_VERSION,
      engine: ranked.versions.engineVersion,
      contract: ranked.versions.contractVersion,
      data: ranked.versions.dataVersion,
      catalogYear: ranked.versions.catalogYear,
      record: ranked.versions.recordVersion,
    },
    survey: answers.status,
    interestMatching: !!survey.interests?.length,
    // Q2 only lowers courses with a description_reviewed tag for that topic; true when none in the pool has one.
    lowerInterestIgnored: lowerInterestIgnored(pool, survey.lower_interest_topics ?? []),
    // What the ranker was given, so an impression can be replayed offline.
    capture: { survey, candidates: ranked.results.length, featureVersion: vectors ? SIMILARITY_FEATURE_VERSION : FEATURE_VERSION },
    requirementProgress: declared,
    excluded: { dismissed: ranked.dismissed.length, needsCheck: ranked.decisions.filter((d) => d.decision === "needs_check").length },
    caveats: declared ? ranked.caveats.map((c) => c.message) : [],
  }
}
