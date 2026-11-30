import "server-only"
import { embedTexts, questionText } from "@/lib/ai/embeddings"
import { quantize } from "@/lib/engines/recommendations/vectors"
import { consumeUsage, recordOverrun } from "@/lib/server/ai-usage"
import type { Found, PassageIndex } from "./passage-index"

/** Most passages offered to the model for one question. */
export const MAX_PASSAGES = 4
/**
 * Below this cosine a passage is not offered, and a question with nothing above
 * it stays "unknown". A starting guess: no real model has been run. Measure with
 * scripts/probe-advisor-retrieval.ts and set ADVISOR_MIN_SIMILARITY.
 */
export const DEFAULT_MIN_SIMILARITY = 0.65

export function minimumSimilarity() {
  const raw = process.env.ADVISOR_MIN_SIMILARITY?.trim()
  const value = Number(raw)
  return raw && value >= 0 && value <= 1 ? value : DEFAULT_MIN_SIMILARITY
}

/**
 * Passages for an already redacted question, counted against the same daily
 * limits as the other calls. Any failure or refusal finds nothing, which leaves
 * the answer as it would be without retrieval.
 */
export async function findPassages(userId: string, question: string, index: PassageIndex): Promise<Found[]> {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) return []
  try {
    const text = questionText(question)
    const reserved = Math.ceil(text.length / 3)
    // requests 0: the question was already counted when its tools were chosen.
    if (!(await consumeUsage(userId, { requests: 0, tokens: reserved })).allowed) return []
    const timeoutMs = Math.min(Number(process.env.GEMINI_TIMEOUT_MS) || 15_000, 10_000)
    const { vectors, tokens } = await embedTexts([text], { key, model: index.model, dimensions: index.dimensions, timeoutMs })
    if (tokens > reserved) await recordOverrun(userId, tokens - reserved).catch(() => console.warn("advisor: couldn't count a token overrun"))
    return index.search(quantize(vectors[0]), { limit: MAX_PASSAGES, minimum: minimumSimilarity() })
  } catch (error) {
    // The kind only: nothing of the question or the key.
    console.warn(`advisor: retrieval failed (${(error as Error)?.name ?? "error"})`)
    return []
  }
}
