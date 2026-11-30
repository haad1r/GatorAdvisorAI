/*
 * Prints the courses the vectors match best for each interest, so a person can
 * judge them. Offline.
 *
 *   node scripts/review-course-vectors.ts [--top 10] [--interest ai_data]
 *
 * "score" is the similarity the ranker blends in (0 to 1), and "subject" says
 * whether the subject tags, the main signal, already have the interest. This is
 * similarity alone; scripts/evaluate-course-vectors.ts measures it with the tags.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { loadVectors } from "../lib/engines/recommendations/vectors.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { inputs, OUTPUT, parseArgs } from "./build-course-vectors.ts"

export function review(argv: string[], log: (line: string) => void = console.log, root = process.cwd()) {
  const args = parseArgs(argv, ["top", "interest"])
  const top = Number(args.top ?? 10)
  if (!Number.isInteger(top) || top < 1) throw new Error("--top needs a positive whole number")
  const csv = readFileSync(join(root, "data/catalog/courses.csv"), "utf8")
  const data = inputs(csv)
  const text = readFileSync(join(root, OUTPUT), "utf8")
  const loaded = loadVectors(text, {
    catalogSha256: data.catalogSha256,
    interestsSha256: data.interestsSha256,
    interestIds: data.interests.map((i: { id: string }) => i.id),
    courseIds: data.courses.map((c: { id: string }) => c.id),
  })
  if (!("vectors" in loaded)) throw new Error(`${OUTPUT} can't be used (${loaded.reason})`)
  const { vectors } = loaded
  const courses = new Map<string, Record<string, string>>(parseCsv(csv.replace(/\r\n/g, "\n")).map((row: Record<string, string>) => [row.id, row]))
  const tags: Record<string, string[]> = JSON.parse(readFileSync(join(root, "data/recommendations/course-tags-v1.json"), "utf8")).courses

  const wanted = data.interests.map((i: { id: string }) => i.id).filter((id: string) => !args.interest || id === args.interest)
  if (!wanted.length) throw new Error(`Unknown interest ${args.interest}`)
  log(`${vectors.version} (model-made, not reviewed)`)
  for (const interest of wanted) {
    log(`\n== ${interest}`)
    const scores = [...vectors.scores(interest)]
    log(`catalog: ${scores.filter(([, v]) => v > 0).length} courses above 0, ${scores.filter(([, v]) => v === 1).length} at 1`)
    const best = scores.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, top)
    for (const [id, score] of best) {
      const course = courses.get(id)!
      const subject = tags[id]?.includes(interest) ? "yes" : "no"
      log(`${course.code.padEnd(10)} score ${score.toFixed(3)}  subject ${subject.padEnd(3)}  ${course.name}`)
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    review(process.argv.slice(2))
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = 1
  }
}
