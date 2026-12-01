import { createHash } from "node:crypto"
import { z } from "zod"

/** RFC 8785 encoder for parsed I-JSON values, following RFC 8785 section 3.2.
 * JSON.stringify supplies ECMAScript primitive encoding; keys are emitted directly
 * in UTF-16 order (rebuilding an object would reorder integer-like keys).
 * A future raw-file loader must also reject duplicate JSON property names.
 */
export function canonicalJson(value: unknown): string {
  const string = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      if (c >= 0xd800 && c <= 0xdbff) {
        const next = text.charCodeAt(++i)
        if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error("Invalid Unicode")
      } else if (c >= 0xdc00 && c <= 0xdfff) throw new Error("Invalid Unicode")
    }
    return JSON.stringify(text)
  }
  const encode = (v: unknown, depth: number): string => {
    if (depth > 30) throw new Error("JSON nesting limit")
    if (v === null || typeof v === "boolean") return JSON.stringify(v)
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw new Error("Non-finite number")
      return JSON.stringify(v)
    }
    if (typeof v === "string") return string(v)
    if (Array.isArray(v)) return `[${Array.from(v, (x) => encode(x, depth + 1)).join(",")}]`
    if (typeof v !== "object" || Object.getPrototypeOf(v) !== Object.prototype) throw new Error("Not I-JSON")
    return `{${Object.keys(v).sort().map((key) => `${string(key)}:${encode((v as Record<string, unknown>)[key], depth + 1)}`).join(",")}}`
  }
  return encode(value, 0)
}

const label = z.string().min(1).max(160)
const digest = z.string().regex(/^[0-9a-f]{64}$/)
const finite = z.number().finite()
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/).refine((s) => {
  const date = new Date(s)
  return Number.isFinite(+date) && date.toISOString().slice(0, 19) === s.slice(0, 19)
})
const preprocessing = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("identity") }),
  z.strictObject({ type: z.literal("standardize"), mean: finite, std: finite.positive() }),
])
const featureIds = ["interest_overlap", "fills_requirement", "level_match"] as const
const reasonIds = ["matches_interest", "counts_toward_requirement", "matches_level"] as const
const compatibility = z.strictObject({
  scoring_version: label, feature_version: z.enum(["features_v1", "features_v3"]), tag_version: label,
  vector_version: label.nullable(), arranged_version: label, survey_version: label, interest_list_version: label,
  catalog: z.strictObject({ catalog_year: label, data: label }),
})
const schema = z.strictObject({
  format: z.literal("model_artifact_v1"), model_version: label, artifact_sha256: digest,
  created_at: instant, training_data_snapshot_at: instant, expires_at: instant,
  dataset: z.strictObject({ dataset_version: label, export_schema_version: z.literal("events_export_v1"), sha256: digest }),
  compatible_inputs: compatibility,
  model: z.strictObject({ family: z.literal("logistic_regression"),
    features: z.array(z.strictObject({ id: z.enum(featureIds), preprocessing })).length(3),
    coefficients: z.array(finite).length(3), intercept: finite }),
  scoring: z.strictObject({ output: z.literal("probability"), range: z.tuple([z.literal(0), z.literal(1)]), order: z.literal("score_desc_then_course_code") }),
  reasons: z.array(z.strictObject({ feature: z.enum(featureIds), reason_id: z.enum(reasonIds), min_contribution: finite.positive() })).max(3),
  evaluation: z.strictObject({ runner_version: label, report_sha256: digest }),
  approval: z.strictObject({ pr: z.number().int().positive() }).optional(),
})
export type ModelArtifact = z.infer<typeof schema>
export type CompatibleInputs = z.infer<typeof compatibility>
export const artifactDigest = (input: Record<string, unknown>) => {
  const payload = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "model_version" && key !== "artifact_sha256"))
  return createHash("sha256").update(canonicalJson(payload)).digest("hex")
}

/** No artifact is loaded or promoted here. Approval evidence is checked separately
 * against a trusted deployment manifest before any future serving activation.
 */
export function validateArtifact(input: unknown, expected: CompatibleInputs, now: Date):
  { ok: true; artifact: ModelArtifact } | { ok: false; reason: string } {
  try {
    // Check Unicode/non-JSON values before schema processing can change them.
    canonicalJson(input)
    const parsed = schema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "schema" }
    const a = parsed.data
    const hash = artifactDigest(a)
    const date = a.created_at.slice(0, 10).replaceAll("-", "")
    if (hash !== a.artifact_sha256 || a.model_version !== `model_logistic_${date}_${hash.slice(0, 12)}`) return { ok: false, reason: "identity" }
    const snapshot = Date.parse(a.training_data_snapshot_at), created = Date.parse(a.created_at), expires = Date.parse(a.expires_at)
    if (!Number.isFinite(+now) || snapshot > created || created > +now) return { ok: false, reason: "timestamp" }
    if (expires !== snapshot + 30 * 86_400_000 || +now >= expires) return { ok: false, reason: "expired" }
    if (canonicalJson(a.compatible_inputs) !== canonicalJson(expected)) return { ok: false, reason: "incompatible" }
    if (a.model.features.some((f, i) => f.id !== featureIds[i])) return { ok: false, reason: "features" }
    const seen = new Set<string>()
    for (const r of a.reasons) {
      if (reasonIds.indexOf(r.reason_id) !== featureIds.indexOf(r.feature) || seen.has(r.reason_id)) return { ok: false, reason: "reasons" }
      seen.add(r.reason_id)
    }
    return { ok: true, artifact: a }
  } catch { return { ok: false, reason: "invalid_json_value" } }
}

/** Reason ids only; the caller renders its own wording, never artifact text.
 * This is not a calibrated probability, approval to register or a serving entry point.
 */
export function scoreArtifactCourse(a: ModelArtifact, features: Record<typeof featureIds[number], number>, facts: {
  matchesInterest: boolean; fillsRequirement: "yes" | "no" | "unknown"; matchesLevel: boolean
}) {
  const contributions = a.model.features.map((f, i) => {
    const raw = features[f.id]
    if (!Number.isFinite(raw) || raw < 0 || raw > 1) throw new Error("Invalid feature")
    const p = f.preprocessing
    const result = a.model.coefficients[i] * (p.type === "identity" ? raw : (raw - p.mean) / p.std)
    if (!Number.isFinite(result)) throw new Error("Invalid contribution")
    return result
  })
  const logit = contributions.reduce((sum, value) => sum + value, a.model.intercept)
  if (!Number.isFinite(logit)) throw new Error("Invalid score")
  const score = logit >= 0 ? 1 / (1 + Math.exp(-logit)) : Math.exp(logit) / (1 + Math.exp(logit))
  const trueFacts = [facts.matchesInterest, facts.fillsRequirement === "yes", facts.matchesLevel]
  const reasons = a.reasons.filter((r) => {
    const i = featureIds.indexOf(r.feature)
    return trueFacts[i] && contributions[i] >= r.min_contribution
  }).map((r) => r.reason_id)
  return { score, reasons }
}

/** Bounded raw JSON decoding with duplicate-key rejection before schema validation. */
export function parseArtifactJson(raw: string, maxBytes = 128_000): unknown {
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new Error("JSON size limit")
  const parsed: unknown = JSON.parse(raw)
  let i = 0
  const space = () => { while (/\s/.test(raw[i] ?? "") && i < raw.length) i++ }
  const string = () => {
    const start = i++
    while (raw[i] !== '"') { if (raw[i] === "\\") i++; i++ }
    i++
    return JSON.parse(raw.slice(start, i)) as string
  }
  const visit = (depth: number) => {
    if (depth > 30) throw new Error("JSON nesting limit")
    space()
    if (raw[i] === "{") {
      i++; space(); const keys = new Set<string>()
      if (raw[i] === "}") { i++; return }
      for (;;) {
        space(); const key = string()
        if (keys.has(key)) throw new Error("Duplicate JSON key")
        keys.add(key); space(); i++; visit(depth + 1); space()
        if (raw[i++] === "}") break
      }
    } else if (raw[i] === "[") {
      i++; space()
      if (raw[i] === "]") { i++; return }
      for (;;) { visit(depth + 1); space(); if (raw[i++] === "]") break }
    } else if (raw[i] === '"') string()
    else while (i < raw.length && !/[\s,}\]]/.test(raw[i])) i++
  }
  visit(0)
  canonicalJson(parsed)
  return parsed
}
