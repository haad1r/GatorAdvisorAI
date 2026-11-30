/*
 * Embeds every course (title and description) and the 22 interests with Gemini,
 * and writes data/recommendations/course-vectors-v1.json.
 *
 *   node scripts/build-course-vectors.ts --dry-run          # requests, tokens, cost; sends nothing
 *   node --env-file=.env.local scripts/build-course-vectors.ts
 *   node scripts/build-course-vectors.ts --check            # fail if the committed artifact is stale
 *
 * Options: --batch, --texts-per-minute, --tokens-per-minute, --max-texts (for a
 * daily quota), --model, --dimensions. Stopped runs resume from
 * data/recommendations/course-vectors.cache.jsonl (not committed).
 *
 * Only public catalog text and the interest labels are sent. No student data.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { documentText, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, queryText } from "../lib/ai/embeddings.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { interestsSha, loadVectors, QUANTIZATION, sha256, TEXT_FORMAT, VECTOR_FORMAT } from "../lib/engines/recommendations/vectors.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { INTEREST_GROUPS, INTEREST_LIST_VERSION } from "../lib/survey.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { embedAll, PACE_FLAGS, paceFrom, parseArgs, writeWhole, type Deps } from "./embed-resumable.ts"

export const OUTPUT = "data/recommendations/course-vectors-v1.json"
export const CACHE = "data/recommendations/course-vectors.cache.jsonl"
const CATALOG = "data/catalog/courses.csv"

type Interest = { value: string; label: string }
const interests = (): Interest[] => INTEREST_GROUPS.flatMap((g: { interests: Interest[] }) => g.interests)

export function inputs(csvText: string) {
  const csv = csvText.replace(/\r\n/g, "\n")
  const rows: Record<string, string>[] = parseCsv(csv)
  const courses = [...rows]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((row) => ({ id: row.id, text: documentText(row.name, row.description || row.name) as string }))
  return {
    courses,
    interests: interests().map((i) => ({ id: i.value, text: queryText(i.label) as string })),
    catalogSha256: sha256(csv) as string,
    interestsSha256: interestsSha(interests()) as string,
  }
}

/** One vector per line, so a rebuild after a catalog refresh gives a readable diff. */
function serialize(header: object, interestVectors: [string, string][], courseVectors: [string, string][]) {
  const block = (entries: [string, string][]) => entries.map(([id, v]) => `    ${JSON.stringify(id)}: ${JSON.stringify(v)}`).join(",\n")
  return `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "interests": {\n${block(interestVectors)}\n  },\n  "courses": {\n${block(courseVectors)}\n  }\n}\n`
}

export async function build(argv: string[], deps: Deps = {}, root = process.cwd()) {
  const args = parseArgs(argv.filter((a) => a !== "--check"), [...PACE_FLAGS, "model", "dimensions"])
  const data = inputs(readFileSync(join(root, CATALOG), "utf8"))

  if (argv.includes("--check")) {
    const loaded = loadVectors(readFileSync(join(root, OUTPUT), "utf8"), {
      catalogSha256: data.catalogSha256,
      interestsSha256: data.interestsSha256,
      interestIds: data.interests.map((i) => i.id),
      courseIds: data.courses.map((c) => c.id),
    })
    if (!("vectors" in loaded)) throw new Error(`${OUTPUT} can't be used (${loaded.reason}); run this script`)
    return
  }

  const model: string = args.model ?? EMBEDDING_MODEL
  const dimensions = Number(args.dimensions ?? EMBEDDING_DIMENSIONS)
  if (!Number.isInteger(dimensions) || dimensions < 128 || dimensions > 3072) throw new Error("--dimensions must be 128 to 3072")
  const items = [...data.interests, ...data.courses]
  const vectors = await embedAll(
    items.map((i) => i.text),
    { model, dimensions, cachePath: join(root, CACHE), pace: paceFrom(args), dryRun: args["dry-run"] === "true" },
    deps,
  )
  if (!vectors) return

  const entry = (item: { id: string }, index: number): [string, string] => [item.id, vectors[index]]
  const header = {
    format: VECTOR_FORMAT,
    model,
    dimensions,
    quantization: QUANTIZATION,
    text_format: TEXT_FORMAT,
    catalog: CATALOG,
    catalog_sha256: data.catalogSha256,
    interest_list_version: INTEREST_LIST_VERSION,
    interests_sha256: data.interestsSha256,
    review: "none: model-made matches, not reviewed by a person",
    generator: "scripts/build-course-vectors.ts",
  }
  writeWhole(
    join(root, OUTPUT),
    serialize(
      header,
      data.interests.map(entry),
      data.courses.map((c, i) => entry(c, i + data.interests.length)),
    ),
  )
  ;(deps.log ?? console.log)(`Wrote ${OUTPUT}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  build(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
