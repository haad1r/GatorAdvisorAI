/*
 * Gemini embeddings over plain fetch (batchEmbedContents). No imports, so the
 * offline scripts and the server share it; the key is always passed in and is
 * never logged. Checked against the docs on 2026-11-30:
 * https://ai.google.dev/gemini-api/docs/embeddings and the v1beta discovery file.
 *
 * gemini-embedding-2 has no task_type: the task is written into the text.
 */

export const EMBEDDING_MODEL = "gemini-embedding-2"
export const EMBEDDING_DIMENSIONS = 768
/** Texts per request. The current docs state no limit; 100 has been the API's cap. */
export const MAX_BATCH = 100

export const queryText = (query: string) => `task: search result | query: ${query}`
/** A student's question, matched against documentText() vectors. */
export const questionText = (question: string) => `task: question answering | query: ${question}`
export const documentText = (title: string, text: string) => `title: ${title || "none"} | text: ${text}`

export class EmbeddingError extends Error {
  readonly kind: "timeout" | "provider_quota" | "provider_error"
  readonly status?: number
  readonly retryAfterMs?: number

  // No parameter properties: Node's type stripping can't run them.
  constructor(kind: "timeout" | "provider_quota" | "provider_error", status?: number, retryAfterMs?: number) {
    super(status ? `${kind} (HTTP ${status})` : kind)
    this.kind = kind
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

export type EmbeddingOptions = {
  key: string
  model?: string
  dimensions?: number
  timeoutMs?: number
}

/** One request for up to MAX_BATCH texts; vectors come back in the same order. */
export async function embedTexts(
  texts: string[],
  { key, model = EMBEDDING_MODEL, dimensions = EMBEDDING_DIMENSIONS, timeoutMs = 60_000 }: EmbeddingOptions,
): Promise<{ vectors: number[][]; tokens: number }> {
  if (!texts.length || texts.length > MAX_BATCH) throw new Error(`Send between 1 and ${MAX_BATCH} texts`)
  let res: Response
  let body: unknown
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:batchEmbedContents`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: `models/${model}`,
          content: { parts: [{ text }] },
          embedContentConfig: { outputDimensionality: dimensions },
        })),
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    })
    body = res.ok ? await res.json() : null
  } catch (error) {
    throw new EmbeddingError((error as Error)?.name === "TimeoutError" ? "timeout" : "provider_error")
  }
  if (!res.ok) {
    // The status only: provider error bodies can echo the input.
    const seconds = Number(res.headers.get("retry-after"))
    throw new EmbeddingError(res.status === 429 ? "provider_quota" : "provider_error", res.status, seconds > 0 ? seconds * 1000 : undefined)
  }
  const data = body as { embeddings?: { values?: unknown }[]; usageMetadata?: { promptTokenCount?: number } } | null
  const vectors = data?.embeddings?.map((e) => e?.values)
  const valid =
    vectors?.length === texts.length &&
    vectors.every((v) => Array.isArray(v) && v.length === dimensions && v.every((n) => typeof n === "number" && Number.isFinite(n)))
  if (!valid) throw new EmbeddingError("provider_error")
  return { vectors: vectors as number[][], tokens: data?.usageMetadata?.promptTokenCount ?? 0 }
}
