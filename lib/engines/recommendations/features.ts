import { blendInterest, type Course, type Survey } from "./scoring"

/*
 * The candidate model's features (features_v1), computed from what the ranker saw.
 * Captured with each impression, because survey answers, tags and eligibility
 * can't be rebuilt reliably later.
 */
export const FEATURE_VERSION = "features_v1"
/**
 * features_v3: interest_overlap is the share of picked tags blended with the embedding
 * similarity, as scoring_v10 does. (features_v2 was the similarity alone.)
 */
export const SIMILARITY_FEATURE_VERSION = "features_v3"

/** modelList: the list was ranked with similarity, which then applies to every course. */
export function courseFeatures(
  course: Pick<Course, "tags" | "level" | "fillsRequirement" | "similarity">,
  survey: Survey,
  modelList = !!course.similarity,
) {
  const picked = survey.interests ?? []
  const share = course.tags.length ? course.tags.filter((t) => picked.includes(t.interest)).length / course.tags.length : 0
  return {
    interest_overlap: picked.length && modelList ? blendInterest(share, course.similarity?.value ?? 0) : share,
    // Unknown is 0 here; the snapshot also keeps the flag itself as yes/no/unknown.
    fills_requirement: course.fillsRequirement ? 1 : 0,
    level_match: survey.course_level === course.level ? 1 : 0,
  }
}
