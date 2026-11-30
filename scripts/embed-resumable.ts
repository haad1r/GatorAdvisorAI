/*
 * Embeds many texts slowly enough for a rate limit, saving each batch as it
 * arrives so a stopped run resumes where it was. Shared by the vector builders.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
// @ts-expect-error Node requires the extension when stripping types directly.
import { embedTexts, EmbeddingError, MAX_BATCH } from "../lib/ai/embeddings.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { encodeVector, quantize, sha256 } from "../lib/engines/recommendations/vectors.ts"

/** USD per million input tokens for gemini-embedding-2, paid standard tier, 2026-11-30. */
export const PRICE_PER_MILLION = 0.2
/** Defaults low enough for a free-tier project; raise them to your project's limits. */
export const DEFAULTS = { batch: MAX_BATCH as number, textsPerMinute: 90, tokensPerMinute: 25_000, maxTexts: Infinity }
const ATTEMPTS = 5

export type Pace = typeof DEFAULTS
export type Embed = (texts: string[], options: { key: string; model: string; dimensions: number }) => Promise<{ vectors: number[][]; tokens: number }>
export type Deps = { embed?: Embed; sleep?: (ms: number) => Promise<void>; log?: (line: string) => void; env?: Record<string, string | undefined> }

/** About four characters to a token for English text. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4)

/** --name value flags. Unknown flags stop the run, so a typo can't start a real one. */
export function parseArgs(argv: string[], names: string[]) {
  const out: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i].replace(/^--/, "")
    if (flag === "dry-run") out[flag] = "true"
    else if (names.includes(flag) && argv[i + 1] !== undefined) out[flag] = argv[++i]
    else throw new Error(`Unknown or incomplete argument: ${argv[i]}`)
  }
  return out
}

export const PACE_FLAGS = ["batch", "texts-per-minute", "tokens-per-minute", "max-texts"]
export function paceFrom(args: Record<string, string>): Pace {
  const read = (name: string, fallback: number) => {
    if (args[name] === undefined) return fallback
    const value = Number(args[name])
    if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} needs a positive whole number`)
    return value
  }
  return {
    batch: Math.min(MAX_BATCH, read("batch", DEFAULTS.batch)),
    textsPerMinute: read("texts-per-minute", DEFAULTS.textsPerMinute),
    tokensPerMinute: read("tokens-per-minute", DEFAULTS.tokensPerMinute),
    maxTexts: read("max-texts", DEFAULTS.maxTexts),
  }
}

function readCache(path: string) {
  const cache = new Map<string, string>()
  if (!existsSync(path)) return cache
  for (const line of readFileSync(path, "utf8").split("\n")) {
    try {
      const { k, v } = JSON.parse(line)
      if (typeof k === "string" && typeof v === "string") cache.set(k, v)
    } catch {
      // A run killed mid-write leaves a partial line; that text is embedded again.
    }
  }
  return cache
}

function batches(texts: string[], pace: Pace) {
  const out: { texts: string[]; tokens: number }[] = []
  const size = Math.min(pace.batch, pace.textsPerMinute)
  for (const text of texts) {
    const tokens = estimateTokens(text)
    const last = out.at(-1)
    if (last && last.texts.length < size && last.tokens + tokens <= pace.tokensPerMinute) {
      last.texts.push(text)
      last.tokens += tokens
    } else out.push({ texts: [text], tokens })
  }
  return out
}

/** What a run would send, without sending it. */
export function plan(texts: string[], { model, dimensions, cachePath, pace }: { model: string; dimensions: number; cachePath: string; pace: Pace }) {
  const cache = readCache(cachePath)
  const key = (text: string) => sha256(`${model}\n${dimensions}\n${text}`)
  const unique = [...new Set(texts)]
  const missing = unique.filter((t) => !cache.has(key(t)))
  const todo = missing.slice(0, pace.maxTexts)
  const queue = batches(todo, pace)
  const tokens = todo.reduce((n, t) => n + estimateTokens(t), 0)
  return {
    cache,
    key,
    queue,
    summary: {
      texts: unique.length,
      cached: unique.length - missing.length,
      toSend: todo.length,
      requests: queue.length,
      estimatedTokens: tokens,
      estimatedUsd: Math.round((tokens / 1e6) * PRICE_PER_MILLION * 10_000) / 10_000,
      estimatedMinutes: Math.ceil(Math.max(todo.length / pace.textsPerMinute, tokens / pace.tokensPerMinute)),
    },
  }
}

/**
 * Base64 int8 vectors in the order of `texts`, or null when --max-texts or the
 * dry run left some unembedded. Throws when the provider keeps refusing; what
 * arrived before that stays in the cache.
 */
export async function embedAll(
  texts: string[],
  options: { model: string; dimensions: number; cachePath: string; pace: Pace; dryRun: boolean },
  { embed = embedTexts as Embed, sleep = (ms) => new Promise<void>((done) => setTimeout(done, ms)), log = console.log, env = process.env }: Deps = {},
): Promise<string[] | null> {
  const { cache, key, queue, summary } = plan(texts, options)
  log(JSON.stringify({ model: options.model, dimensions: options.dimensions, ...summary }))
  if (options.dryRun) {
    log("Dry run: nothing was sent and nothing was written. Tokens, cost and time are estimates.")
    return null
  }
  const apiKey = env.GEMINI_API_KEY?.trim()
  if (queue.length && !apiKey) throw new Error("Set GEMINI_API_KEY (for example with node --env-file=.env.local), or use --dry-run.")
  mkdirSync(dirname(options.cachePath), { recursive: true })
  // Start on a fresh line in case an earlier run stopped mid-write.
  if (queue.length && existsSync(options.cachePath)) appendFileSync(options.cachePath, "\n")

  for (const [index, batch] of queue.entries()) {
    const started = Date.now()
    let result
    for (let attempt = 1; !result; attempt++) {
      try {
        result = await embed(batch.texts, { key: apiKey!, model: options.model, dimensions: options.dimensions })
      } catch (error) {
        const failed = error instanceof EmbeddingError ? (error as { status?: number; retryAfterMs?: number; message: string }) : null
        const retryable = failed && (failed.status === undefined || failed.status === 429 || failed.status >= 500)
        if (!retryable || attempt >= ATTEMPTS)
          throw new Error(`Stopped at batch ${index + 1} of ${queue.length}: ${(error as Error).message}. Progress is saved; run again to resume.`)
        const wait = failed.retryAfterMs ?? 15_000 * 2 ** attempt
        log(`${failed.message}; waiting ${Math.round(wait / 1000)}s`)
        await sleep(wait)
      }
    }
    const lines = batch.texts.map((text, i) => {
      const k = key(text)
      const v = encodeVector(quantize(result.vectors[i])) as string
      cache.set(k, v)
      return JSON.stringify({ k, v })
    })
    appendFileSync(options.cachePath, `${lines.join("\n")}\n`)
    log(`batch ${index + 1}/${queue.length}: ${batch.texts.length} texts`)
    if (index < queue.length - 1) {
      const gap = 60_000 * Math.max(batch.texts.length / options.pace.textsPerMinute, batch.tokens / options.pace.tokensPerMinute)
      await sleep(Math.max(0, gap - (Date.now() - started)))
    }
  }

  const vectors = texts.map((t) => cache.get(key(t)))
  const left = vectors.filter((v) => !v).length
  if (left) log(`${left} texts are still to embed; run again to resume.`)
  return left ? null : (vectors as string[])
}

/** Writes through a temporary file, so the artifact is always whole. */
export function writeWhole(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, text)
  renameSync(`${path}.tmp`, path)
}
