import { describe, expect, it } from "vitest"
import { COURSE_TAGS } from "./course-tags"
import { courseFeatures } from "./features"
import { ARRANGED_REASON, rank, scoreCourse, SCORING_VERSION, SIMILARITY_SCORING_VERSION, SIMILARITY_SHARE, type Course } from "./scoring"

const course = (code: string, interest: string): Course => ({
  code, level: "intro", fillsRequirement: true, fillsMajorSlot: false,
  tags: [{ interest, source: "description_reviewed" }],
})

describe("model-based interest similarity", () => {
  const defaultTag = (c: Course): Course => ({ ...c, tags: c.tags.map((t) => ({ ...t, source: "subject_default" })) })
  const withSimilarity = (c: Course, value: number): Course => ({ ...c, similarity: { interest: "ai_data", value } })
  const survey = { interests: ["ai_data"] }

  const settled = { ...survey, exploration_mode: "settled" as const }
  const tagged = (code: string, value: number | null) => ({ ...defaultTag(course(code, "ai_data")), similarity: value === null ? null : { interest: "ai_data", value } })
  const untagged = (code: string, value: number) => withSimilarity(defaultTag(course(code, "art")), value)

  it("blends a small share of similarity into the tag match, with the same weights", () => {
    expect(scoreCourse(tagged("AAA 1000", 0.6), survey).components).toEqual({ interest: 0.16, req: 0.5 })
    const scored = scoreCourse(untagged("AAA 1000", 0.6), survey)
    expect(scored.components).toEqual({ interest: 0.015, req: 0.5 })
    expect(scored.reasons).toContain("Small boost from a model-based match (not reviewed) to your interest in ai_data")
    expect(scoreCourse(tagged("AAA 1000", 0.6), survey).reasons).toContain("Matches your interest in ai_data")
    expect(scoreCourse(untagged("AAA 1000", 0), survey).reasons).not.toEqual(expect.arrayContaining([expect.stringContaining("model-based")]))
  })
  it("never lets similarity alone put an untagged match above a tag match", () => {
    // The weakest tag match: one of two tags, and no similarity at all.
    const half = tagged("ZZZ 1000", 0)
    half.tags.push({ interest: "music", source: "subject_default" })
    const rows = rank([untagged("AAA 1000", 1), { ...untagged("BBB 1000", 1), tags: [] }, half], settled)
    expect(rows[0].code).toBe("ZZZ 1000")
    // Up to five tags per course keeps that true; the committed tags stay within it.
    expect((1 - SIMILARITY_SHARE) / 5).toBeGreaterThan(SIMILARITY_SHARE)
    expect(Math.max(...Object.values(COURSE_TAGS).map((tags) => tags.length))).toBeLessThanOrEqual(5)
  })
  it("breaks ties between tag matches, and a course without a vector earns nothing for it", () => {
    const rows = rank([tagged("AAA 1000", null), tagged("BBB 1000", 0.2), tagged("CCC 1000", 0.9)], settled)
    expect(rows.map((r) => r.code)).toEqual(["CCC 1000", "BBB 1000", "AAA 1000"])
    expect(rows[2].components.interest).toBe(0.145)
  })
  it("gives the candidate model the same blended value", () => {
    const half = { level: "intro" as const, fillsRequirement: true, tags: defaultTag(course("AAA 1000", "ai_data")).tags }
    expect(courseFeatures({ ...half, similarity: { interest: "ai_data", value: 1 } }, survey).interest_overlap).toBe(1)
    expect(courseFeatures({ ...half, similarity: null }, survey, true).interest_overlap).toBeCloseTo(0.85)
    expect(courseFeatures({ ...half, similarity: null }, survey).interest_overlap).toBe(1)
  })
  it("never lowers a score: only a reviewed tag does", () => {
    const s = { interests: ["ai_data"], lower_interest_topics: ["art"] }
    expect(scoreCourse(untagged("AAA 1000", 0), s).components.interest).toBe(0)
    expect(scoreCourse(withSimilarity(course("AAA 1000", "art"), 0), s).components.interest).toBe(-0.17)
    // With nothing picked there is nothing to be similar to.
    const skipped = { lower_interest_topics: ["art"] }
    expect(scoreCourse(withSimilarity(course("AAA 1000", "art"), 1), skipped)).toEqual(scoreCourse(course("AAA 1000", "art"), skipped))
  })
  it("names the scoring version only when similarity was used", () => {
    const rows = rank([withSimilarity(course("AAA 1000", "art"), 1)], survey)
    expect(rows[0].scoring_version).toBe(SIMILARITY_SCORING_VERSION)
    expect(rank([withSimilarity(course("AAA 1000", "art"), 1)], {})[0].scoring_version).toBe(SCORING_VERSION)
    expect(rank([{ ...course("AAA 1000", "art"), similarity: null }], survey)[0].scoring_version).toBe(SCORING_VERSION)
  })
})

describe("weights", () => {
  const one = (survey: object) => scoreCourse(
    { ...course("AAA 1000", "art"), fillsMajorSlot: true },
    { interests: ["art"], major_scope: "inside_major", course_level: "intro", ...survey },
  ).components

  it("puts requirements and the major ahead of interests", () => {
    expect(one({})).toEqual({ interest: 0.17, req: 0.5, major: 0.25, level: 0.08 })
  })
  it("weighs requirements more, not less, when asked to or when no interest is picked", () => {
    expect(one({ requirement_progress: "yes" })).toEqual({ interest: 0.12, req: 0.6, major: 0.2, level: 0.08 })
    expect(one({ interests: undefined })).toEqual({ req: 0.6, major: 0.2, level: 0.08 })
  })
})

describe("spreading an exploring list", () => {
  const art = (code: string) => ({ ...course(code, "art"), fillsRequirement: false })
  const other = { ...course("ZZZ 1000", "music"), fillsRequirement: false }
  const rows = rank([...["AAA 1000", "BBB 1000", "CCC 1000", "DDD 1000", "EEE 1000", "FFF 1000", "GGG 1000", "HHH 1000", "III 1000"].map(art), other],
    { interests: ["art"], requirement_progress: "yes", exploration_mode: "exploring" })

  it("keeps several matches of a picked interest above an unrelated course", () => {
    // The smallest interest weight: a match is worth 0.12 / 0.72, so the sixth still leads.
    expect(rows.findIndex((row) => row.code === "ZZZ 1000")).toBe(6)
  })
})

describe("recommendation explanations", () => {
  it("reports the diversity adjustment at selection time without changing the base score", () => {
    const rows = rank([course("AAA 1000", "art"), course("BBB 1000", "art"), course("CCC 1000", "music")], {})
    expect(rows.map((r) => r.code)).toEqual(["AAA 1000", "CCC 1000", "BBB 1000"])
    expect(rows[2]).toMatchObject({ score: 1, diversity_penalty: 0.03, adjusted_score: 0.97, scoring_version: SCORING_VERSION })
    expect(rows[2].reasons).toContain("Diversity adjustment: -0.03 for overlap with earlier courses")
    expect(rows[0].diversity_penalty).toBe(0)
  })
  it("does not apply diversity when a settled user has positive interests", () => {
    const rows = rank([course("AAA 1000", "art"), course("BBB 1000", "art")], { interests: ["art"], exploration_mode: "settled" })
    expect(rows.every((r) => r.diversity_penalty === 0 && r.adjusted_score === r.score)).toBe(true)
  })
  it("explains matching level and outside-major preferences only when they contribute", () => {
    const c = course("AAA 1000", "art")
    expect(scoreCourse(c, { major_scope: "outside_major", course_level: "intro" }).reasons).toEqual(expect.arrayContaining([
      "Matches your preference for courses outside your major requirements", "Matches your preferred intro course level",
    ]))
    expect(scoreCourse(c, { major_scope: "inside_major", course_level: "advanced" }).reasons).not.toEqual(expect.arrayContaining([
      "Matches your preferred intro course level",
    ]))
  })
  it("does not interpret unknown requirement flags as an outside-major match", () => {
    const unknown = { ...course("AAA 1000", "art"), fillsRequirement: null, fillsMajorSlot: null, tags: [] }
    const result = scoreCourse(unknown, { major_scope: "outside_major" })
    expect(result.score).toBe(0)
    expect(result.components).not.toHaveProperty("req")
    expect(result.components).not.toHaveProperty("major")
    expect(result.reasons).not.toContain("Matches your preference for courses outside your major requirements")
    expect(rank([unknown], { major_scope: "outside_major" })[0].score).toBe(0)
  })
  // scoring_v4 / v5: knowing less about a course must not raise its score.
  const base = (code: string, patch: Partial<Course> = {}): Course => ({ ...course(code, "art"), ...patch })
  const settled = { interests: ["art"], exploration_mode: "settled" as const }
  it("does not rank an untagged course above a tagged course that doesn't match", () => {
    const rows = rank([base("AAA 1000", { tags: [] }), base("BBB 1000", { tags: [{ interest: "music", source: "subject_default" }] }), base("CCC 1000")], settled)
    expect(rows.map((r) => r.code)).toEqual(["CCC 1000", "AAA 1000", "BBB 1000"])
    expect(rows[1].score).toBe(rows[2].score)
    expect(rows[1].components).not.toHaveProperty("interest")
  })
  it("does not rank unknown requirement flags above a matching course known to fill none", () => {
    const rows = rank([base("AAA 1000", { fillsRequirement: null, fillsMajorSlot: null }), base("BBB 1000", { fillsRequirement: false }), base("CCC 1000")], settled)
    expect(rows.map((r) => r.code)).toEqual(["CCC 1000", "AAA 1000", "BBB 1000"])
    expect(rows[1].score).toBe(rows[2].score)
    expect(rows[1].score).toBeLessThan(1)
    expect(rows[1].reasons).not.toContain("Counts toward a requirement")
  })
  it("drops a requirement component that no candidate has data for", () => {
    const unknown = base("AAA 1000", { fillsRequirement: null, fillsMajorSlot: null })
    expect(rank([unknown], { ...settled, major_scope: "inside_major" })[0].score).toBe(1)
  })
  it("deducts for Q2 without rescaling other courses, even when nothing else applies", () => {
    const q2 = { lower_interest_topics: ["art"] }
    const rows = rank([base("AAA 1000"), course("BBB 1000", "music")], q2)
    expect(rows.map((r) => [r.code, r.score])).toEqual([["BBB 1000", 1], ["AAA 1000", 0.8]])
    expect(rank([base("AAA 1000", { fillsRequirement: null, fillsMajorSlot: null })], q2)[0].score).toBe(-1)
  })
  it("gives a student with no survey a requirement course first, and a full list", () => {
    const filler = base("AAA 1000", { fillsRequirement: false, tags: [] })
    const unknown = base("BBB 1000", { fillsRequirement: null, tags: [] })
    const required = Array.from({ length: 12 }, (_, i) => base(`REQ ${1000 + i}`))
    const rows = rank([filler, unknown, ...required], {})
    expect(rows).toHaveLength(14)
    expect(rows[0].code).toBe("REQ 1000")
    expect(rows[0].reasons).toEqual(["Counts toward a requirement"])
    // Twelve picks on one topic cost 0.33: not enough to lift a course that fills nothing.
    expect(rows.slice(0, 12).every((row) => row.code.startsWith("REQ"))).toBe(true)
  })
  it("rejects duplicate interest tags rather than double-counting conflicting provenance", () => {
    const duplicate = course("AAA 1000", "art")
    duplicate.tags.push({ interest: "art", source: "subject_default" })
    expect(() => rank([duplicate], { interests: ["art"] })).toThrow(/Duplicate interest tags/)
  })
  it("matches the original ranking on varied synthetic pools, including multiple shared tags", () => {
    for (let seed = 0; seed < 12; seed++) {
      const courses = Array.from({ length: 45 }, (_, i) => {
        const c = course(`C${String((i * 17 + seed) % 45).padStart(3, "0")}`, `tag${(i + seed) % 7}`)
        if (i % 3 === 0) c.tags.push({ interest: `tag${(i + seed + 1) % 7}`, source: "subject_default" })
        c.fillsRequirement = i % 4 !== 0
        return c
      })
      const survey = seed % 2 ? { interests: ["tag1"], exploration_mode: "settled" as const } : {}
      const pool = courses.map((c) => ({ c, score: scoreCourse(c, survey).score }))
      const chosen: typeof pool = []
      while (pool.length) {
        const adjusted = (item: (typeof pool)[number]) => item.score - (seed % 2 ? 0 : 0.03 * chosen.filter((prior) => prior.c.tags.some((tag) => item.c.tags.some((other) => tag.interest === other.interest))).length)
        pool.sort((a, b) => adjusted(b) - adjusted(a) || a.c.code.localeCompare(b.c.code))
        chosen.push(pool.shift()!)
      }
      expect(rank(courses, survey).map((row) => row.code)).toEqual(chosen.map((row) => row.c.code))
    }
  })
  it("changes ranking when survey interests change and handles untagged courses", () => {
    const art = { ...course("AAA 1000", "art"), fillsRequirement: false }
    const music = { ...course("BBB 1000", "music"), fillsRequirement: false }
    const untagged = { ...course("CCC 1000", "unused"), tags: [], fillsRequirement: false }
    expect(rank([art, music, untagged], { interests: ["art"], exploration_mode: "settled" })[0].code).toBe(art.code)
    expect(rank([art, music, untagged], { interests: ["music"], exploration_mode: "settled" })[0].code).toBe(music.code)
    expect(rank([untagged], {})[0].score).toBe(0)
  })
  it("only penalizes a lower-interest topic when its tag is reviewed", () => {
    const reviewed = course("AAA 1000", "art")
    const defaultTag = { ...course("BBB 1000", "art"), tags: [{ interest: "art", source: "subject_default" as const }] }
    const survey = { lower_interest_topics: ["art"] }
    expect(scoreCourse(reviewed, survey).score).toBeLessThan(scoreCourse(defaultTag, survey).score)
    expect(scoreCourse(defaultTag, survey).reasons.some((reason) => reason.startsWith("Lowered:"))).toBe(false)
  })
  it("does not change the score for unrelated or unreviewed tags when only Q2 is answered", () => {
    const unreviewed = { ...course("AAA 1000", "art"), tags: [{ interest: "art", source: "subject_default" as const }] }
    const unrelated = course("BBB 1000", "music")
    for (const item of [unreviewed, unrelated]) {
      expect(scoreCourse(item, { lower_interest_topics: ["art"] }).score).toBe(scoreCourse(item, {}).score)
      expect(scoreCourse(item, { lower_interest_topics: ["art"] }).components).not.toHaveProperty("interest")
    }
    expect(scoreCourse(course("CCC 1000", "art"), { lower_interest_topics: ["art"] }).score).toBeLessThan(scoreCourse(course("CCC 1000", "art"), {}).score)
  })
})

describe("individually arranged courses", () => {
  const arranged = (code: string, interest: string): Course => ({ ...course(code, interest), arranged: true })
  const plain = (code: string, interest: string): Course => ({ ...course(code, interest), fillsRequirement: false })

  it("lists them after every regular course, whatever their score, and says why", () => {
    // AAA 4905 fills a requirement and matches the interest; the regular courses do neither.
    const rows = rank([arranged("AAA 4905", "ai_data"), plain("ZZZ 1000", "art"), plain("YYY 1000", "music")], { interests: ["ai_data"], exploration_mode: "settled" })
    expect(rows.map((r) => r.code)).toEqual(["YYY 1000", "ZZZ 1000", "AAA 4905"])
    expect(rows[2].score).toBeGreaterThan(rows[0].score)
    expect(rows[2].reasons).toContain(ARRANGED_REASON)
    expect(rows[0].reasons).not.toContain(ARRANGED_REASON)
  })

  it("never changes a score or hides a course, and keeps score order among arranged courses", () => {
    const survey = { interests: ["ai_data"], exploration_mode: "settled" as const }
    const a = arranged("AAA 4905", "ai_data"), b = { ...arranged("BBB 4940", "art"), fillsRequirement: false }
    expect(scoreCourse(a, survey)).toEqual(scoreCourse({ ...a, arranged: false }, survey))
    const rows = rank([b, a, plain("CCC 1000", "art")], survey)
    expect(rows.map((r) => r.code)).toEqual(["CCC 1000", "AAA 4905", "BBB 4940"])
  })

  it("still spreads topics when exploring, within each group", () => {
    const rows = rank([arranged("AAA 4905", "ai_data"), course("BBB 1000", "ai_data"), course("CCC 1000", "ai_data"), course("DDD 1000", "art")], { interests: ["ai_data"], exploration_mode: "exploring" })
    expect(rows.at(-1)!.code).toBe("AAA 4905")
    // CCC repeats BBB's topic, so it carries the spreading penalty.
    expect(rows.find((r) => r.code === "CCC 1000")!.diversity_penalty).toBeGreaterThan(0)
  })
})
