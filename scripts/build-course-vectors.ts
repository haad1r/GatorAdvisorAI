/*
 * Embeds every course (title and description) and each of the 22 interests' queries
 * with an open model run on this machine, and writes data/recommendations/course-vectors-v2.json.
 * No key, no cost, and no text leaves the machine.
 *
 *   npm ci --prefix tools/embed                      # once: the model runtime
 *   node scripts/build-course-vectors.ts --dry-run   # what would be embedded
 *   node scripts/build-course-vectors.ts
 *   node scripts/build-course-vectors.ts --check     # fail if the committed artifact is stale
 *
 * Options: --batch (texts at a time, default 32). A stopped run resumes from
 * data/recommendations/course-vectors.local.cache.jsonl (not committed).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { COURSE_MODEL, courseText, encodeVector, interestsSha, interestText, loadVectors, QUANTIZATION, quantize, sha256, TEXT_FORMAT, VECTOR_FORMAT } from "../lib/engines/recommendations/vectors.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { INTEREST_GROUPS, INTEREST_LIST_VERSION } from "../lib/survey.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { INTEREST_QUERIES } from "../lib/engines/recommendations/interest-queries.ts"

export const OUTPUT = "data/recommendations/course-vectors-v2.json"
export const CACHE = "data/recommendations/course-vectors.local.cache.jsonl"
const CATALOG = "data/catalog/courses.csv"
const BATCH = 32

type Interest = { value: string; label: string }
const interests = (): Interest[] => INTEREST_GROUPS.flatMap((g: { interests: Interest[] }) => g.interests)

export type Embed = (texts: string[]) => Promise<number[][]>
export type Deps = { embed?: Embed; log?: (line: string) => void }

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

export function inputs(csvText: string) {
  const csv = csvText.replace(/\r\n/g, "\n")
  const rows: Record<string, string>[] = parseCsv(csv)
  const courses = [...rows]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((row) => ({ id: row.id, text: courseText(row.name, row.description) as string }))
  return {
    courses,
    interests: interests().map((i) => {
      const queries: readonly string[] | undefined = INTEREST_QUERIES[i.value]
      if (!queries?.length) throw new Error(`No queries for ${i.value}`)
      return { id: i.value, texts: queries.map((q) => interestText(q) as string) }
    }),
    catalogSha256: sha256(csv) as string,
    interestsSha256: interestsSha(INTEREST_QUERIES) as string,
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

/** The real model, from the separate tools/embed package. */
async function localModel(root: string): Promise<Embed> {
  try {
    const { loadModel } = await import(/* @vite-ignore */ pathToFileURL(join(root, "tools/embed/model.mjs")).href)
    return await loadModel(COURSE_MODEL)
  } catch (error) {
    throw new Error(`Couldn't load the local model (${(error as Error).message}). Run: npm ci --prefix tools/embed`)
  }
}

/** One vector per line, so a rebuild after a catalog refresh gives a readable diff. */
function serialize(header: object, interestVectors: [string, string[]][], courseVectors: [string, string][]) {
  const block = (entries: [string, string | string[]][]) => entries.map(([id, v]) => `    ${JSON.stringify(id)}: ${JSON.stringify(v)}`).join(",\n")
  return `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "interests": {\n${block(interestVectors)}\n  },\n  "courses": {\n${block(courseVectors)}\n  }\n}\n`
}

export async function build(argv: string[], { embed, log = console.log }: Deps = {}, root = process.cwd()) {
  const args = parseArgs(argv.filter((a) => a !== "--check"), ["batch"])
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

  const size = Number(args.batch ?? BATCH)
  if (!Number.isInteger(size) || size < 1) throw new Error("--batch needs a positive whole number")
  const key = (text: string) => sha256(`${COURSE_MODEL.repo}\n${COURSE_MODEL.revision}\n${COURSE_MODEL.dtype}\n${text}`) as string
  const cachePath = join(root, CACHE)
  const cache = readCache(cachePath)
  const unique = [...new Set([...data.interests.flatMap((i) => i.texts), ...data.courses.map((c) => c.text)])]
  const todo = unique.filter((t) => !cache.has(key(t)))
  log(JSON.stringify({ model: COURSE_MODEL.repo, dimensions: COURSE_MODEL.dimensions, texts: unique.length, cached: unique.length - todo.length, toEmbed: todo.length }))
  if (args["dry-run"]) {
    log("Dry run: no model was loaded and nothing was written.")
    return
  }

  if (todo.length) {
    const model = embed ?? (await localModel(root))
    mkdirSync(dirname(cachePath), { recursive: true })
    // Start on a fresh line in case an earlier run stopped mid-write.
    if (existsSync(cachePath)) appendFileSync(cachePath, "\n")
    // Similar lengths together: less padding, so a faster run.
    const queue = [...todo].sort((a, b) => a.length - b.length)
    for (let at = 0; at < queue.length; at += size) {
      const batch = queue.slice(at, at + size)
      const vectors = await model(batch)
      if (vectors.length !== batch.length || vectors.some((v) => v.length !== COURSE_MODEL.dimensions))
        throw new Error("The model returned the wrong number or size of vectors")
      const lines = batch.map((text, i) => {
        const k = key(text)
        const v = encodeVector(quantize(vectors[i])) as string
        cache.set(k, v)
        return JSON.stringify({ k, v })
      })
      appendFileSync(cachePath, `${lines.join("\n")}\n`)
      if (at % (size * 20) === 0 || at + size >= queue.length) log(`embedded ${Math.min(at + size, queue.length)}/${queue.length}`)
    }
  }

  const vector = (text: string) => cache.get(key(text))!
  const header = {
    format: VECTOR_FORMAT,
    model: COURSE_MODEL.name,
    source: COURSE_MODEL.repo,
    revision: COURSE_MODEL.revision,
    dtype: COURSE_MODEL.dtype,
    dimensions: COURSE_MODEL.dimensions,
    quantization: QUANTIZATION,
    text_format: TEXT_FORMAT,
    catalog: CATALOG,
    catalog_sha256: data.catalogSha256,
    interest_list_version: INTEREST_LIST_VERSION,
    interests_sha256: data.interestsSha256,
    review: "none: model-made matches, not reviewed by a person",
    generator: "scripts/build-course-vectors.ts",
  }
  const path = join(root, OUTPUT)
  mkdirSync(dirname(path), { recursive: true })
  // Through a temporary file, so the artifact is always whole.
  writeFileSync(`${path}.tmp`, serialize(header, data.interests.map((i) => [i.id, i.texts.map(vector)]), data.courses.map((c) => [c.id, vector(c.text)])))
  renameSync(`${path}.tmp`, path)
  log(`Wrote ${OUTPUT}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  build(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
