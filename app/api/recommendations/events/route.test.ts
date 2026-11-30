import { beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import type { RecommendationEventBatch } from "@/lib/api/types"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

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
    expect(rows[0]).toMatchObject({ user_id: "user_a", course_code: "COP3530", event: "shown", scoring_version: "scoring_v1", record_version: 5, request_id: batch.requestId, position: 1, survey_version: "survey_v1", interest_list_version: null, context: {} })
    expect(options).toEqual({ onConflict: "user_id,request_id,course_code,event", ignoreDuplicates: true })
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
