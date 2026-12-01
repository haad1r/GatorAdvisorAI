import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import type { RecommendationEventBatch } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

import { recommendationsFixture } from "@/lib/mocks/recommendation-fixtures"
import { eventBatch } from "@/lib/recommendation-events"
import { signRecommendationList } from "@/lib/server/recommendation-provenance"
afterEach(() => vi.unstubAllEnvs())

const events = await import("./route")
const dismissed = await import("../dismissed/route")

const batch: RecommendationEventBatch = {
  requestId: "3f1b8c2e-9a44-4d5e-8b1a-0c9f7e6d5a41",
  scoringVersion: "scoring_v1",
  surveyVersion: "survey_v1",
  events: [{ courseCode: "COP3530", event: "shown", position: 1 }, { courseCode: "STA2023", event: "shown", position: 2, context: { reason: "interest" } }],
}
const post = (body: unknown) => events.POST(new Request("http://test", { method: "POST", body: JSON.stringify(body) }))

beforeEach(() => {
  clerk.userId = "user_a"
  database.respond = (q) => ({ data: q.table === "coursework_records" ? { version: 5 } : [] })
  database.queries.length = 0
})

describe("recommendation events", () => {
  it("are 401 signed out", async () => {
    clerk.userId = null
    expect((await post(batch)).status).toBe(401)
    expect((await dismissed.GET()).status).toBe(401)
  })

  it("save for the signed-in student with versions, ignoring repeats", async () => {
    expect((await post({ ...batch, userId: "user_b" })).status).toBe(200)
    const upsert = database.queries.find((q) => q.table === "recommendation_events")!
    const [rows, options] = argsOf(upsert, "upsert") as [Record<string, unknown>[], Record<string, unknown>]
    expect(rows[0]).toMatchObject({ user_id: "user_a", course_code: "COP3530", event: "shown", scoring_version: "scoring_v1", record_version: 5, provenance_verified: false, model_version: null, experiment_id: null, cohort: null, list_id: null, request_id: batch.requestId, position: 1, survey_version: "survey_v1", interest_list_version: null, context: {} })
    expect(options).toEqual({ onConflict: "user_id,request_id,course_code,event", ignoreDuplicates: true })
  })

  it("persists signed learned-model feedback with the original list record/version after rollback", async () => {
    vi.stubEnv("RECOMMENDATIONS_PROVENANCE_KEY", "test-receipt-secret-more-than-32-bytes-long")
    const list = recommendationsFixture(new Set())
    list.requestId = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
    list.versions.model = "model_logistic_20270301_ca3de5c555f4"
    list.versions.experiment = { id: "exp1", cohort: "model" }
    list.versions.modelFallback = null
    const signed = signRecommendationList("user_a", list)
    vi.stubEnv("RECOMMENDATIONS_MODEL", "off")
    const payload = eventBatch(signed, "7c9e6679-7425-40de-944b-e07fc1f90ae8", "liked", [signed.results[0]])
    expect((await post(payload)).status).toBe(200)
    const write = database.queries.find((q) => q.table === "recommendation_events")!
    const rows = argsOf(write, "upsert")![0] as Record<string, unknown>[]
    expect(rows[0]).toMatchObject({ model_version: list.versions.model, model_fallback: null,
      experiment_id: "exp1", cohort: "model", record_version: Number(list.versions.record),
      list_id: list.requestId, provenance_verified: true })
    database.queries.length = 0
    payload.modelVersion = null
    expect((await post(payload)).status).toBe(400)
    expect(database.queries).toHaveLength(0)
  })

  it.each([
    ["no request id", { requestId: "abc" }, "requestId"],
    ["no events", { events: [] }, "events"],
    ["an unknown event", { events: [{ courseCode: "COP3530", event: "bought" }] }, "events.0.event"],
    ["a bad position", { events: [{ courseCode: "COP3530", event: "shown", position: 0 }] }, "events.0.position"],
    ["huge context", { events: [{ courseCode: "COP3530", event: "shown", context: { x: "y".repeat(3000) } }] }, "events.0.context"],
    ["the same event twice", { events: [batch.events[0], batch.events[0]] }, "events.1.event"],
  ])("rejects %s and saves nothing", async (_name, change, field) => {
    const res = await post({ ...batch, ...change })
    expect(res.status).toBe(400)
    expect((await res.json()).error.fieldErrors[field]).toBeTruthy()
    expect(database.queries).toHaveLength(0)
  })

  it("lists courses whose latest feedback is not interested", async () => {
    database.respond = () => ({
      data: [
        { course_code: "COP3530", event: "liked" },
        { course_code: "STA2023", event: "not_interested" },
        { course_code: "COP3530", event: "not_interested" },
      ],
    })
    expect(await (await dismissed.GET()).json()).toEqual({ courseCodes: ["STA2023"] })
    expect(has(database.queries[0], "eq", "user_id", "user_a")).toBe(true)
  })
})
