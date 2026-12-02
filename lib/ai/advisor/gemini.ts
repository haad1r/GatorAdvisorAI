import "server-only"
import { z } from "zod"

/*
 * The only code that talks to Gemini: the Interactions API over plain fetch,
 * stateless (store: false), no retries. The key stays on the server.
 * https://aistudio.google.com/api-reference/interactions-api
 */

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions"
/** Stable, with no announced shutdown date when this was written (2026-11). Override with GEMINI_MODEL. */
export const DEFAULT_MODEL = "gemini-3.8-flash"

export class ProviderError extends Error {
  constructor(readonly kind: "timeout" | "provider_quota" | "provider_error") {
    super(kind)
  }
}

const Interaction = z.object({
  status: z.string(),
  steps: z
    .array(
      z.object({
        type: z.string(),
        name: z.string().optional(),
        arguments: z.unknown().optional(),
        content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
      })
    )
    .default([]),
  // Optional because the live service has never been seen to send it. A count that is present must still be valid.
  usage: z.object({ total_tokens: z.number().int().nonnegative().optional() }).optional(),
})

export type GeminiRequest = {
  system_instruction: string
  input: { type: "user_input"; content: { type: "text"; text: string }[] }[]
  tools?: { type: "function"; name: string; description: string; parameters: object }[]
  response_format?: { type: "text"; mime_type: "application/json"; schema: object }
  generation_config: { max_output_tokens: number; thinking_level: "low"; tool_choice?: "auto" }
}

export type GeminiResult = {
  status: string
  calls: { name: string; args: unknown }[]
  text: string
  totalTokens: number
  /** True when the service reported no count and totalTokens is a size-based estimate. */
  estimated?: true
}

export type Gemini = (request: GeminiRequest) => Promise<GeminiResult>

export const MAX_PROVIDER_REQUEST_BYTES = 128_000
export const MAX_PROVIDER_RESPONSE_BYTES = 64_000

/** Bound the response before JSON parsing; a provider body is untrusted input. */
async function readProviderBody(response: Response): Promise<{ json: unknown; bytes: number }> {
  const reader = response.body?.getReader()
  if (!reader) throw new ProviderError("provider_error")
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > MAX_PROVIDER_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {})
        throw new ProviderError("provider_error")
      }
      chunks.push(part.value)
    }
  } finally { reader.releaseLock() }
  return { json: JSON.parse(Buffer.concat(chunks).toString("utf8")), bytes: size }
}

/**
 * When the service sends no usage, a deliberately high count so metering errs against the student:
 * one token per two bytes each way, a higher rate than the one used to reserve before the call.
 */
export const estimateTokens = (requestBytes: number, responseBytes: number) => Math.ceil((requestBytes + responseBytes) / 2)

/** null when no key is configured. */
export function geminiClient(): Gemini | null {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) return null
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL
  const configuredTimeout = Number(process.env.GEMINI_TIMEOUT_MS)
  const timeout = Number.isInteger(configuredTimeout) && configuredTimeout > 0 && configuredTimeout <= 60_000 ? configuredTimeout : 15_000

  return async (request) => {
    const payload = JSON.stringify({ model, store: false, ...request })
    if (Buffer.byteLength(payload) > MAX_PROVIDER_REQUEST_BYTES) throw new ProviderError("provider_error")
    let res: Response
    let body: { json: unknown; bytes: number } | null
    try {
      res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: payload,
        signal: AbortSignal.timeout(timeout),
        cache: "no-store",
      })
      body = res.ok ? await readProviderBody(res) : null
    } catch (error) {
      throw new ProviderError((error as Error)?.name === "TimeoutError" ? "timeout" : "provider_error")
    }
    if (!res.ok) {
      // The status only: provider error bodies can echo the prompt.
      console.warn(`advisor: Gemini returned HTTP ${res.status}`)
      throw new ProviderError(res.status === 429 ? "provider_quota" : "provider_error")
    }
    const parsed = Interaction.safeParse(body?.json)
    if (!parsed.success) throw new ProviderError("provider_error")
    const { status, steps, usage } = parsed.data
    const reported = usage?.total_tokens
    // No content, question or key in the log.
    if (reported === undefined) console.warn("advisor: Gemini reported no token usage; tokens estimated from size")
    return {
      status,
      calls: steps.filter((s) => s.type === "function_call").map((s) => ({ name: s.name ?? "", args: s.arguments ?? {} })),
      text: steps
        .filter((s) => s.type === "model_output")
        .flatMap((s) => s.content ?? [])
        .map((c) => (c.type === "text" ? (c.text ?? "") : ""))
        .join(""),
      totalTokens: reported ?? estimateTokens(Buffer.byteLength(payload), body?.bytes ?? 0),
      ...(reported === undefined ? { estimated: true as const } : {}),
    }
  }
}
