import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it, vi } from "vitest"
import { courseVectors, readCourseVectors, semanticMatchingEnabled } from "@/lib/server/course-vectors"
import { EmbeddingError, embedTexts } from "@/lib/ai/embeddings"
import { build, CACHE, OUTPUT } from "../../../scripts/build-course-vectors"
import { review } from "../../../scripts/review-course-vectors"
import { cosine, decodeVector, encodeVector, quantize } from "./vectors"

// Everything here is synthetic: no key, no network, made-up vectors.
const DIMENSIONS = 128
const root = mkdtempSync(join(tmpdir(), "vectors-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const header = "id,code,name,description"
const rows = Array.from({ length: 30 }, (_, i) => {
  const n = String(i).padStart(2, "0")
  return `aaa10${n},AAA 10${n},Course ${n},"About ${i === 7 ? "AI & Data Science" : `topic ${n}`}, in words."`
})
const writeCatalog = (lines: string[]) => writeFileSync(join(root, "data/catalog/courses.csv"), `${[header, ...lines].join("\n")}\n`)
mkdirSync(join(root, "data/catalog"), { recursive: true })
mkdirSync(join(root, "data/recommendations"), { recursive: true })
cpSync("data/recommendations/course-tags-v1.json", join(root, "data/recommendations/course-tags-v1.json"))
writeCatalog(rows)

/** Deterministic noise, except that the AI texts point the same way. */
function fakeVector(text: string) {
  let seed = [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
  const noise = Array.from({ length: DIMENSIONS }, () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) - 0.5)
  return text.includes("AI & Data Science") ? noise.map((v, i) => v * 0.1 + (i < 8 ? 1 : 0)) : noise
}
const embed = vi.fn(async (texts: string[]) => ({ vectors: texts.map(fakeVector), tokens: texts.length * 10 }))
const run = (argv: string[], extra: object = {}) =>
  build(["--dimensions", String(DIMENSIONS), ...argv], { embed, sleep: async () => {}, log: () => {}, env: { GEMINI_API_KEY: "test-key" }, ...extra }, root)

describe("quantized vectors", () => {
  it("survive base64 and keep their cosine", () => {
    const a = fakeVector("one"), b = fakeVector("two")
    const exact = a.reduce((s, v, i) => s + v * b[i], 0) / Math.sqrt(a.reduce((s, v) => s + v * v, 0) * b.reduce((s, v) => s + v * v, 0))
    expect(cosine(decodeVector(encodeVector(quantize(a))), quantize(b))).toBeCloseTo(exact, 2)
    expect(() => quantize([0, 0])).toThrow()
  })
})

describe("building the artifact", () => {
  it("estimates without a key, sending and writing nothing", async () => {
    const lines: string[] = []
    await run(["--dry-run"], { env: {}, log: (l: string) => lines.push(l) })
    expect(embed).not.toHaveBeenCalled()
    expect(JSON.parse(lines[0])).toMatchObject({ texts: 52, toSend: 52, requests: 1 })
    expect(() => readFileSync(join(root, CACHE))).toThrow()
  })

  it("refuses to start without a key, or on a mistyped flag", async () => {
    await expect(run([], { env: {} })).rejects.toThrow(/GEMINI_API_KEY/)
    await expect(run(["--dryrun"])).rejects.toThrow(/Unknown/)
    expect(embed).not.toHaveBeenCalled()
  })

  it("stops at the daily cap, waits out a 429, and resumes without re-sending", async () => {
    await run(["--batch", "20", "--max-texts", "20"])
    expect(embed).toHaveBeenCalledTimes(1)
    expect(() => readFileSync(join(root, OUTPUT))).toThrow()

    embed.mockClear()
    embed.mockRejectedValueOnce(new EmbeddingError("provider_quota", 429, 5000))
    const sleep = vi.fn(async () => {})
    await run(["--batch", "20", "--texts-per-minute", "20"], { sleep })
    expect(embed.mock.calls.slice(1).flatMap(([t]) => t)).toHaveLength(32)
    expect(sleep).toHaveBeenCalledWith(5000)
    // The pace between batches: 20 texts at 20 a minute.
    expect(sleep.mock.calls.some((call) => (call as unknown as number[])[0] > 50_000)).toBe(true)

    const artifact = JSON.parse(readFileSync(join(root, OUTPUT), "utf8"))
    expect(artifact).toMatchObject({ format: "course_vectors_v1", model: "gemini-embedding-2", dimensions: DIMENSIONS })
    expect(Object.keys(artifact.courses)).toHaveLength(30)
    expect(Object.keys(artifact.interests)).toHaveLength(22)
    expect(JSON.stringify(artifact)).not.toContain("test-key")

    embed.mockClear()
    await run([], { env: {} })
    expect(embed).not.toHaveBeenCalled()
    await run(["--check"])
  })

  it("stops on a refusal retrying can't fix", async () => {
    const failing = vi.fn(async () => {
      throw new EmbeddingError("provider_error", 403)
    })
    await expect(run(["--model", "another-model"], { embed: failing })).rejects.toThrow(/HTTP 403.*Progress is saved/)
    expect(failing).toHaveBeenCalledTimes(1)
  })

  it("prints the best matches for a person to judge", () => {
    const lines: string[] = []
    review(["--interest", "ai_data", "--top", "3"], (l) => lines.push(l), root)
    expect(lines[0]).toContain("not reviewed")
    expect(lines[2]).toMatch(/^AAA 1007 .*score 1\.000/)
    expect(lines).toHaveLength(5)
  })
})

describe("using the artifact", () => {
  const data = join(root, "data")

  it("scores the matching course 1, most courses 0, and takes the best pick", () => {
    const vectors = readCourseVectors(data)!
    expect(vectors.version).toMatch(/^vectors_v1\.gemini-embedding-2\.128\.[0-9a-f]{12}$/)
    expect(vectors.match("aaa1007", ["history_culture_philosophy", "ai_data"])).toEqual({ interest: "ai_data", value: 1 })
    const values = rows.map((_, i) => vectors.match(`aaa10${String(i).padStart(2, "0")}`, ["ai_data"])!.value)
    expect(values.filter((v) => v === 0).length).toBeGreaterThanOrEqual(26)
    expect(values.every((v) => v >= 0 && v <= 1)).toBe(true)
    expect(vectors.match("zzz9999", ["ai_data"])).toBeNull()
  })

  it("is not used once the catalog changes, or when it is partial or damaged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const good = readFileSync(join(root, OUTPUT), "utf8")
    writeCatalog([...rows, 'aaa1099,AAA 1099,New,"Added later."'])
    expect(readCourseVectors(data)).toBeNull()
    await expect(run(["--check"])).rejects.toThrow(/catalog_changed/)
    writeCatalog(rows)

    for (const bad of ["not json", good.replace(/"aaa1003": "[^"]+",\n\s+/, ""), good.replace(/"ai_data": "[^"]+"/, '"ai_data": "AAAA"')]) {
      writeFileSync(join(root, OUTPUT), bad)
      expect(readCourseVectors(data)).toBeNull()
    }
    rmSync(join(root, OUTPUT))
    expect(readCourseVectors(data)).toBeNull()
    writeFileSync(join(root, OUTPUT), good)
    expect(readCourseVectors(data)).not.toBeNull()
    warn.mockRestore()
  })

  it("is off unless the switch says true", () => {
    for (const value of [undefined, "", "1", "false"]) {
      vi.stubEnv("RECOMMENDATIONS_SEMANTIC_INTERESTS", value as string)
      expect(semanticMatchingEnabled()).toBe(false)
      expect(courseVectors()).toBeNull()
    }
    vi.unstubAllEnvs()
  })
})

describe("the embedding request", () => {
  const options = { key: "test-key", dimensions: 2 }

  it("asks for a batch at the chosen size, with the key in a header only", async () => {
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents")
      expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key")
      expect(JSON.parse(init.body as string)).toEqual({
        requests: ["a", "b"].map((text) => ({
          model: "models/gemini-embedding-2",
          content: { parts: [{ text }] },
          embedContentConfig: { outputDimensionality: 2 },
        })),
      })
      return Response.json({ embeddings: [{ values: [1, 0] }, { values: [0, 1] }] })
    })
    vi.stubGlobal("fetch", fetcher)
    expect((await embedTexts(["a", "b"], options)).vectors).toEqual([[1, 0], [0, 1]])
    vi.unstubAllGlobals()
  })

  it("rejects a short or wrong-sized reply, and reports a quota with its wait", async () => {
    for (const reply of [{ embeddings: [] }, { embeddings: [{ values: [1, 0, 0] }] }, {}]) {
      vi.stubGlobal("fetch", async () => Response.json(reply))
      await expect(embedTexts(["a"], options)).rejects.toThrow("provider_error")
    }
    vi.stubGlobal("fetch", async () => new Response("secret echo", { status: 429, headers: { "retry-after": "7" } }))
    await expect(embedTexts(["a"], options)).rejects.toMatchObject({ kind: "provider_quota", retryAfterMs: 7000, message: "provider_quota (HTTP 429)" })
    vi.unstubAllGlobals()
  })
})
