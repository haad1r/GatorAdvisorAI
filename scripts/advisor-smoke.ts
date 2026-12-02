/*
 * Real-model smoke run of the 15 advisor questions (docs/advisor/claim-validation-cases.md, part B).
 * Asks each question of a running server as an already signed-in made-up student, scores the answer
 * automatically and prints a pass/fail table. It prints no answer text, no student data, no cookie
 * and no key: only question ids, answer kinds, notices and verdicts. See docs/advisor/setup.md.
 *
 *   ADVISOR_SMOKE_COOKIE='<Cookie header of the signed-in made-up student>' \
 *     node scripts/advisor-smoke.ts --base-url http://localhost:3000 [--delay 7] [--only B1,B2]
 *
 * Needs Node 22.20 or newer (runs TypeScript directly). The server holds the Gemini key; this script never sees it.
 */
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { CASES, score, summarize, type Answer, type Case, type Row } from "./advisor-smoke-cases.ts"

/** Asks one question in a fresh conversation. Throws an Error with a short, content-free message on failure. */
export type Ask = (question: string) => Promise<Answer>

type Meta = { kind?: Answer["kind"]; notice?: string | null; quotes?: unknown[] } | null

/** One answer as the reply route returns it. */
export function toAnswer(body: { answer?: { content?: unknown; sources?: unknown } } | null): Answer {
  const content = body?.answer?.content
  if (typeof content !== "string") return { content: "", kind: "missing", notice: null, quotes: 0 }
  const meta = (body?.answer?.sources ?? null) as Meta
  const kind = meta?.kind === "ai" || meta?.kind === "engine" || meta?.kind === "unknown" ? meta.kind : "missing"
  return { content, kind, notice: meta?.notice ?? null, quotes: Array.isArray(meta?.quotes) ? meta.quotes.length : 0 }
}

/** Over HTTP, with the student's own session cookie. Nothing it sends or receives is logged. */
export function httpAsk(baseUrl: string, cookie: string): Ask {
  const call = async (path: string, body: object) => {
    const res = await fetch(new URL(path, baseUrl), { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${path.replace(/[0-9a-f-]{36}/, ":id")}`)
    return (await res.json()) as { id?: string; answer?: { content?: unknown; sources?: unknown } }
  }
  return async (question) => {
    const conversation = await call("/api/conversations", { title: "Smoke check" })
    if (typeof conversation.id !== "string") throw new Error("no conversation id")
    return toAnswer(await call(`/api/conversations/${conversation.id}/reply`, { content: question }))
  }
}

export type Options = { only?: string[]; delaySeconds?: number; sleep?: (ms: number) => Promise<void>; log?: (line: string) => void }

export async function runSmoke(ask: Ask, { only, delaySeconds = 7, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log }: Options = {}) {
  const cases: Case[] = CASES.filter((c: Case) => !only || only.includes(c.id))
  const rows: (Row & { error?: string })[] = []
  for (const [i, c] of cases.entries()) {
    // The server allows 10 questions a minute per student.
    if (i > 0 && delaySeconds > 0) await sleep(delaySeconds * 1000)
    try {
      rows.push(score(c, await ask(c.question)))
    } catch (error) {
      rows.push({ id: c.id, question: c.question, kind: "missing", notice: null, show: "fail", not: "review", error: (error as Error).message })
    }
  }
  const mark = (v: string) => v.toUpperCase().padEnd(6)
  log("id   show    not     kind     notice")
  for (const r of rows) log(`${r.id.padEnd(4)} ${mark(r.show)} ${mark(r.not)} ${r.kind.padEnd(8)} ${r.notice ?? "-"}${r.error ? `  (${r.error})` : ""}`)
  const total = summarize(rows)
  log(`\nmust show ${total.shown}/${rows.length} (need ${total.needed}); must not broken ${total.broken}; ${total.review} need a person to read the answer`)
  const fellBack = rows.filter((r) => r.notice).length
  if (fellBack) log(`${fellBack} answers fell back to engine facts with a notice: the model path was not exercised for them. Check the server log reasons.`)
  log(total.pass ? (total.review ? "RESULT: pass so far; read the REVIEW rows" : "RESULT: pass") : "RESULT: FAIL")
  return { rows, ...total }
}

function option(argv: string[], name: string) {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env) {
  const baseUrl = option(argv, "--base-url") ?? "http://localhost:3000"
  const cookie = env.ADVISOR_SMOKE_COOKIE?.trim()
  if (!cookie) throw new Error("Set ADVISOR_SMOKE_COOKIE to the Cookie header of a signed-in made-up student (see docs/advisor/setup.md).")
  const delay = Number(option(argv, "--delay") ?? 7)
  const only = option(argv, "--only")?.split(",").map((s) => s.trim().toUpperCase())
  const result = await runSmoke(httpAsk(baseUrl, cookie), { only, delaySeconds: Number.isFinite(delay) && delay >= 0 ? delay : 7 })
  if (!result.pass) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
