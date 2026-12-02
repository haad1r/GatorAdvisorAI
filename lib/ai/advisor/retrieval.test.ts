import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it, vi } from "vitest"
import { parseCsv } from "@/lib/engines/catalog/csv"
import { quantize } from "@/lib/engines/recommendations/vectors"
import { readAdvisorIndex } from "@/lib/server/advisor-index"
import { build } from "../../../scripts/build-advisor-vectors"
import { probe, PROBES } from "../../../scripts/probe-advisor-retrieval"
import { EmbeddingError, embedTexts } from "@/lib/ai/embeddings"
import { DEFAULT_MIN_SIMILARITY, minimumSimilarity } from "./retrieve"

// Synthetic passages and vectors: no key, no network.
const DIMENSIONS = 128
const root = mkdtempSync(join(tmpdir(), "retrieval-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))
for (const dir of ["data/policies", "data/recommendations", "data/advisor"]) mkdirSync(join(root, dir), { recursive: true })

const URL_A = "https://catalog.ufl.edu/UGRD/academic-regulations/a/"
const header = "id,page_title,heading,part,parts,text,catalog_year,source_url,fetched_at"
const row = (id: string, heading: string, part: number, parts: number, text: string, url = URL_A) =>
  `${id},Page,${heading},${part},${parts},"${text}",2026-2027,${url},2026-11-30T00:00:00+00:00`
const passages = [
  row("a-001", "Drops", 1, 2, "ALPHA the rule."),
  row("a-002", "Drops", 2, 2, "The exception to it."),
  row("a-003", "Grades", 1, 1, "BETA grades."),
  row("a-004", "Elsewhere", 1, 1, "ALPHA from another site.", "https://example.com/"),
]
const csvPath = join(root, "data/policies/passages.csv")
writeFileSync(csvPath, `${[header, ...passages].join("\n")}\n`)

/** One axis per marker word; the exception part sits on its own axis. */
const axis = (text: string) => (text.includes("ALPHA") ? 0 : text.includes("BETA") ? 1 : 2)
const vector = (text: string) => Array.from({ length: DIMENSIONS }, (_, i) => (i === axis(text) ? 1 : 0))
const embed = vi.fn(async (texts: string[]) => ({ vectors: texts.map(vector), tokens: 0 }))
const deps = { embed, sleep: async () => {}, log: () => {}, env: { GEMINI_API_KEY: "test-key" } }
const query = quantize(vector("ALPHA"))
const data = join(root, "data")
const search = (minimum = 0.5) => readAdvisorIndex(data)!.search(query, { limit: 4, minimum })

describe("the passage index", () => {
  it("is off until the vectors are built", async () => {
    expect(readAdvisorIndex(data)).toBeNull()
    await build(["--dry-run"], { ...deps, env: {} }, root)
    expect(embed).not.toHaveBeenCalled()
  })

  it("quotes a split section whole, with provenance, only from the catalog, above the threshold", async () => {
    await build(["--dimensions", String(DIMENSIONS)], deps, root)
    await build(["--check"], deps, root)
    expect(embed.mock.calls[0][0][0]).toBe("title: Page: Drops | text: ALPHA the rule.")
    expect(search()).toEqual([
      { key: "a-001", title: "Page: Drops", url: URL_A, fetchedAt: "2026-11-30T00:00:00+00:00", catalogYear: "2026-2027", text: "ALPHA the rule.\nThe exception to it.", score: 1 },
    ])
    expect(search(1.01)).toEqual([])
  })

  it("never searches course descriptions: their vectors are from another model", () => {
    // The committed course vectors, beside these passages: still passages only.
    cpSync("data/recommendations/course-vectors-v2.json", join(data, "recommendations/course-vectors-v2.json"))
    expect(search(-1).map((p) => p.key)).toEqual(["a-001", "a-003"])
  })

  it("turns off when the passages change after the build", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const before = readFileSync(csvPath, "utf8")
    writeFileSync(csvPath, before.replace("BETA grades.", "BETA new grades."))
    expect(readAdvisorIndex(data)).toBeNull()
    await expect(build(["--check"], deps, root)).rejects.toThrow(/passages_changed/)
    writeFileSync(csvPath, before)
    expect(readAdvisorIndex(data)).not.toBeNull()
    warn.mockRestore()
  })

  it("can be probed to choose the threshold", async () => {
    const lines: string[] = []
    const fake = async (texts: string[]) => ({ vectors: texts.map(() => vector("ALPHA")), tokens: 0 })
    await probe([], { embed: fake, log: (l) => lines.push(l), env: { GEMINI_API_KEY: "test-key" } }, root)
    expect(lines.filter((l) => l.startsWith("\n=="))).toHaveLength(PROBES.length)
    expect(lines).toContain("1.000  Page: Drops")
    expect(lines.join()).not.toContain("test-key")
    await expect(probe([], { env: {} }, root)).rejects.toThrow(/GEMINI_API_KEY/)
  })
})

describe("the threshold", () => {
  it("takes a number from 0 to 1, else the default", () => {
    for (const [value, expected] of [["0.7", 0.7], ["0", 0], ["", DEFAULT_MIN_SIMILARITY], ["2", DEFAULT_MIN_SIMILARITY], ["high", DEFAULT_MIN_SIMILARITY]] as const) {
      vi.stubEnv("ADVISOR_MIN_SIMILARITY", value)
      expect(minimumSimilarity()).toBe(expected)
    }
    vi.unstubAllEnvs()
  })
})

describe("the committed passages", () => {
  it("are catalog pages with a date and a size a student can read", () => {
    const rows = parseCsv(readFileSync("data/policies/passages.csv", "utf8").replace(/\r\n/g, "\n")) as Record<string, string>[]
    expect(rows.length).toBeGreaterThan(40)
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
    for (const r of rows) {
      expect(r.source_url).toMatch(/^https:\/\/catalog\.ufl\.edu\/UGRD\/academic-regulations\//)
      expect(Number.isNaN(Date.parse(r.fetched_at))).toBe(false)
      expect(r.text.length).toBeLessThan(3000)
    }
    // The answer must fit what the chat stores even with three of the longest.
    const longest = rows.map((r) => r.text.length).sort((a, b) => b - a).slice(0, 3)
    expect(longest.reduce((a, b) => a + b)).toBeLessThan(9000)
  })
})

describe("the committed policy vectors", () => {
  it("still match the committed passages and load into the index", () => {
    expect(readAdvisorIndex("data")).toMatchObject({ model: "gemini-embedding-2", dimensions: 768 })
  })
})

// Mocked: what the build and the question search send, and how they wait.
describe("the Gemini embedding request", () => {
  const options = { key: "test-key", dimensions: 2 }

  it("asks for a batch at the chosen size, with the key in a header only", async () => {
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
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

  it("builds slowly, waits out a 429, resumes after a daily cap and stops on a hard refusal", async () => {
    const run = (argv: string[], extra: object = {}) => build(["--dimensions", String(DIMENSIONS), "--model", "paced", ...argv], { ...deps, ...extra }, root)
    embed.mockClear()
    await run(["--max-texts", "2"])
    expect(embed.mock.calls.flatMap(([texts]) => texts)).toHaveLength(2)

    embed.mockClear()
    embed.mockRejectedValueOnce(new EmbeddingError("provider_quota", 429, 5000))
    const sleep = vi.fn(async () => {})
    await run(["--batch", "1", "--texts-per-minute", "1"], { sleep })
    // Only the two not yet cached, one of them twice.
    expect(embed).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map((call) => (call as unknown as number[])[0])).toEqual([5000, expect.any(Number)])

    const failing = vi.fn(async () => {
      throw new EmbeddingError("provider_error", 403)
    })
    await expect(build(["--model", "refused", "--dimensions", String(DIMENSIONS)], { ...deps, embed: failing }, root)).rejects.toThrow(/HTTP 403.*Progress is saved/)
    expect(failing).toHaveBeenCalledTimes(1)
    await expect(build(["--model", "keyless", "--dimensions", String(DIMENSIONS)], { ...deps, env: {} }, root)).rejects.toThrow(/GEMINI_API_KEY/)
  })
})
