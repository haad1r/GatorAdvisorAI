import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { GET, POST } = await import("./route")
const post = (body: unknown) => POST(new Request("http://test/api/survey", { method: "POST", body: JSON.stringify(body) }))

const answers = [
  { questionId: "interests", status: "answered", value: ["programming_software", "ai_data"] },
  { questionId: "lower_interest_topics", status: "answered", value: ["engineering_design"] },
  { questionId: "major_scope", status: "answered", value: "inside_major" },
  { questionId: "course_level", status: "skipped", value: null },
  { questionId: "requirement_progress", status: "answered", value: "yes" },
  { questionId: "exploration_mode", status: "hidden", value: null },
]
const survey = { surveyVersion: "survey_v1", interestListVersion: "interests_v1", submittedAt: "1999-01-01T00:00:00.000Z", answers }
const row = { survey_version: "survey_v1", interest_list_version: "interests_v1", answers, submitted_at: "2026-11-29T20:00:00+00:00" }

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = () => ({ data: row })
  database.queries.length = 0
})

describe("/api/survey", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await GET()).status).toBe(401)
    expect((await post(survey)).status).toBe(401)
    expect(database.queries).toEqual([])
  })

  it("returns the newest of the user's own submissions, or null", async () => {
    expect(await (await GET()).json()).toEqual({ ...survey, submittedAt: "2026-11-29T20:00:00.000Z" })
    const q = database.queries[0]
    expect(has(q, "eq", "user_id", "user_a")).toBe(true)
    expect(has(q, "order", "submitted_at", { ascending: false })).toBe(true)
    database.respond = () => ({ data: null })
    expect(await (await GET()).json()).toBeNull()
  })

  it("saves for the session's user; the database sets submittedAt", async () => {
    const r = await post({ ...survey, userId: "user_b" })
    expect(r.status).toBe(201)
    const insert = database.queries[0].calls.find(([m]) => m === "insert")![1][0]
    expect(insert).toEqual({ user_id: "user_a", survey_version: "survey_v1", interest_list_version: "interests_v1", answers })
    expect((await r.json()).submittedAt).toBe("2026-11-29T20:00:00.000Z")
  })

  it("stores only each answer's question, status and value", async () => {
    await post({ ...survey, answers: answers.map((x) => ({ ...x, note: "extra", userId: "user_b" })) })
    const insert = database.queries[0].calls.find(([m]) => m === "insert")![1][0] as { answers: unknown }
    expect(insert.answers).toEqual(answers)
  })

  it("refuses malformed answers before touching the database", async () => {
    const bad = async (patch: unknown) => (await (await post(patch)).json()).error.fieldErrors
    expect((await bad({ ...survey, surveyVersion: "survey_v9" })).survey).toBeDefined()
    expect((await bad({ ...survey, answers: answers.slice(1) })).interests).toEqual(["This question is missing from the submission."])
    expect((await bad({ ...survey, answers: answers.map((a, i) => (i === 3 ? { ...a, value: "x" } : a)) })).course_level).toBeDefined()
    expect((await bad({ ...survey, answers: answers.map((a, i) => (i === 2 ? { ...a, value: "" } : a)) })).major_scope).toBeDefined()
    const overlap = answers.map((a, i) => (i === 1 ? { ...a, value: ["programming_software"] } : a))
    expect((await bad({ ...survey, answers: overlap })).lower_interest_topics?.[0]).toContain("A topic can't be in both lists")
    expect((await bad({ ...survey, answers: [...answers, answers[0]] })).interests).toBeDefined()
    expect(database.queries).toEqual([])
  })

  it("asks for a profile first", async () => {
    database.respond = () => ({ error: { code: "23503" } })
    expect(await (await post(survey)).json()).toMatchObject({ error: { code: "NOT_FOUND", message: "Finish setting up your profile first." } })
  })
})
