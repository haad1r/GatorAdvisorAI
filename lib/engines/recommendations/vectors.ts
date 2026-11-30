/*
 * Course and interest vectors for interest matching: the artifact's format,
 * its checks, and the similarity the scorer reads. Pure (no I/O, no network).
 * The artifact is written by scripts/build-course-vectors.ts with an open model
 * run on the builder's machine; serving reads these vectors and needs no model.
 *
 * A model's similarity is NOT a human review: it can raise a course for a picked
 * interest, and it never lowers one (Q2 still needs description_reviewed tags).
 *
 * The scripts import this file directly under Node, so it has no relative imports.
 */
import { createHash } from "node:crypto"
import { z } from "zod"

export const VECTOR_FORMAT = "course_vectors_v2"
/** The advisor's policy passages (scripts/build-advisor-vectors.ts). */
export const POLICY_FORMAT = "policy_vectors_v1"
/*
 * The one model course and interest vectors may come from (MIT license). Vectors
 * from different models can't be compared, so anything else is refused.
 */
export const COURSE_MODEL = {
  name: "bge-small-en-v1.5",
  repo: "Xenova/bge-small-en-v1.5",
  revision: "ea104dacec62c0de699686887e3f920caeb4f3e3",
  dtype: "fp32",
  dimensions: 384,
} as const
/** BGE asks for this instruction on short queries and none on passages. */
export const interestText = (query: string) => `Represent this sentence for searching relevant passages: ${query}`
export const courseText = (name: string, description: string) => (description ? `${name}. ${description}` : name)
/** How the embedded texts are built. Bump it when that changes, so old artifacts stop matching. */
export const TEXT_FORMAT = "bge_v2"
/** The same for the policy passages, which are embedded with Gemini (lib/ai/embeddings.ts). */
export const POLICY_TEXT_FORMAT = "text_v1"
/** int8, each vector scaled so its largest component is 127. Cosine ignores the scale. */
export const QUANTIZATION = "int8_max127"

/*
 * Raw cosines sit in a narrow band that differs by model and by query, so each
 * query is calibrated against the whole catalog: at or below the FLOOR quantile
 * is no match (0), the query's closest course is 1, linear between. A course
 * takes its best query. So few courses reach 1 (one per query), and no query
 * outweighs another because its cosines run higher.
 * Chosen on a small judgement set, not validated. Changing it needs a new scoring version.
 */
export const FLOOR_QUANTILE = 0.9

export const sha256 = (text: string) => createHash("sha256").update(text.replace(/\r\n/g, "\n"), "utf8").digest("hex")
/** Of the interest ids and the queries embedded for them. */
export const interestsSha = (queries: Readonly<Record<string, readonly string[]>>) =>
  sha256(Object.keys(queries).sort().map((id) => [id, ...queries[id]].join("\t")).join("\n"))

export function quantize(vector: number[]): Int8Array {
  const max = vector.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (!(max > 0) || !Number.isFinite(max)) throw new Error("A vector must have a finite, nonzero component")
  return Int8Array.from(vector, (v) => Math.round((v / max) * 127))
}
export const encodeVector = (vector: Int8Array) => Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength).toString("base64")
export function decodeVector(text: string): Int8Array {
  const bytes = Buffer.from(text, "base64")
  return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

export function cosine(a: Int8Array, b: Int8Array) {
  let dot = 0, aa = 0, bb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    aa += a[i] * a[i]
    bb += b[i] * b[i]
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0
}

const Artifact = z.object({
  format: z.literal(VECTOR_FORMAT),
  model: z.string(),
  revision: z.string(),
  dimensions: z.number().int(),
  quantization: z.literal(QUANTIZATION),
  text_format: z.literal(TEXT_FORMAT),
  catalog_sha256: z.string(),
  interest_list_version: z.string(),
  interests_sha256: z.string(),
  interests: z.record(z.string(), z.array(z.string()).min(1)),
  courses: z.record(z.string(), z.string()),
})

export type Similarity = { interest: string; value: number }
export type CourseVectors = {
  /** Names the exact artifact in versions and impression snapshots. */
  version: string
  model: string
  /** The best match among the picked interests; null when this course has no vector. */
  match(courseId: string, picked: readonly string[]): Similarity | null
  /** Every course's calibrated value (0 to 1) for one interest, for review. */
  scores(interestId: string): ReadonlyMap<string, number>
}

/** What the artifact must have been built from to be used now. */
export type Expected = { catalogSha256: string; interestsSha256: string; interestIds: readonly string[]; courseIds: readonly string[] }

export function loadVectors(text: string, expected: Expected): { vectors: CourseVectors } | { reason: string } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { reason: "not_json" }
  }
  const parsed = Artifact.safeParse(json)
  if (!parsed.success) return { reason: "format" }
  const file = parsed.data
  if (file.model !== COURSE_MODEL.name || file.revision !== COURSE_MODEL.revision || file.dimensions !== COURSE_MODEL.dimensions)
    return { reason: "model_changed" }
  if (file.catalog_sha256 !== expected.catalogSha256) return { reason: "catalog_changed" }
  if (file.interests_sha256 !== expected.interestsSha256) return { reason: "interests_changed" }

  const decodeOne = (text: string) => {
    const vector = decodeVector(text)
    return vector.length === file.dimensions && vector.some((v) => v) ? vector : null
  }
  const interests = new Map<string, Int8Array[]>()
  for (const id of expected.interestIds) {
    const queries = Object.hasOwn(file.interests, id) ? file.interests[id].map(decodeOne) : [null]
    if (queries.every((v) => v !== null)) interests.set(id, queries)
  }
  const courses = new Map<string, Int8Array>()
  for (const id of expected.courseIds) {
    const vector = Object.hasOwn(file.courses, id) ? decodeOne(file.courses[id]) : null
    if (vector) courses.set(id, vector)
  }
  // A partial artifact would rank covered and uncovered courses by different methods.
  if (interests.size !== expected.interestIds.length || courses.size !== expected.courseIds.length || !courses.size)
    return { reason: "incomplete" }

  const scored = new Map<string, Map<string, number>>()
  const scores = (interestId: string) => {
    const done = scored.get(interestId)
    if (done) return done
    const queries = interests.get(interestId)
    if (!queries) throw new Error(`Unknown interest ${interestId}`)
    const best = new Map<string, number>()
    for (const query of queries) {
      const cosines = [...courses].map(([id, vector]) => [id, cosine(query, vector)] as const)
      const sorted = Float64Array.from(cosines, ([, c]) => c).sort()
      const floor = sorted[Math.min(sorted.length - 1, Math.floor(FLOOR_QUANTILE * sorted.length))]
      const max = sorted[sorted.length - 1]
      for (const [id, cos] of cosines) {
        const value = max > floor ? (cos - floor) / (max - floor) : cos > floor ? 1 : 0
        const rounded = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
        if (rounded >= (best.get(id) ?? 0)) best.set(id, rounded)
      }
    }
    scored.set(interestId, best)
    return best
  }

  return {
    vectors: {
      version: `vectors_v2.${file.model}.${file.dimensions}.${sha256(text).slice(0, 12)}`,
      model: file.model,
      scores,
      match(courseId, picked) {
        if (!courses.has(courseId)) return null
        let best: Similarity | null = null
        for (const interest of picked) {
          const value = scores(interest).get(courseId)!
          if (!best || value > best.value) best = { interest, value }
        }
        return best
      },
    },
  }
}

const PolicyArtifact = z.object({
  format: z.literal(POLICY_FORMAT),
  model: z.string().regex(/^[a-z0-9.-]+$/),
  dimensions: z.number().int().min(128).max(3072),
  quantization: z.literal(QUANTIZATION),
  text_format: z.literal(POLICY_TEXT_FORMAT),
  passages_sha256: z.string(),
  passages: z.record(z.string(), z.string()),
})

export type PolicyVectors = { model: string; dimensions: number; nearest(query: Int8Array): ReadonlyMap<string, number> }

/** The policy vectors, only if they were built from exactly these passages. */
export function loadPolicyVectors(
  text: string,
  expected: { passagesSha256: string; ids: readonly string[] },
): { vectors: PolicyVectors } | { reason: string } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return { reason: "not_json" }
  }
  const parsed = PolicyArtifact.safeParse(json)
  if (!parsed.success) return { reason: "format" }
  const file = parsed.data
  if (file.passages_sha256 !== expected.passagesSha256) return { reason: "passages_changed" }
  const vectors: [string, Int8Array][] = []
  for (const id of expected.ids) {
    const vector = Object.hasOwn(file.passages, id) ? decodeVector(file.passages[id]) : null
    if (vector?.length !== file.dimensions || !vector.some((v) => v)) return { reason: "incomplete" }
    vectors.push([id, vector])
  }
  if (!vectors.length) return { reason: "incomplete" }
  return {
    vectors: {
      model: file.model,
      dimensions: file.dimensions,
      nearest: (query) => new Map(vectors.map(([id, vector]) => [id, cosine(query, vector)])),
    },
  }
}
