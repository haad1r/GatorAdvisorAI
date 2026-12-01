import "server-only"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { canonicalJson, parseArtifactJson } from "@/lib/ai/recommendations/model-artifact"
import { recommendationEventContext } from "@/lib/recommendation-events"
import type { RecommendationEventBatch, RecommendationList } from "@/lib/api/types"

const key = (value: string | undefined) => value && Buffer.byteLength(value) >= 32 ? value : null
export const provenanceKey = () => key(process.env.RECOMMENDATIONS_PROVENANCE_KEY)
const hash = z.string().regex(/^[0-9a-f]{64}$/)
const proofSchema = z.strictObject({
  v: z.literal(1), issued: z.number().int().nonnegative(), listId: z.uuid(),
  scoring: z.string().min(1).max(160), survey: z.string().nullable(), interests: z.string().nullable(),
  record: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  model: z.string().regex(/^model_logistic_\d{8}_[0-9a-f]{12}$/).nullable(),
  fallback: z.string().max(80).nullable(),
  experiment: z.strictObject({ id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), cohort: z.enum(["model", "holdback"]) }).nullable(),
  items: z.array(z.strictObject({ code: z.string(), rank: z.number().int().min(1).max(20), shown: hash, feedback: hash })).max(20),
})
export type RecommendationProof = z.infer<typeof proofSchema>
const contextHash = (value: unknown) => createHash("sha256").update(canonicalJson(JSON.parse(JSON.stringify(value)))).digest("hex")
const signature = (userId: string, payload: string, secret: string) => createHmac("sha256", secret).update(JSON.stringify([userId, payload])).digest()

export function signRecommendationList(userId: string, list: RecommendationList, now = Date.now()): RecommendationList {
  const secret = provenanceKey()
  if (!secret) return list
  const proof: RecommendationProof = {
    v: 1, issued: now, listId: list.requestId, scoring: list.versions.scoring,
    survey: list.versions.survey, interests: list.versions.interestList, record: Number(list.versions.record),
    model: list.versions.model ?? null, fallback: list.versions.modelFallback ?? null, experiment: list.versions.experiment ?? null,
    items: list.results.map((item) => ({ code: item.courseCode, rank: item.rank,
      shown: contextHash(recommendationEventContext(list, item, true)), feedback: contextHash(recommendationEventContext(list, item, false)) })),
  }
  const parsed = proofSchema.parse(proof)
  const payload = Buffer.from(canonicalJson(parsed)).toString("base64url")
  const token = `${payload}.${signature(userId, payload, secret).toString("base64url")}`
  return { ...list, provenance: token }
}

/** Binds metadata, positions, course identity and contexts to the signed-in owner.
 * Feedback keeps the original model/cohort even after rollback/retraining.
 */
export function verifyRecommendationEvents(userId: string, batch: RecommendationEventBatch, now = Date.now()):
  { ok: true; proof: RecommendationProof | null } | { ok: false } {
  const secret = provenanceKey()
  if (!batch.provenance) {
    // Legacy baseline data is explicitly marked unverified, never silently trusted.
    return !secret && !batch.modelVersion && !batch.experiment && !batch.modelFallback ? { ok: true, proof: null } : { ok: false }
  }
  if (!secret || batch.provenance.length > 16_000) return { ok: false }
  try {
    const parts = batch.provenance.split(".")
    if (parts.length !== 2 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) return { ok: false }
    const [payload, signed] = parts, supplied = Buffer.from(signed, "base64url")
    const secrets = [secret, key(process.env.RECOMMENDATIONS_PROVENANCE_PREVIOUS_KEY)].filter((v): v is string => !!v)
    if (!secrets.some((value) => { const expected = signature(userId, payload, value); return expected.length === supplied.length && timingSafeEqual(expected, supplied) })) return { ok: false }
    const proof = proofSchema.parse(parseArtifactJson(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(payload, "base64url")), 12_000))
    if (proof.issued > now + 60_000 || now - proof.issued > 90 * 86_400_000) return { ok: false }
    if (proof.scoring !== batch.scoringVersion || proof.survey !== (batch.surveyVersion ?? null) || proof.interests !== (batch.interestListVersion ?? null)
      || proof.fallback !== (batch.modelFallback ?? null) || proof.model !== (batch.modelVersion ?? null) || canonicalJson(proof.experiment) !== canonicalJson(batch.experiment ?? null)) return { ok: false }
    for (const event of batch.events) {
      const item = proof.items.find((i) => i.code === event.courseCode)
      if (!item || item.rank !== event.position || event.context?.listId !== proof.listId || contextHash(event.context) !== (event.event === "shown" ? item.shown : item.feedback)) return { ok: false }
      if (event.event === "shown" && batch.requestId !== proof.listId) return { ok: false }
    }
    return { ok: true, proof }
  } catch { return { ok: false } }
}
