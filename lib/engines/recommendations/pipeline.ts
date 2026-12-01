import { toScoringFlags, type AcademicEngine } from ".."
import { toCourseId, type Term } from "../schemas/common"
import { rank, type Course, type Survey, type Tag } from "./scoring"

/**
 * Engine filtering, then dismissals, then requirement flags, then the scorer.
 * Pure: no I/O, no authentication and no section-level checks. Every candidate
 * decision comes from the engine; tags, dismissals and similarity are the caller's.
 * `requirementsKnown: false` (no declared program) keeps the requirement flags
 * unknown instead of a confirmed "no".
 */
export function recommendCourses(
  engine: AcademicEngine,
  record: unknown,
  courseCodes: readonly string[],
  term: Term,
  survey: Survey,
  tags: Readonly<Record<string, Tag[]>>,
  dismissedCodes: readonly string[] = [],
  { requirementsKnown = true, similarity, arranged }: {
    requirementsKnown?: boolean
    similarity?: (courseId: string) => Course["similarity"]
    arranged?: (courseId: string) => boolean
  } = {},
) {
  const dismissed = new Set(dismissedCodes.map(toCourseId))
  const filtered = engine.filterCandidates(record, courseCodes, term)
  const candidates = new Map<string, (typeof filtered.courses)[number]>()
  const excludedByPreference: string[] = []
  const unsupportedLevel: string[] = []
  for (const candidate of filtered.courses) {
    if (candidate.decision !== "candidate" || !candidate.courseId || candidates.has(candidate.courseId)) continue
    if (dismissed.has(candidate.courseId)) {
      if (!excludedByPreference.includes(candidate.courseId)) excludedByPreference.push(candidate.courseId)
      continue
    }
    const level = Number(candidate.courseId.slice(3, 4))
    if (level < 1 || level > 4) {
      if (!unsupportedLevel.includes(candidate.courseId)) unsupportedLevel.push(candidate.courseId)
      continue
    }
    candidates.set(candidate.courseId, candidate)
  }
  const flags = engine.requirementFlags(record, [...candidates.keys()])
  const versionKeys = ["contractVersion", "engineVersion", "dataVersion", "catalogYear", "recordId", "recordVersion"] as const
  if (versionKeys.some((key) => filtered.versions[key] !== flags.versions[key])) {
    throw new Error("Academic evidence changed between filtering and scoring")
  }
  const flagMap = new Map(flags.courses.map((flag) => [flag.courseId, flag]))
  const scored = rank(flags.courses.map((flag) => ({
    code: flag.code,
    level: Number(flag.courseId[3]) < 3 ? "intro" as const : "advanced" as const,
    tags: tags[flag.courseId] ?? [],
    similarity: similarity?.(flag.courseId) ?? null,
    arranged: arranged?.(flag.courseId) ?? false,
    ...(requirementsKnown ? toScoringFlags(flag) : { fillsRequirement: null, fillsMajorSlot: null }),
  })), survey)
  return {
    term: filtered.term, versions: filtered.versions, decisions: filtered.courses,
    dismissed: excludedByPreference, unsupportedLevel, caveats: flags.caveats,
    results: scored.map((row) => {
      const id = toCourseId(row.code)
      const candidate = candidates.get(id)!
      const flag = flagMap.get(id)!
      if (candidate.eligibility !== "eligible" && candidate.eligibility !== "eligible_pending") throw new Error("Candidate eligibility is not usable")
      if (candidate.offering !== "confirmed" && candidate.offering !== "historical") throw new Error("Candidate offering is not usable")
      return { ...row, courseId: id, similarity: similarity?.(id) ?? null, eligibility: candidate.eligibility, offering: candidate.offering,
        eligibilityState: candidate.eligibility === "eligible" ? "eligible_for_target_term" as const : "conditional_for_target_term" as const,
        offeringState: candidate.offering === "confirmed" ? "confirmed_course_offering" as const : "historical_course_offering" as const,
        eligibilityReasons: candidate.reasons,
        fillsRequirement: requirementsKnown ? flag.fillsRequirement : "unknown" as const,
        fillsMajorSlot: requirementsKnown ? flag.fillsMajorSlot : "unknown" as const,
        requirements: flag.requirements, requirementReasons: flag.reasons }
    }),
  }
}
