import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it, vi } from "vitest"
import { courseVectors, readCourseVectors, semanticMatchingEnabled } from "@/lib/server/course-vectors"
import { build, CACHE, inputs, OUTPUT } from "../../../scripts/build-course-vectors"
import { JUDGEMENTS, measure } from "../../../scripts/evaluate-course-vectors"
import { review } from "../../../scripts/review-course-vectors"
import { INTEREST_QUERIES } from "./interest-queries"
import { COURSE_MODEL, cosine, decodeVector, encodeVector, interestsSha, quantize } from "./vectors"

// Everything here is synthetic: no model, no network, made-up vectors.
const DIMENSIONS = COURSE_MODEL.dimensions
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

const QUERIES = Object.values(INTEREST_QUERIES).flat().length
const AI = INTEREST_QUERIES.ai_data

/** Deterministic noise, except that one AI query and one course point the same way. */
function fakeVector(text: string) {
  let seed = [...text].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)
  const noise = Array.from({ length: DIMENSIONS }, () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) - 0.5)
  return text.includes("AI & Data Science") || text.includes(AI[0]) ? noise.map((v, i) => v * 0.1 + (i < 8 ? 1 : 0)) : noise
}
const embed = vi.fn(async (texts: string[]) => texts.map(fakeVector))
const run = (argv: string[], extra: object = {}) => build(argv, { embed, log: () => {}, ...extra }, root)

describe("quantized vectors", () => {
  it("survive base64 and keep their cosine", () => {
    const a = fakeVector("one"), b = fakeVector("two")
    const exact = a.reduce((s, v, i) => s + v * b[i], 0) / Math.sqrt(a.reduce((s, v) => s + v * v, 0) * b.reduce((s, v) => s + v * v, 0))
    expect(cosine(decodeVector(encodeVector(quantize(a))), quantize(b))).toBeCloseTo(exact, 2)
    expect(() => quantize([0, 0])).toThrow()
  })
})

describe("building the artifact", () => {
  it("counts the work without loading a model or writing anything", async () => {
    const lines: string[] = []
    await run(["--dry-run"], { log: (l: string) => lines.push(l) })
    expect(embed).not.toHaveBeenCalled()
    expect(JSON.parse(lines[0])).toMatchObject({ texts: 30 + QUERIES, toEmbed: 30 + QUERIES, dimensions: 384 })
    expect(() => readFileSync(join(root, CACHE))).toThrow()
    await expect(run(["--dryrun"])).rejects.toThrow(/Unknown/)
  })

  it("resumes a stopped run without embedding anything twice", async () => {
    const stopping = vi.fn(async (texts: string[]) => {
      if (stopping.mock.calls.length > 1) throw new Error("stopped")
      return texts.map(fakeVector)
    })
    await expect(run(["--batch", "20"], { embed: stopping })).rejects.toThrow("stopped")
    expect(() => readFileSync(join(root, OUTPUT))).toThrow()

    await run(["--batch", "20"])
    expect(embed.mock.calls.flatMap(([texts]) => texts)).toHaveLength(30 + QUERIES - 20)
    const artifact = JSON.parse(readFileSync(join(root, OUTPUT), "utf8"))
    expect(artifact).toMatchObject({ format: "course_vectors_v2", model: "bge-small-en-v1.5", dimensions: 384, revision: COURSE_MODEL.revision })
    expect(Object.keys(artifact.courses)).toHaveLength(30)
    expect(Object.keys(artifact.interests)).toHaveLength(22)
    expect(artifact.interests.ai_data).toHaveLength(AI.length)

    embed.mockClear()
    await run([])
    expect(embed).not.toHaveBeenCalled()
    await run(["--check"])
  })

  it("gives interests the model's query instruction and courses none", () => {
    const data = inputs(readFileSync(join(root, "data/catalog/courses.csv"), "utf8"))
    expect(data.interests.find((i) => i.id === "ai_data")!.texts[0]).toBe(`Represent this sentence for searching relevant passages: ${AI[0]}`)
    expect(Object.keys(INTEREST_QUERIES).sort()).toEqual(data.interests.map((i) => i.id).sort())
    expect(interestsSha({ ...INTEREST_QUERIES, ai_data: ["reworded"] })).not.toBe(data.interestsSha256)
    expect(data.courses[1].text).toBe("Course 01. About topic 01, in words.")
  })

  it("prints the best matches for a person to judge", () => {
    const lines: string[] = []
    review(["--interest", "ai_data", "--top", String(AI.length)], (l) => lines.push(l), root)
    expect(lines[0]).toContain("not reviewed")
    // Each query's closest course is a 1, so the match is among the first AI.length lines.
    expect(lines.slice(3).join("\n")).toMatch(/AAA 1007 +score 1\.000/)
    expect(lines).toHaveLength(3 + AI.length)
  })
})

describe("the committed artifact", () => {
  it("matches the committed catalog, interest list and model", async () => {
    await build(["--check"], {}, process.cwd())
  })
})

describe("using the artifact", () => {
  const data = join(root, "data")

  it("scores the matching course 1, most courses low, and takes the best pick", () => {
    const vectors = readCourseVectors(data)!
    expect(vectors.version).toMatch(/^vectors_v2\.bge-small-en-v1\.5\.384\.[0-9a-f]{12}$/)
    expect(vectors.match("aaa1007", ["history_culture_philosophy", "ai_data"])).toEqual({ interest: "ai_data", value: 1 })
    const values = rows.map((_, i) => vectors.match(`aaa10${String(i).padStart(2, "0")}`, ["ai_data"])!.value)
    expect(values.filter((v) => v === 1).length).toBeLessThanOrEqual(AI.length)
    expect(values.filter((v) => v === 0).length).toBeGreaterThanOrEqual(18)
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

    for (const bad of [good.replace('"bge-small-en-v1.5"', '"gemini-embedding-2"'), "not json", good.replace(/"aaa1003": "[^"]+",\n\s+/, ""), good.replace(/"ai_data": \[[^\]]+\]/, '"ai_data": ["AAAA"]')]) {
      writeFileSync(join(root, OUTPUT), bad)
      expect(readCourseVectors(data)).toBeNull()
    }
    rmSync(join(root, OUTPUT))
    expect(readCourseVectors(data)).toBeNull()
    writeFileSync(join(root, OUTPUT), good)
    expect(readCourseVectors(data)).not.toBeNull()
    warn.mockRestore()
  })

  it("is on unless the switch says otherwise", () => {
    for (const value of [undefined, "", "true", " TRUE "]) {
      vi.stubEnv("RECOMMENDATIONS_SEMANTIC_INTERESTS", value as string)
      expect(semanticMatchingEnabled()).toBe(true)
    }
    for (const value of ["false", "0", "off", "flase"]) {
      vi.stubEnv("RECOMMENDATIONS_SEMANTIC_INTERESTS", value)
      expect(semanticMatchingEnabled()).toBe(false)
      expect(courseVectors()).toBeNull()
    }
    vi.unstubAllEnvs()
  })
})

describe("the interest judgement set", () => {
  it("names real courses for every interest, with no course on both sides", () => {
    const ids = new Set(inputs(readFileSync("data/catalog/courses.csv", "utf8")).courses.map((c) => c.id))
    const judged: Record<string, { relevant: string[]; irrelevant: string[] }> = JSON.parse(readFileSync(JUDGEMENTS, "utf8")).interests
    expect(Object.keys(judged).sort()).toEqual(Object.keys(INTEREST_QUERIES).sort())
    for (const { relevant, irrelevant } of Object.values(judged)) {
      const all = [...relevant, ...irrelevant]
      expect(all.filter((id) => !ids.has(id))).toEqual([])
      expect(new Set(all).size).toBe(all.length)
    }
  })

  it("is measured without letting a tie-break order help", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `c${i}`)
    // 30 courses tie at the top: each has a 20 in 30 chance of the first 20 places.
    const tied = measure(ids, (id) => (Number(id.slice(1)) < 30 ? 1 : 0), { relevant: ["c0", "c29"], irrelevant: ["c39"] })
    expect(tied.recall20).toBeCloseTo(2 / 3)
    expect(tied).toMatchObject({ recall100: 1, medianRank: 15.5, irrelevant100: 1, tiedFirst: 30 })
  })
})
