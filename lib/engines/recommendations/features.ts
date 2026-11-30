import type { Course, Survey } from "./scoring"

/*
 * The candidate model's features (features_v1), computed from what the ranker saw.
 * Captured with each impression, because survey answers, tags and eligibility
 * can't be rebuilt reliably later.
 */
export const FEATURE_VERSION = "features_v1"

export function courseFeatures(course: Pick<Course, "tags" | "level" | "fillsRequirement">, survey: Survey) {
  const picked = survey.interests ?? []
  return {
    interest_overlap: course.tags.length ? course.tags.filter((t) => picked.includes(t.interest)).length / course.tags.length : 0,
    // Unknown is 0 here; the snapshot also keeps the flag itself as yes/no/unknown.
    fills_requirement: course.fillsRequirement ? 1 : 0,
    level_match: survey.course_level === course.level ? 1 : 0,
  }
}
