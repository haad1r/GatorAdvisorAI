// GatorAdvisor scoring baseline: scoring_v11, or scoring_v12 with similarity (PRELIMINARY).
// Follows docs/recommendations/survey.md (survey_v1) and interest-list.md (interests_v1).
// Spec: docs/recommendations/scoring-baseline.md
//
// Pure functions, no I/O. Eligibility and requirement-slot flags are INPUTS that the
// academic engine (TEAM-02) supplies; nothing here filters courses. Served by
// GET /api/recommendations. The weights are unvalidated starting values.

export type Source = "subject_default" | "description_reviewed"
export type Tag = { interest: string; source: Source }

export type Course = {
  code: string
  tags: Tag[]
  level: "intro" | "advanced"
  fillsMajorSlot: boolean | null    // null = unknown; never treat it as false
  fillsRequirement: boolean | null  // any requirement slot incl. Gen Ed; null = unknown
  // Embedding similarity to the picked interests: the best one, 0 to 1. Model-made
  // and unreviewed. It only refines the tag match (SIMILARITY_SHARE).
  similarity?: { interest: string; value: number } | null
  // Individually arranged (independent study, research, internship, practicum, co-op):
  // listed after every regular course, never hidden. See data/recommendations/arranged-courses-v1.json.
  arranged?: boolean
}

// Keys are the stable survey_v1 question IDs. undefined = skipped or hidden.
export type Survey = {
  interests?: string[]
  lower_interest_topics?: string[]
  major_scope?: "inside_major" | "mix" | "outside_major"
  course_level?: "intro" | "advanced" | "no_preference"
  requirement_progress?: "yes" | "no_preference"
  exploration_mode?: "exploring" | "settled"
}

// scoring_v2 (tags) and scoring_v3 (similarity) rescaled each course by what was known
// about it. Stored events may still name them, so those names are not reused.
// scoring_v9 (tags) and scoring_v10 (blend) let individually arranged courses lead a list.
export const SCORING_VERSION = "scoring_v11"
// The same rules and weights, with embedding similarity given a small share of the positive
// part of the interest component. A list ranked from tags alone is still SCORING_VERSION.
// scoring_v4 and v7 (tags), v6 and v8 (blend) had other weights or diversity steps;
// scoring_v5 took that whole part from similarity.
export const SIMILARITY_SCORING_VERSION = "scoring_v12"
// Subject tags are the main interest signal. With up to five tags, one match (0.85 / 5)
// still beats an unmatched course's best similarity (0.15).
export const ARRANGED_REASON = "Listed after regular courses: arranged individually with an instructor, placement or employer"
export const SIMILARITY_SHARE = 0.15
export const blendInterest = (tagShare: number, similarity: number) =>
  (1 - SIMILARITY_SHARE) * tagShare + SIMILARITY_SHARE * similarity
// Team lead's decision (2026-11-30): small next to the interest weight, so an exploring
// list is spread without pushing interest matches out of it. Was 0.1.
const DIVERSITY_STEP = 0.03

// Configurable and versioned. Set by the team lead on 2026-11-30: requirements and the major
// lead, interests follow. Not validated against student feedback.
const WEIGHTS = {
  default:   { interest: 0.17, req: 0.50, major: 0.25, level: 0.08 },
  wantsReqs: { interest: 0.12, req: 0.60, major: 0.20, level: 0.08 },
}

// The survey must never accept the same interest in Q1 and Q2.
export function validateSurvey(s: Survey) {
  const both = (s.interests ?? []).filter((i) => (s.lower_interest_topics ?? []).includes(i))
  if (both.length) throw new Error(`Interest picked in both Q1 and Q2: ${both.join(", ")}`)
}

/** Whether any candidate has a known value for each requirement flag, and a similarity. */
export type Known = { req: boolean; major: boolean; similarity?: boolean }

// Every candidate in a list is divided by the same weights: those of the components the
// answers call for and the data can answer for at least one candidate. A course with no
// evidence for one (untagged, unknown flag) earns nothing for it and is given no reason
// for it, so knowing less about a course never raises its score.
export function scoreCourse(c: Course, s: Survey, known: Known = { req: true, major: true }) {
  if (new Set(c.tags.map((tag) => tag.interest)).size !== c.tags.length) {
    throw new Error(`Duplicate interest tags for ${c.code}; resolve tag provenance before scoring`)
  }
  const picked = s.interests ?? []
  const lower = s.lower_interest_topics ?? []
  const noPositiveSignal = picked.length === 0     // Q1 skipped: use the cold-start fallback
  const w = s.requirement_progress === "yes" || noPositiveSignal ? WEIGHTS.wantsReqs : WEIGHTS.default

  const n = c.tags.length
  const hits = c.tags.filter((t) => picked.includes(t.interest))
  // Q2 counts only for description_reviewed tags; subject defaults are too broad to lower a score.
  const lowerHits = c.tags.filter((t) => t.source === "description_reviewed" && lower.includes(t.interest))

  // Interest component: share of the course's tags the student picked, minus the share
  // they marked "less". Can be negative. Skipped Q1 with a filled Q2 still applies Q2,
  // as a deduction only. A course with no tags has no interest evidence.
  // In a list with similarity, the share of picked tags is blended with it, for every
  // course alike: one the model has no vector for earns nothing for that part. Q2 stays
  // as it is: only a description_reviewed tag lowers a score, never the model.
  const similarity = noPositiveSignal ? null : c.similarity ?? null
  const modelList = !noPositiveSignal && (known.similarity ?? similarity !== null)
  let interest: number | null = null
  if (modelList && (n > 0 || similarity)) {
    interest = blendInterest(n > 0 ? hits.length / n : 0, similarity?.value ?? 0) - (n > 0 ? lowerHits.length / n : 0)
  } else if (n > 0) {
    if (!noPositiveSignal) interest = hits.length / n - lowerHits.length / n
    // A non-matching or unreviewed Q2 tag is not evidence of a negative signal.
    // Including a zero here would still alter the score by changing normalization.
    else if (lowerHits.length > 0) interest = 0 - lowerHits.length / n
  }

  const parts = {
    interest,
    req: c.fillsRequirement === null ? null : c.fillsRequirement ? 1 : 0,
    major:
      c.fillsMajorSlot === null ? null
      : s.major_scope === "inside_major" ? (c.fillsMajorSlot ? 1 : 0)
      : s.major_scope === "outside_major" ? (c.fillsMajorSlot ? 0 : 1)
      : null,
    level:
      s.course_level === "intro" || s.course_level === "advanced"
        ? (s.course_level === c.level ? 1 : 0)
        : null,
  }

  const applies = {
    interest: !noPositiveSignal,
    req: known.req,
    major: known.major && (s.major_scope === "inside_major" || s.major_scope === "outside_major"),
    level: s.course_level === "intro" || s.course_level === "advanced",
  }

  // Components that don't apply are dropped and the remaining weights rescaled.
  let total = 0, weightSum = 0
  const components: Record<string, number> = {}
  for (const k of Object.keys(parts) as (keyof typeof parts)[]) {
    if (applies[k]) weightSum += w[k]
    const v = parts[k]
    if (v === null) continue
    total += w[k] * v
    components[k] = Math.round(w[k] * v * 1000) / 1000 + 0
  }
  // Nothing else may apply when only Q2 is answered; its deduction still has to count.
  const score = Math.round((total / (weightSum || w.interest)) * 1000) / 1000 + 0

  // Every reason maps to an input that actually moved the score.
  const reasons = [
    ...(hits.length ? [`Matches your interest in ${hits.map((t) => t.interest).join(", ")}`] : []),
    ...(similarity && similarity.value > 0 ? [`Small boost from a model-based match (not reviewed) to your interest in ${similarity.interest}`] : []),
    ...lowerHits.map((t) => `Lowered: tagged ${t.interest} (${t.source})`),
    ...(c.fillsRequirement ? ["Counts toward a requirement"] : []),
    ...(s.major_scope === "inside_major" && c.fillsMajorSlot ? ["Counts toward your major"] : []),
    ...(s.major_scope === "outside_major" && c.fillsMajorSlot === false ? ["Matches your preference for courses outside your major requirements"] : []),
    ...((s.course_level === "intro" || s.course_level === "advanced") && s.course_level === c.level ? [`Matches your preferred ${c.level} course level`] : []),
  ]
  return { code: c.code, score, components, reasons }
}

// Regular courses first, then individually arranged ones; within each, by score, then course
// code (stable). When exploring, or when Q1 was skipped, spread the list: each already-chosen
// course that shares a tag lowers the next one a little. Scores are not changed by `arranged`.
export function rank(courses: Course[], s: Survey) {
  validateSurvey(s)
  const spread = s.exploration_mode === "exploring" || !(s.interests?.length)
  const version = s.interests?.length && courses.some((c) => c.similarity) ? SIMILARITY_SCORING_VERSION : SCORING_VERSION
  const known = {
    req: courses.some((c) => c.fillsRequirement !== null),
    major: courses.some((c) => c.fillsMajorSlot !== null),
    similarity: courses.some((c) => c.similarity),
  }
  const pool = courses.map((c) => ({ c, r: scoreCourse(c, s, known), overlaps: 0, interests: new Set(c.tags.map((t) => t.interest)) }))
  const out: Array<(typeof pool)[number] & { diversity_penalty: number; adjusted_score: number }> = []
  // Update each remaining candidate once per selected course. A selected course
  // contributes at most one overlap even if multiple interest tags match.
  while (pool.length) {
    const adj = (x: (typeof pool)[number]) => x.r.score - (spread ? DIVERSITY_STEP * x.overlaps : 0)
    let best = 0
    const later = (x: (typeof pool)[number]) => (x.c.arranged ? 1 : 0)
    for (let i = 1; i < pool.length; i++) {
      const a = pool[i], b = pool[best]
      if (later(a) !== later(b)) { if (later(a) < later(b)) best = i; continue }
      if (adj(a) > adj(b) || (adj(a) === adj(b) && a.r.code.localeCompare(b.r.code) < 0)) best = i
    }
    const selected = pool.splice(best, 1)[0]
    const penalty = spread ? DIVERSITY_STEP * selected.overlaps : 0
    out.push({ ...selected, diversity_penalty: Math.round(penalty * 1000) / 1000, adjusted_score: Math.round((selected.r.score - penalty) * 1000) / 1000 })
    if (spread && selected.interests.size) {
      for (const candidate of pool) {
        if (candidate.c.tags.some((tag) => selected.interests.has(tag.interest))) candidate.overlaps++
      }
    }
  }
  return out.map((x, i) => ({ rank: i + 1, ...x.r, diversity_penalty: x.diversity_penalty, adjusted_score: x.adjusted_score,
    reasons: [...x.r.reasons, ...(x.diversity_penalty > 0 ? [`Diversity adjustment: -${x.diversity_penalty} for overlap with earlier courses`] : []),
      ...(x.c.arranged ? [ARRANGED_REASON] : [])], scoring_version: version }))
}
