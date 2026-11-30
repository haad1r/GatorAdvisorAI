import defaults from "../../../data/recommendations/course-tags-v1.json"
import reviewed from "../../../data/recommendations/course-tags-reviewed-v2.json"
import type { Tag } from "./scoring"

/*
 * The course tags the live ranker reads:
 * - subject_default tags for every mapped course (scripts/build-course-tags.ts), and
 * - description_reviewed tags on top (scripts/build-reviewed-tags.ts), one per course
 *   and interest. A reviewed tag replaces the default for the same interest, or adds
 *   an interest the default didn't give. Only reviewed tags feed Q2 (lower interest).
 *
 * The first review (tag_review_decisions_v1) was an AI review delegated and approved
 * by the #11 owner, not a human review; see `reviewed.review_method`.
 * Raw model-assisted proposals (tag-review-batch-*.json) are never read here.
 */
export const TAG_VERSION: string = reviewed.tag_version
export const TAG_REVIEW = {
  reviewedBy: reviewed.reviewed_by,
  method: reviewed.review_method,
  baseVersion: defaults.tag_version,
} as const

function merge(): Record<string, Tag[]> {
  const out: Record<string, Tag[]> = Object.fromEntries(
    Object.entries(defaults.courses as Record<string, string[]>).map(([id, interests]) => [
      id,
      interests.map((interest): Tag => ({ interest, source: "subject_default" })),
    ]),
  )
  for (const { course_id, interest_id } of reviewed.tags) {
    const tags = (out[course_id] ??= [])
    const existing = tags.findIndex((t) => t.interest === interest_id)
    const tag: Tag = { interest: interest_id, source: "description_reviewed" }
    if (existing >= 0) tags[existing] = tag
    else tags.push(tag)
  }
  return out
}

export const COURSE_TAGS: Readonly<Record<string, Tag[]>> = merge()
