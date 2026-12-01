import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { initialDraft, toSubmission, type SurveyDraft } from "@/lib/survey"
import type { RecommendationList } from "@/lib/api/types"

/*
 * The onboarding survey end to end: what lib/survey.ts builds is saved through
 * POST /api/survey and read back by GET /api/recommendations. The academic
 * engine, catalog, course tags and scorer are the real ones.
 */

type Row = { user_id: string; answers: unknown; submitted_at: string }
const stored = vi.hoisted(() => ({ surveys: [] as Record<string, unknown>[], programId: "uglas-psy_bs01" }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: "user_a", sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/record", () => ({
  loadRecordInput: async (userId: string) => ({
    input: {
      userId,
      profile: { program_id: stored.programId, catalog_year: "2026-2027", entry_term: "Fall 2025" },
      record: { version: 1, has_florida_aa: null, language_proficiency: null },
      attempts: [],
      examCredits: [],
      electiveCredits: [],
      now: new Date("2026-10-15T12:00:00Z"),
    },
  }),
}))
// A tiny survey_submissions table: inserts append, the latest is read back.
function respond(q: Query): Result {
  if (q.table !== "survey_submissions") return { data: q.table === "recommendation_events" ? [] : null }
  const insert = q.calls.find(([method]) => method === "insert")
  if (!insert) return { data: stored.surveys.at(-1) ?? null }
  const row = { ...(insert[1][0] as Row), submitted_at: new Date(Date.UTC(2026, 9, 1, 0, stored.surveys.length)).toISOString() }
  stored.surveys.push(row)
  return { data: row }
}
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb(respond).client }))

const { GET } = await import("./route")
const { POST } = await import("../survey/route")

async function take(draft: SurveyDraft, major = "psychology") {
  const response = await POST(new Request("http://test/api/survey", { method: "POST", body: JSON.stringify(toSubmission(draft, major)) }))
  expect(response.status).toBe(201)
}
const list = async () => (await (await GET()).json()) as RecommendationList
const order = (body: RecommendationList) => body.results.map((r) => r.courseCode)
const topics = (body: RecommendationList) => new Set(body.results.flatMap((r) => r.capture.tags.map((t) => t.interest)))

beforeEach(() => {
  stored.surveys = []
  stored.programId = "uglas-psy_bs01"
})

describe("onboarding survey to recommendations", { timeout: 60000 }, () => {
  it("spreads a cold start across topics instead of listing one subject alphabetically", async () => {
    for (const programId of ["uglas-psy_bs01", "undeclared"]) {
      stored.programId = programId
      const body = await list()
      expect(body).toMatchObject({ survey: "none", interestMatching: false, lowerInterestIgnored: false })
      expect(body.results).toHaveLength(20)
      expect(topics(body).size).toBeGreaterThanOrEqual(18)
    }
  })

  it("puts requirement courses first in a cold start", async () => {
    const filling = (await list()).results.map((r) => r.slot.fillsRequirement === "yes")
    expect(filling[0]).toBe(true)
    expect(filling.lastIndexOf(true)).toBeLessThan(filling.indexOf(false))
  })

  it("uses the saved answers, and a retake changes the results", async () => {
    await take({ interests: ["performing_arts_music"], exploration_mode: "settled" })
    const music = await list()
    expect(music).toMatchObject({ survey: "used", interestMatching: true, versions: { survey: "survey_v1", tags: "tags_v2" } })
    // Requirement courses lead (they outweigh interests); the picked interest leads the rest.
    const electives = (body: RecommendationList) => body.results.filter((r) => r.slot.fillsRequirement !== "yes")
    expect(music.results[0].slot.fillsRequirement).toBe("yes")
    expect(electives(music)[0].reasons).toContain("Matches your interest in performing_arts_music")
    expect(electives(music)[0].capture.tags).toEqual([{ interest: "performing_arts_music", source: "subject_default" }])

    await take({ interests: ["politics_law"], exploration_mode: "settled" })
    const politics = await list()
    expect(electives(politics)[0].reasons).toContain("Matches your interest in politics_law")
    expect(order(politics)).not.toEqual(order(music))
    expect(politics.capture.survey).toEqual({ interests: ["politics_law"], exploration_mode: "settled" })
  })

  it("treats a survey with every question skipped like no preferences", async () => {
    const none = order(await list())
    await take({})
    const body = await list()
    expect(body).toMatchObject({ survey: "used", interestMatching: false })
    expect(body.capture.survey).toEqual({})
    expect(order(body)).toEqual(none)
  })

  it("lets Q2 lower only courses with a reviewed tag for that topic, and never filter", async () => {
    const reviewedPsych = (r: RecommendationList["results"][number]) =>
      r.capture.tags.some((t) => t.source === "description_reviewed" && t.interest === "psychology_behavior")
    await take({ interests: ["performing_arts_music"] })
    const without = await list()
    await take({ interests: ["performing_arts_music"], lower_interest_topics: ["psychology_behavior"] })
    const withQ2 = await list()
    expect(withQ2.lowerInterestIgnored).toBe(false)
    expect(without.results.some(reviewedPsych)).toBe(true)
    const before = new Map(without.results.map((r) => [r.courseCode, r]))
    for (const r of withQ2.results) {
      const old = before.get(r.courseCode)
      if (!old) continue
      if (reviewedPsych(r)) {
        expect(r.score).toBeLessThan(old.score)
        expect(r.reasons.some((reason) => reason.startsWith("Lowered: tagged psychology_behavior"))).toBe(true)
      } else expect(r.score).toBe(old.score)
    }
    // Lowered, not hidden: the same number of courses is listed.
    expect(withQ2.results).toHaveLength(without.results.length)
    // Subject-default tags never lower a score.
    expect(JSON.stringify(withQ2.results.filter((r) => !reviewedPsych(r)).map((r) => r.reasons))).not.toContain("Lowered")
  })

  it("starts an undeclared student at exploring and sends Q3 as hidden", async () => {
    stored.programId = "undeclared"
    const draft = { ...initialDraft(null, "undeclared"), interests: ["performing_arts_music"], major_scope: "inside_major" }
    await take(draft, "undeclared")
    expect(stored.surveys[0].answers).toContainEqual({ questionId: "major_scope", status: "hidden", value: null })
    const body = await list()
    expect(body.capture.survey).toEqual({ interests: ["performing_arts_music"], exploration_mode: "exploring" })
    // Exploring spreads: repeats of one topic are penalized, and say so.
    expect(body.results.some((r) => r.reasons.some((reason) => reason.startsWith("Diversity adjustment")))).toBe(true)
    expect(body.results.every((r) => r.slot.fillsRequirement === "unknown")).toBe(true)
  })

  it("drops an earlier major-scope answer once the major is undeclared", async () => {
    await take({ major_scope: "inside_major" })
    expect((await list()).capture.survey).toEqual({ major_scope: "inside_major" })
    stored.programId = "undeclared"
    expect((await list()).capture.survey).toEqual({})
  })

  it("applies the requirement and level answers", async () => {
    await take({ requirement_progress: "yes", course_level: "advanced" })
    const body = await list()
    expect(body.results[0].reasons).toContain("Counts toward a requirement")
    const levelled = body.results.find((r) => r.reasons.includes("Matches your preferred advanced course level"))!
    expect(levelled.capture).toMatchObject({ level: "advanced", features: { interest_overlap: 0, level_match: 1 } })
  })
})
