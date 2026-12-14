import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { validateEventBatch } from "@/lib/server/recommendation-events"
import { eventBatch } from "@/lib/recommendation-events"
import { interestIds } from "@/lib/engines/recommendations/inputs"
import { toExportRow } from "../../../scripts/export-events.mjs"
import type { RecommendationList } from "@/lib/api/types"
import { ARRANGED_REASON } from "@/lib/engines/recommendations/scoring"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
const saved = vi.hoisted(() => ({
  programId: "uglas-psy_bs01",
  attempts: [] as Record<string, unknown>[],
  survey: null as Record<string, unknown> | null,
  events: [] as { course_code: string; event: string; created_at?: string }[],
}))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
// The real loader and its switch have their own tests; null is the switch off or no artifact.
const semantic = vi.hoisted(() => ({ vectors: null as import("@/lib/engines/recommendations/vectors").CourseVectors | null }))
vi.mock("@/lib/server/course-vectors", () => ({ courseVectors: () => semantic.vectors }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))
// The loader and its snapshot have their own tests; this is a synthetic student.
vi.mock("@/lib/server/record", () => ({
  loadRecordInput: async (userId: string) => ({
    input: {
      userId,
      profile: { program_id: saved.programId, catalog_year: "2026-2027", entry_term: "Fall 2025" },
      record: { version: 3, has_florida_aa: null, language_proficiency: null },
      attempts: saved.attempts,
      examCredits: [],
      electiveCredits: [],
      now: new Date("2026-10-15T12:00:00Z"),
    },
  }),
}))

const { GET } = await import("./route")
const { POST: postEvents } = await import("./events/route")
const { GET: getLiked } = await import("./liked/route")
afterEach(() => vi.unstubAllEnvs())

const attempt = (id: string, course_code: string, term: string, extra: object = {}) => ({
  id, course_code, grade: "A", credits: 3, term, source: "uf", institution: null, status: "completed", original_label: null, ...extra,
})
const questions = ["interests", "lower_interest_topics", "major_scope", "course_level", "requirement_progress", "exploration_mode"]
const answers = (values: Record<string, string | string[]>) => ({
  survey_version: "survey_v1",
  interest_list_version: "interests_v1",
  submitted_at: "2026-10-01T12:00:00+00:00",
  answers: questions.map((id) => (id in values ? { questionId: id, status: "answered", value: values[id] } : { questionId: id, status: "skipped", value: null })),
})
const list = async () => (await (await GET()).json()) as RecommendationList

beforeEach(() => {
  clerk.userId = "user_a"
  saved.programId = "uglas-psy_bs01"
  saved.attempts = [attempt("a1", "PSY2012", "Fall 2025"), attempt("a2", "ENC1101", "Fall 2025")]
  saved.survey = null
  saved.events = []
  semantic.vectors = null
  database.queries.length = 0
  database.respond = (q) => ({ data: q.table === "survey_submissions" ? saved.survey : q.table === "recommendation_events" ? saved.events : null })
})

describe("GET /api/recommendations", { timeout: 30000 }, () => {
  it("exposes actual scorer contributions and the diversity deduction without replacing the scores", async () => {
    const body = await list()
    expect(body.results.length).toBeGreaterThan(0)
    for (const row of body.results) {
      expect(row.components).toBeDefined()
      expect(Object.values(row.components!).every(Number.isFinite)).toBe(true)
      expect(row.diversityPenalty).toBeGreaterThanOrEqual(0)
      expect(row.adjustedScore).toBeCloseTo(row.score - row.diversityPenalty!, 3)
    }
    expect(body.results[0].diversityPenalty).toBe(0)
  })

  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await GET()).status).toBe(401)
  })

  it("ranks only eligible courses, with evidence and versions, and writes nothing", async () => {
    const body = await list()
    expect(body.results.length).toBe(20)
    expect(body.results.map((r) => r.rank)).toEqual(body.results.map((_, i) => i + 1))
    expect(body.results.every((r) => r.eligibility === "eligible" || r.eligibility === "conditional")).toBe(true)
    expect(body.results.map((r) => r.courseCode)).not.toContain("PSY2012")
    expect(body.results[0].reasons).toContain("Counts toward a requirement")
    expect(body.results[0].slot.requirements.length).toBeGreaterThan(0)
    expect(body.results[0].offering.message).toBeTruthy()
    expect(body).toMatchObject({ targetTerm: "Spring 2027", survey: "none", interestMatching: false, requirementProgress: true })
    expect(body.versions).toMatchObject({ scoring: "scoring_v11", survey: null, tags: "tags_v2", record: "3", catalogYear: "2026-2027" })
    expect(body.versions).toMatchObject({ arranged: "arranged_v1" })
    // Individually arranged courses (independent study, internships, co-ops) come after regular ones.
    const arranged = body.results.map((r) => r.reasons.includes(ARRANGED_REASON))
    expect(arranged.indexOf(true) === -1 || arranged.slice(arranged.indexOf(true)).every(Boolean)).toBe(true)
    expect(body.excluded.needsCheck).toBeGreaterThan(0)
    expect(database.queries.every((q) => !q.calls.some(([m]) => m === "insert" || m === "upsert"))).toBe(true)
    expect(database.queries.every((q) => has(q, "eq", "user_id", "user_a"))).toBe(true)
  })

  it("leaves out dismissed courses and courses registered for a later term", async () => {
    const [first, second] = (await list()).results
    saved.events = [{ course_code: first.courseCode, event: "not_interested" }]
    saved.attempts = [...saved.attempts, attempt("a3", second.courseCode, "Spring 2027", { grade: null, status: "in_progress" })]
    const codes = (await list()).results.map((r) => r.courseCode)
    expect(codes).not.toContain(first.courseCode)
    expect(codes).not.toContain(second.courseCode)
  })

  it("leaves out courses already in the main plan", async () => {
    const [first, second] = (await list()).results
    const respond = database.respond
    database.respond = (q) =>
      q.table === "plans" ? { data: { id: "plan_1" } } : q.table === "plan_courses" ? { data: [{ course_code: first.courseCode }] } : respond(q)
    const codes = (await list()).results.map((r) => r.courseCode)
    expect(codes).not.toContain(first.courseCode)
    expect(codes).toContain(second.courseCode)
    const read = database.queries.find((q) => q.table === "plans")!
    expect(has(read, "eq", "user_id", "user_a")).toBe(true)
    expect(has(read, "eq", "is_primary", true)).toBe(true)
  })

  it("lists liked courses whose latest feedback is still a like", async () => {
    saved.events = [
      { course_code: "COP3530", event: "liked", created_at: "2026-11-02T00:00:00Z" },
      { course_code: "STA3032", event: "disliked", created_at: "2026-11-03T00:00:00Z" },
      { course_code: "STA3032", event: "liked", created_at: "2026-11-01T00:00:00Z" },
    ]
    const body = (await (await getLiked()).json()) as { courses: { courseCode: string; title: string | null }[] }
    expect(body.courses.map((c) => c.courseCode)).toEqual(["COP3530"])
    expect(body.courses[0].title).toBeTruthy()
    clerk.userId = null
    expect((await getLiked()).status).toBe(401)
  })

  it("applies saved answers, and a changed answer changes the ranking", async () => {
    saved.survey = answers({ course_level: "intro", interests: ["ai_data"] })
    const intro = await list()
    saved.survey = answers({ course_level: "advanced", interests: ["ai_data"] })
    const advanced = await list()
    expect(intro.survey).toBe("used")
    expect(intro.versions).toMatchObject({ survey: "survey_v1", interestList: "interests_v1", tags: "tags_v2" })
    expect(intro.results.some((r) => r.reasons.includes("Matches your preferred intro course level"))).toBe(true)
    expect(advanced.results.some((r) => r.reasons.includes("Matches your preferred advanced course level"))).toBe(true)
    expect(advanced.results.map((r) => r.courseCode)).not.toEqual(intro.results.map((r) => r.courseCode))
  })

  it("ignores answers it can't validate and says so", async () => {
    saved.survey = { ...answers({}), survey_version: "survey_v0" }
    expect(await list()).toMatchObject({ survey: "unreadable", versions: { survey: null } })
  })

  it("treats requirement progress as unknown without a major", async () => {
    saved.programId = "undeclared"
    saved.survey = answers({ major_scope: "outside_major" })
    const body = await list()
    expect(body.requirementProgress).toBe(false)
    expect(body.results.length).toBeGreaterThan(0)
    expect(body.results.every((r) => r.slot.fillsRequirement === "unknown")).toBe(true)
    expect(body.results.flatMap((r) => r.reasons).every((r) => r.startsWith("Diversity adjustment"))).toBe(true)
  })

  it("fails rather than ignoring dismissals it couldn't read", async () => {
    database.respond = (q) => (q.table === "recommendation_events" ? { error: { code: "XX000" } } : { data: null })
    expect((await GET()).status).toBe(500)
  })

  it("produces events the storage API accepts", async () => {
    const body = await list()
    expect(validateEventBatch(eventBatch(body, body.requestId, "shown", body.results))).toEqual({})
  })

  it("sends the ranker's inputs with shown events only, even with every interest picked", async () => {
    saved.survey = answers({
      interests: interestIds.slice(0, 21), lower_interest_topics: interestIds.slice(21), major_scope: "outside_major",
      course_level: "no_preference", requirement_progress: "no_preference", exploration_mode: "exploring",
    })
    const body = await list()
    const shown = eventBatch(body, body.requestId, "shown", body.results)
    expect(validateEventBatch(shown)).toEqual({})
    expect(shown.events[0].context!.snapshot).toMatchObject({
      v: "snapshot_v1", candidates: body.capture.candidates, featureVersion: "features_v1",
      survey: { lower_interest_topics: [interestIds[21]] }, features: body.results[0].capture.features,
    })
    expect(shown.events[0].context).toMatchObject({ tagVersion: "tags_v2" })
    expect(eventBatch(body, body.requestId, "liked", [body.results[0]]).events[0].context).not.toHaveProperty("snapshot")
    // The export keeps every one of them.
    for (const e of shown.events) {
      const exported = toExportRow({ user_id: "user_a", event: "shown", course_code: e.courseCode, context: e.context }, "a-test-salt-of-enough-length")
      expect(exported).toMatchObject({ list_id: body.requestId, snapshot: { survey: body.capture.survey, tag_version: "tags_v2" } })
    }
  })

  it("matches by subject tags alone when there are no vectors", async () => {
    saved.survey = answers({ interests: ["ai_data"] })
    const body = await list()
    expect(body.versions).toMatchObject({ scoring: "scoring_v11", vectors: null })
    expect(body.capture.featureVersion).toBe("features_v1")
    expect(body.results[0].capture).not.toHaveProperty("similarity")
    expect(eventBatch(body, body.requestId, "shown", body.results).events[0].context).not.toHaveProperty("vectorVersion")
  })

  it("lets model similarity refine the tag match, says so, and keeps the inputs for replay", async () => {
    saved.survey = answers({ interests: ["ai_data"], exploration_mode: "settled" })
    const plain = await list()
    const target = plain.results.at(-1)!.courseCode.toLowerCase()
    // A synthetic artifact: one course is a full match, the rest are none.
    semantic.vectors = {
      version: "vectors_v2.bge-small-en-v1.5.384.0123456789ab",
      model: "bge-small-en-v1.5",
      scores: () => new Map(),
      match: (id, picked) => ({ interest: picked[0], value: id === target ? 1 : 0 }),
    }
    const body = await list()
    expect(body.versions).toMatchObject({ scoring: "scoring_v12", vectors: semantic.vectors.version, tags: "tags_v2" })
    expect(body.capture.featureVersion).toBe("features_v3")
    const match = body.results.find((r) => r.courseCode.toLowerCase() === target)!
    expect(match.reasons).toContain("Small boost from a model-based match (not reviewed) to your interest in ai_data")
    expect(match.capture).toMatchObject({ similarity: { interest: "ai_data", value: 1 }, features: { interest_overlap: expect.any(Number) } })
    // Subject tags still decide: tag matches keep their reason and come before the model-only one.
    const byTag = body.results.map((r) => r.reasons.includes("Matches your interest in ai_data"))
    expect(byTag[0]).toBe(true)
    expect(match.capture.features.interest_overlap).toBeCloseTo(match.reasons.includes("Matches your interest in ai_data") ? 1 : 0.15)
    expect(body.excluded).toEqual(plain.excluded)
    expect(body.capture.candidates).toBe(plain.capture.candidates)

    const shown = eventBatch(body, body.requestId, "shown", body.results)
    expect(validateEventBatch(shown)).toEqual({})
    for (const e of shown.events) {
      const exported = toExportRow({ user_id: "user_a", event: "shown", course_code: e.courseCode, context: e.context }, "a-test-salt-of-enough-length")
      expect(exported.snapshot).toMatchObject({ feature_version: "features_v3", vector_version: semantic.vectors.version })
      expect(exported.snapshot).toHaveProperty("similarity")
    }
  })

  it("keeps the subject-tag versions for a student who picked no interests", async () => {
    saved.survey = answers({ course_level: "intro" })
    semantic.vectors = { version: "unused", model: "m", scores: () => new Map(), match: () => ({ interest: "ai_data", value: 1 }) }
    expect(await list()).toMatchObject({ versions: { scoring: "scoring_v11", vectors: null }, capture: { featureVersion: "features_v1" } })
  })

  it("fits a similarity snapshot in an event even with every interest picked", async () => {
    saved.survey = answers({ interests: interestIds.slice(0, 21), lower_interest_topics: interestIds.slice(21), major_scope: "outside_major", course_level: "no_preference", requirement_progress: "no_preference", exploration_mode: "exploring" })
    semantic.vectors = { version: "vectors_v2.bge-small-en-v1.5.384.0123456789ab", model: "m", scores: () => new Map(), match: () => ({ interest: "history_culture_philosophy", value: 0.999 }) }
    const body = await list()
    expect(validateEventBatch(eventBatch(body, body.requestId, "shown", body.results))).toEqual({})
  })

  it("signs an actual baseline response, persists its original evidence, and rejects forged/cross-owner feedback", async () => {
    vi.stubEnv("RECOMMENDATIONS_MODEL", "off")
    vi.stubEnv("RECOMMENDATIONS_PROVENANCE_KEY", "synthetic-test-key-more-than-32-bytes-long")
    const body = await list()
    expect(body.provenance).toBeTruthy()
    expect(body.versions).toMatchObject({ model: null, experiment: null })
    const batch = eventBatch(body, body.requestId, "shown", body.results)
    const post = (value: unknown) => postEvents(new Request("http://test/api/recommendations/events", { method: "POST", body: JSON.stringify(value) }))
    expect((await post(batch)).status).toBe(200)
    const write = database.queries.find((q) => q.table === "recommendation_events" && argsOf(q, "upsert"))!
    const rows = argsOf(write, "upsert")![0] as Record<string, unknown>[]
    expect(rows[0]).toMatchObject({ model_version: null, experiment_id: null, cohort: null,
      list_id: body.requestId, record_version: 3, provenance_verified: true })
    database.queries.length = 0
    const changed = structuredClone(batch)
    changed.events[0].context!.eligibility = "fabricated"
    expect((await post(changed)).status).toBe(400)
    expect(database.queries).toHaveLength(0)
    clerk.userId = "user_other"
    expect((await post(batch)).status).toBe(400)
    expect(database.queries).toHaveLength(0)
  })

  it("never reads the unreviewed tag proposals", () => {
    for (const file of ["lib/server/recommendations.ts", "lib/engines/recommendations/course-tags.ts"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/readFile|from "[^"]*tag-review/)
    }
  })
})
