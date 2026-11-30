/*
 * Embeds the regulation passages the advisor can quote (data/policies/passages.csv)
 * with Gemini and writes data/advisor/policy-vectors-v1.json. Questions are
 * embedded with the same model at answer time. (The course vectors for
 * recommendations come from a different, local model and are not searched.)
 *
 *   node scripts/build-advisor-vectors.ts --dry-run
 *   node --env-file=.env.local scripts/build-advisor-vectors.ts
 *   node scripts/build-advisor-vectors.ts --check
 *
 * Only public catalog text is sent. Options: --model, --dimensions, --batch,
 * --texts-per-minute, --tokens-per-minute, --max-texts. Stopped runs resume.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { documentText, EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "../lib/ai/embeddings.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { loadPolicyVectors, POLICY_FORMAT, POLICY_TEXT_FORMAT, QUANTIZATION, sha256 } from "../lib/engines/recommendations/vectors.ts"
// @ts-expect-error Node requires the extension when stripping types directly.
import { embedAll, PACE_FLAGS, paceFrom, parseArgs, writeWhole, type Deps } from "./embed-resumable.ts"

export const OUTPUT = "data/advisor/policy-vectors-v1.json"
export const CACHE = "data/advisor/policy-vectors.cache.jsonl"
const PASSAGES = "data/policies/passages.csv"

export function inputs(csvText: string) {
  const csv = csvText.replace(/\r\n/g, "\n")
  const rows: Record<string, string>[] = parseCsv(csv)
  return {
    passages: rows.map((row) => ({
      id: row.id,
      text: documentText(row.heading ? `${row.page_title}: ${row.heading}` : row.page_title, row.text) as string,
    })),
    passagesSha256: sha256(csv) as string,
  }
}

export async function build(argv: string[], deps: Deps = {}, root = process.cwd()) {
  const args = parseArgs(argv.filter((a) => a !== "--check"), [...PACE_FLAGS, "model", "dimensions"])
  const data = inputs(readFileSync(join(root, PASSAGES), "utf8"))

  if (argv.includes("--check")) {
    const loaded = loadPolicyVectors(readFileSync(join(root, OUTPUT), "utf8"), {
      passagesSha256: data.passagesSha256,
      ids: data.passages.map((p) => p.id),
    })
    if (!("vectors" in loaded)) throw new Error(`${OUTPUT} can't be used (${loaded.reason}); run this script`)
    return
  }

  const model: string = args.model ?? EMBEDDING_MODEL
  const dimensions = Number(args.dimensions ?? EMBEDDING_DIMENSIONS)
  if (!Number.isInteger(dimensions) || dimensions < 128 || dimensions > 3072) throw new Error("--dimensions must be 128 to 3072")
  const vectors = await embedAll(
    data.passages.map((p) => p.text),
    { model, dimensions, cachePath: join(root, CACHE), pace: paceFrom(args), dryRun: args["dry-run"] === "true" },
    deps,
  )
  if (!vectors) return

  const header = {
    format: POLICY_FORMAT,
    model,
    dimensions,
    quantization: QUANTIZATION,
    text_format: POLICY_TEXT_FORMAT,
    input: PASSAGES,
    passages_sha256: data.passagesSha256,
    generator: "scripts/build-advisor-vectors.ts",
  }
  const lines = data.passages.map((p, i) => `    ${JSON.stringify(p.id)}: ${JSON.stringify(vectors[i])}`)
  writeWhole(join(root, OUTPUT), `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "passages": {\n${lines.join(",\n")}\n  }\n}\n`)
  ;(deps.log ?? console.log)(`Wrote ${OUTPUT}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  build(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
