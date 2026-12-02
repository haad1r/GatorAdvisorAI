import "server-only"
import { createHash } from "node:crypto"
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs"
import path from "node:path"
import { z } from "zod"
import registry from "@/data/recommendations/model-registry.json"
import { ARRANGED_COURSES } from "@/lib/engines/recommendations/arranged-courses"
import { ARRANGED_REASON } from "@/lib/engines/recommendations/scoring"
import { interestLabel } from "@/lib/survey"
import { parseArtifactJson, scoreArtifactCourse, validateArtifact, type CompatibleInputs } from "@/lib/ai/recommendations/model-artifact"
import type { Recommendation, RecommendationList, RecommendationExperiment } from "@/lib/api/types"

const name = /^model_logistic_\d{8}_[0-9a-f]{12}$/
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const entry = z.strictObject({
  artifact_sha256: hash, report_sha256: hash, promotion_pr: z.number().int().positive(),
  experiment_id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  approved_by: z.tuple([z.literal("fanggs"), z.literal("SidVal123")]),
  model_review_by: z.literal("haad1r"), data_gate_decision: z.string().min(1).max(500),
})
const registrySchema = z.strictObject({ format: z.literal("model_registry_v1"), models: z.record(z.string().regex(name), entry) }).refine((r) => {
  const experiments = Object.values(r.models).map((m) => m.experiment_id)
  return new Set(experiments).size === experiments.length
}, "Each model promotion needs a distinct experiment id")
export type ModelRegistry = z.infer<typeof registrySchema>
/** Closed vocabulary; scripts/export-events.mjs exports exactly these (a test keeps them in step). */
export const MODEL_FALLBACKS = ["provenance_unavailable", "unapproved", "artifact_unavailable", "schema", "identity", "timestamp", "expired", "incompatible", "features", "reasons", "invalid_json_value", "invalid_output", "timeout", "model_error"] as const
export type ModelFallback = typeof MODEL_FALLBACKS[number]

/** Read at most the cap plus one byte; symlink/path input never comes from a user. */
export function readModelArtifact(version: string, root = process.cwd()): unknown {
  if (!name.test(version)) throw new Error("Invalid artifact name")
  const fd = openSync(path.join(root, "data/recommendations/models", `${version}.json`), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!fstatSync(fd).isFile()) throw new Error("Artifact must be a regular file")
    const buffer = Buffer.alloc(128_001)
    let bytes = 0
    while (bytes < buffer.length) {
      const read = readSync(fd, buffer, bytes, buffer.length - bytes, bytes)
      if (!read) break
      bytes += read
    }
    if (bytes > 128_000) throw new Error("Artifact size limit")
    return parseArtifactJson(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytes)))
  } finally { closeSync(fd) }
}

export function assignedCohort(userId: string, experimentId: string): RecommendationExperiment {
  const digest = createHash("sha256").update(JSON.stringify([experimentId, userId])).digest()
  return { id: experimentId, cohort: digest.readUInt32BE(0) % 5 === 0 ? "holdback" : "model" }
}

/** Exact permutation only. Academic exclusions and the baseline slate are immutable. */
export function assertCandidateSet(before: readonly string[], after: readonly string[]) {
  const wanted = new Set(before)
  if (wanted.size !== before.length || after.length !== before.length || new Set(after).size !== after.length || after.some((id) => !wanted.has(id))) throw new Error("Candidate mismatch")
}

/** Operates on the baseline's displayed slate (max 20), matching logged offline
 * exposure support. No new candidates, registration actions or provider calls.
 */
export function serveRecommendationModel(userId: string, baseline: RecommendationList, options: {
  configured?: string; registry?: unknown; read?: (version: string) => unknown; now?: Date; clock?: () => number; canSign: boolean
}): RecommendationList {
  const configured = options.configured ?? process.env.RECOMMENDATIONS_MODEL
  let experiment: RecommendationExperiment | null = null
  const fallback = (reason: ModelFallback | null): RecommendationList => ({ ...baseline,
    versions: { ...baseline.versions, model: null, experiment, modelFallback: reason } })
  if (!configured || configured === "off") return fallback(null)
  if (!options.canSign) return fallback("provenance_unavailable")
  const parsed = registrySchema.safeParse(options.registry ?? registry)
  const approved = parsed.success && Object.hasOwn(parsed.data.models, configured) ? parsed.data.models[configured] : null
  if (!approved) return fallback("unapproved")
  experiment = assignedCohort(userId, approved.experiment_id)
  if (experiment.cohort === "holdback") return fallback(null)
  const clock = options.clock ?? (() => performance.now())
  const started = clock()
  try {
    let raw: unknown
    try { raw = (options.read ?? readModelArtifact)(configured) } catch { return fallback("artifact_unavailable") }
    const v = baseline.versions
    const expected: CompatibleInputs = {
      scoring_version: v.scoring, feature_version: baseline.capture.featureVersion as CompatibleInputs["feature_version"],
      tag_version: v.tags ?? "", vector_version: v.vectors, arranged_version: v.arranged ?? "",
      survey_version: "survey_v1", interest_list_version: v.interestList ?? "",
      catalog: { catalog_year: v.catalogYear, data: v.data },
    }
    const checked = validateArtifact(raw, expected, options.now ?? new Date())
    if (!checked.ok) return fallback(checked.reason as ModelFallback)
    const a = checked.artifact
    if (a.model_version !== configured || a.artifact_sha256 !== approved.artifact_sha256 || a.evaluation.report_sha256 !== approved.report_sha256 || a.approval?.pr !== approved.promotion_pr) return fallback("unapproved")
    if (baseline.results.length > 20) return fallback("invalid_output")
    const survey = baseline.capture.survey
    const interests = Array.isArray(survey.interests) ? survey.interests : []
    const results: Recommendation[] = baseline.results.map((row) => {
      if (row.eligibility !== "eligible" && row.eligibility !== "conditional") throw new Error("Invalid eligibility")
      const matches = row.capture.tags.filter((t) => interests.includes(t.interest))
      const prediction = scoreArtifactCourse(a, row.capture.features, {
        matchesInterest: matches.length > 0, fillsRequirement: row.slot.fillsRequirement,
        matchesLevel: (survey.course_level === "intro" || survey.course_level === "advanced") && survey.course_level === row.capture.level,
      })
      if (!Number.isFinite(prediction.score) || prediction.score < 0 || prediction.score > 1) throw new Error("Invalid prediction")
      const reasonSource = prediction.reasons.length ? "model" : "course_facts"
      const reasons = prediction.reasons.map((id) => id === "matches_interest"
        ? `Matches your interest in ${matches.map((m) => interestLabel(m.interest)).join(", ")}`
        : id === "counts_toward_requirement" ? "Counts toward a requirement" : `Matches your preferred ${row.capture.level} course level`)
      if (reasonSource === "course_facts") {
        reasons.push(row.eligibility === "eligible" ? "Prerequisite check passed" : "Prerequisite check depends on passing your current courses")
        if (row.slot.fillsRequirement === "yes") reasons.push("Counts toward a requirement")
      }
      if (row.courseCode.toLowerCase() in ARRANGED_COURSES) reasons.push(ARRANGED_REASON)
      return { ...row, score: prediction.score, adjustedScore: prediction.score, components: undefined, diversityPenalty: undefined, reasons, reasonSource }
    })
    results.sort((a, b) => {
      const arranged = Number(a.courseCode.toLowerCase() in ARRANGED_COURSES) - Number(b.courseCode.toLowerCase() in ARRANGED_COURSES)
      return arranged || b.score - a.score || (a.courseCode < b.courseCode ? -1 : a.courseCode > b.courseCode ? 1 : 0)
    })
    assertCandidateSet(baseline.results.map((r) => r.courseCode), results.map((r) => r.courseCode))
    if (clock() - started > 50) return fallback("timeout")
    return { ...baseline, results: results.map((r, i) => ({ ...r, rank: i + 1 })), versions: { ...v, model: a.model_version, experiment, modelFallback: null } }
  } catch { return fallback("model_error") }
}
