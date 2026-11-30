/*
 * Measures interest matching against data/recommendations/interest-judgements-v1.json,
 * a small fixed set of obviously relevant and irrelevant courses per interest,
 * written by an AI assistant from titles. It is not a human review and says
 * nothing about what students like. Offline.
 *
 *   node scripts/evaluate-course-vectors.ts [--interest ai_data]
 *
 * Each interest ranks the whole catalog three ways: by subject tags, by model
 * similarity, and by the blend the scorer uses. Ties get the average over every
 * order of the tied courses, so the course-code tie-break neither helps nor hurts.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { loadVectors } from "../lib/engines/recommendations/vectors.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { blendInterest } from "../lib/engines/recommendations/scoring.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { inputs, OUTPUT, parseArgs } from "./build-course-vectors.ts"

export const JUDGEMENTS = "data/recommendations/interest-judgements-v1.json"
export type Judged = { relevant: string[]; irrelevant: string[] }
export type Metrics = { recall20: number; recall100: number; medianRank: number; irrelevant100: number; tiedFirst: number }

/** How one ordering of the catalog (higher score first) does on one interest's judged courses. */
export function measure(ids: readonly string[], score: (id: string) => number, judged: Judged): Metrics {
  const counts = new Map<number, number>()
  for (const id of ids) counts.set(score(id), (counts.get(score(id)) ?? 0) + 1)
  // For each score: how many courses rank above it, and how many share it.
  const groups = new Map<number, { above: number; size: number }>()
  let above = 0
  for (const value of [...counts.keys()].sort((a, b) => b - a)) {
    groups.set(value, { above, size: counts.get(value)! })
    above += counts.get(value)!
  }
  const inTop = (id: string, k: number) => {
    const g = groups.get(score(id))!
    return Math.min(1, Math.max(0, (k - g.above) / g.size))
  }
  const sum = (list: string[], k: number) => list.reduce((n, id) => n + inTop(id, k), 0)
  const ranks = judged.relevant.map((id) => groups.get(score(id))!).map((g) => g.above + (g.size + 1) / 2).sort((a, b) => a - b)
  const middle = Math.floor(ranks.length / 2)
  return {
    recall20: sum(judged.relevant, 20) / judged.relevant.length,
    recall100: sum(judged.relevant, 100) / judged.relevant.length,
    medianRank: ranks.length % 2 ? ranks[middle] : (ranks[middle - 1] + ranks[middle]) / 2,
    irrelevant100: sum(judged.irrelevant, 100),
    tiedFirst: groups.get(Math.max(...counts.keys()))!.size,
  }
}

export function mean(all: Metrics[]): Metrics {
  const of = (key: keyof Metrics) => all.reduce((n, m) => n + m[key], 0) / all.length
  return { recall20: of("recall20"), recall100: of("recall100"), medianRank: of("medianRank"), irrelevant100: of("irrelevant100"), tiedFirst: of("tiedFirst") }
}

export const format = (m: Metrics) =>
  `r@20 ${m.recall20.toFixed(2)}  r@100 ${m.recall100.toFixed(2)}  median rank ${String(Math.round(m.medianRank)).padStart(4)}  irrelevant@100 ${m.irrelevant100.toFixed(1)}  tied first ${Math.round(m.tiedFirst)}`

export function evaluate(argv: string[], log: (line: string) => void = console.log, root = process.cwd()) {
  const args = parseArgs(argv, ["interest"])
  const data = inputs(readFileSync(join(root, "data/catalog/courses.csv"), "utf8"))
  const ids: string[] = data.courses.map((c: { id: string }) => c.id)
  const loaded = loadVectors(readFileSync(join(root, OUTPUT), "utf8"), {
    catalogSha256: data.catalogSha256,
    interestsSha256: data.interestsSha256,
    interestIds: data.interests.map((i: { id: string }) => i.id),
    courseIds: ids,
  })
  if (!("vectors" in loaded)) throw new Error(`${OUTPUT} can't be used (${loaded.reason})`)
  const tags: Record<string, string[]> = JSON.parse(readFileSync(join(root, "data/recommendations/course-tags-v1.json"), "utf8")).courses
  const judgements: Record<string, Judged> = JSON.parse(readFileSync(join(root, JUDGEMENTS), "utf8")).interests

  const wanted = Object.keys(judgements).filter((id) => !args.interest || id === args.interest)
  if (!wanted.length) throw new Error(`Unknown interest ${args.interest}`)
  log(`${loaded.vectors.version} against ${JUDGEMENTS} (an AI assistant's judgement, not a human review)`)
  const results: Record<"tags" | "similarity" | "blend", Metrics[]> = { tags: [], similarity: [], blend: [] }
  for (const interest of wanted) {
    const similarity = loaded.vectors.scores(interest)
    const share = (id: string) => (tags[id]?.includes(interest) ? 1 / tags[id].length : 0)
    const orderings = {
      tags: share,
      similarity: (id: string) => similarity.get(id)!,
      blend: (id: string) => blendInterest(share(id), similarity.get(id)!),
    }
    log(`\n== ${interest}`)
    for (const name of ["tags", "similarity", "blend"] as const) {
      const m = measure(ids, orderings[name], judgements[interest])
      results[name].push(m)
      log(`${name.padEnd(10)} ${format(m)}`)
    }
  }
  log(`\n== mean of ${wanted.length}`)
  for (const name of ["tags", "similarity", "blend"] as const) log(`${name.padEnd(10)} ${format(mean(results[name]))}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    evaluate(process.argv.slice(2))
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
}
