import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

/*
 * Two made-up students against the real database and the real route handlers
 * (only Clerk is faked). Student B must never read or change student A's data.
 * Every row it writes belongs to the two ids below and is deleted afterwards.
 *
 *   LIVE_DB=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run lib/server/ownership.live.test.ts
 */
const session = vi.hoisted(() => ({ userId: null as string | null }))
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: session.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }),
  currentUser: async () => ({ primaryEmailAddress: { emailAddress: `${session.userId}@ufl.edu` } }),
  clerkClient: async () => ({ users: { deleteUser: async () => {} } }),
}))

const run = Date.now().toString(36)
const A = `test_owner_a_${run}`
const B = `test_owner_b_${run}`

const profile = (name: string) => ({
  preferredName: name,
  classStanding: "sophomore",
  major: "ugeng-cps_bscs",
  catalogYear: "2026-2027",
  entryTerm: "Fall 2025",
  expectedGraduation: "Spring 2029",
})
const attempt = {
  id: "new-1", courseCode: "COP3502C", grade: "A", credits: 4, term: "Fall 2025", source: "uf", institution: null,
  status: "completed", reviewStatus: "confirmed", enteredVia: "manual", originalLabel: null,
}
const record = (version: number) => ({ version, rows: [attempt], examCredits: [], electiveCredits: [], facts: { hasFloridaAA: null, languageProficiency: null } })

const request = (path: string, method = "GET", body?: unknown) =>
  new Request(`http://test${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }) })

describe.skipIf(!process.env.LIVE_DB)("ownership on the live database", () => {
  async function load() {
    return {
      db: (await import("./db")).db,
      profile: await import("../../app/api/profile/route"),
      coursework: await import("../../app/api/coursework/route"),
      audit: await import("../../app/api/audit/route"),
      tracking: await import("../../app/api/tracking/route"),
      schedule: await import("../../app/api/schedule/route"),
      account: await import("../../app/api/account/route"),
      plan: await import("../../app/api/plan/route"),
      eligibility: await import("../../app/api/courses/[id]/eligibility/route"),
      events: await import("../../app/api/recommendations/events/route"),
      dismissed: await import("../../app/api/recommendations/dismissed/route"),
      conversations: await import("../../app/api/conversations/route"),
      messages: await import("../../app/api/conversations/[id]/messages/route"),
      schedules: await import("../../app/api/schedules/route"),
      oneSchedule: await import("../../app/api/schedules/[id]/route"),
      primary: await import("../../app/api/schedules/[id]/primary/route"),
      survey: await import("../../app/api/survey/route"),
      reply: await import("../../app/api/conversations/[id]/reply/route"),
      recommendations: await import("../../app/api/recommendations/route"),
    }
  }
  let api: Awaited<ReturnType<typeof load>>
  const as = (id: string | null) => (session.userId = id)

  beforeAll(async () => {
    api = await load()
    as(A)
    expect((await api.profile.PUT(request("/api/profile", "PUT", profile("Student A")))).status).toBe(200)
    expect((await api.coursework.PUT(request("/api/coursework", "PUT", record(0)))).status).toBe(200)
    const schedule = await api.db().from("schedules").insert({ user_id: A, term: "2271", is_primary: true }).select("id").single()
    expect(schedule.error).toBeNull()
    const section = await api.db().from("schedule_sections").insert({ user_id: A, schedule_id: schedule.data!.id, course_code: "COP3530", section: "1" })
    expect(section.error).toBeNull()
  }, 60_000)

  afterAll(async () => {
    if (!api) return
    for (const table of ["profiles", "account_deletions"]) {
      const { error } = await api.db().from(table).delete().in("user_id", [A, B])
      expect(error).toBeNull()
    }
  }, 60_000)

  it("refuses every private route without a session", async () => {
    as(null)
    const responses = await Promise.all([
      api.profile.GET(),
      api.profile.PUT(request("/api/profile", "PUT", profile("x"))),
      api.coursework.GET(),
      api.coursework.PUT(request("/api/coursework", "PUT", record(0))),
      api.audit.GET(),
      api.tracking.GET(),
      api.schedule.GET(request("/api/schedule?week=2027-02-15")),
      api.account.DELETE(),
      api.plan.GET(request("/api/plan")),
      api.events.POST(request("/api/recommendations/events", "POST", {})),
      api.dismissed.GET(),
      api.conversations.GET(),
      api.schedules.GET(request("/api/schedules")),
      api.survey.GET(),
      api.reply.POST(request("/api/x", "POST", { content: "hi" }), { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000000" }) }),
      api.recommendations.GET(),
    ])
    expect(responses.map((r) => r.status)).toEqual(Array(16).fill(401))
  })

  it("shows student B nothing of student A's", async () => {
    as(B)
    expect((await api.profile.GET()).status).toBe(404)
    expect(await (await api.coursework.GET()).json()).toMatchObject({ version: 0, rows: [] })
    expect((await api.audit.GET()).status).toBe(404)
    expect((await api.tracking.GET()).status).toBe(404)
    expect((await (await api.schedule.GET(request("/api/schedule?week=2027-02-15"))).json()).meetings).toEqual([])
  }, 60_000)

  it("keeps B's writes away from A, even when B names A", async () => {
    as(B)
    expect((await api.profile.PUT(request("/api/profile", "PUT", { ...profile("Student B"), userId: A }))).status).toBe(200)
    expect((await api.coursework.PUT(request("/api/coursework", "PUT", { ...record(0), rows: [], userId: A }))).status).toBe(200)
    as(A)
    expect(await (await api.profile.GET()).json()).toMatchObject({ preferredName: "Student A" })
    expect((await (await api.coursework.GET()).json()).rows).toHaveLength(1)
  }, 60_000)

  it("rejects a stale save without changing anything", async () => {
    as(A)
    expect((await api.coursework.PUT(request("/api/coursework", "PUT", { ...record(0), rows: [] }))).status).toBe(409)
    expect((await (await api.coursework.GET()).json()).rows).toHaveLength(1)
  })

  it("has the database refuse B's section on A's schedule", async () => {
    const mine = await api.db().from("schedules").select("id").eq("user_id", A).single()
    const { error } = await api.db().from("schedule_sections").insert({ user_id: B, schedule_id: mine.data!.id, course_code: "MAC2311", section: "9" })
    expect(error?.code).toBe("23503")
  })

  const plan = (version: number) => ({ version, targetTerm: "Spring 2030", creditCap: 15, summer: false, locks: [{ courseCode: "COP3530", term: "Fall 2027" }] })
  const batch = { requestId: "3f1b8c2e-9a44-4d5e-8b1a-0c9f7e6d5a41", scoringVersion: "scoring_v1", events: [{ courseCode: "STA2023", event: "not_interested" }] }
  const thread = (id: string) => ({ params: Promise.resolve({ id }) })
  let conversationId = ""

  it("keeps A's plan, feedback and conversations from B", async () => {
    as(A)
    expect((await api.plan.PUT(request("/api/plan", "PUT", plan(0)))).status).toBe(200)
    expect((await api.events.POST(request("/api/recommendations/events", "POST", batch))).status).toBe(200)
    expect((await api.events.POST(request("/api/recommendations/events", "POST", batch))).status).toBe(200)
    const made = await api.conversations.POST(request("/api/conversations", "POST", { title: "Mine" }))
    conversationId = (await made.json()).id
    expect((await api.messages.POST(request("/api/x", "POST", { content: "private" }), thread(conversationId))).status).toBe(201)

    as(B)
    expect((await (await api.plan.GET(request("/api/plan"))).json()).saved ?? null).toBeNull()
    expect(await (await api.dismissed.GET()).json()).toEqual({ courseCodes: [] })
    expect(await (await api.conversations.GET()).json()).toEqual([])
    expect((await api.messages.GET(request("/api/x"), thread(conversationId))).status).toBe(404)
    expect((await api.messages.POST(request("/api/x", "POST", { content: "intrude" }), thread(conversationId))).status).toBe(404)
    // The advisor checks the conversation is B's before reading, spending or answering anything.
    expect((await api.reply.POST(request("/api/x", "POST", { content: "What should I take?" }), thread(conversationId))).status).toBe(404)
    // B's recommendations come from B's own record and survey; A's dismissal isn't B's.
    const recs = await api.recommendations.GET()
    expect([200, 404]).toContain(recs.status)
    // B's record is empty, so A's passed course doesn't count for B.
    const check = await api.eligibility.GET(request("/api/x"), thread("cop3502c"))
    expect((await check.json()).taken ?? null).toBeNull()

    as(A)
    expect((await (await api.plan.GET(request("/api/plan"))).json()).saved.version).toBe(1)
    expect((await api.plan.PUT(request("/api/plan", "PUT", plan(0)))).status).toBe(409)
    expect(await (await api.messages.GET(request("/api/x"), thread(conversationId))).json()).toHaveLength(1)
    expect(await (await api.dismissed.GET()).json()).toEqual({ courseCodes: ["STA2023"] })
    expect((await (await api.eligibility.GET(request("/api/x"), thread("cop3502c"))).json()).taken).toBe("passed")
  }, 60_000)

  it("keeps A's built schedules from B", async () => {
    const offered = await api.db().schema("catalog").from("sections").select("class_number, course_id").eq("term", "2271").limit(1).single()
    expect(offered.error).toBeNull()
    as(A)
    const mine = (await (await api.schedules.GET(request("/api/schedules?term=2271"))).json()).schedules[0]
    const save = {
      version: mine.version,
      name: "Plan A",
      sections: [{ classNumber: offered.data!.class_number, meetings: [{ kind: "lecture", day: "MON", start: "10:40", end: "11:30", examDate: null, location: null, online: false }] }],
      blocks: [{ label: "Work", day: "TUE", start: "13:00", end: "17:00" }],
    }
    const saved = await api.oneSchedule.PUT(request("/api/x", "PUT", save), thread(mine.id))
    expect(saved.status).toBe(200)

    as(B)
    expect((await (await api.schedules.GET(request("/api/schedules?term=2271"))).json()).schedules).toEqual([])
    expect((await api.oneSchedule.PUT(request("/api/x", "PUT", { ...save, version: mine.version + 1 }), thread(mine.id))).status).toBe(404)
    expect((await api.oneSchedule.DELETE(request("/api/x", "DELETE"), thread(mine.id))).status).toBe(404)
    expect((await api.primary.POST(request("/api/x", "POST"), thread(mine.id))).status).toBe(404)
    expect((await api.schedules.POST(request("/api/schedules", "POST", { term: "2271", name: "Copy", copyFrom: mine.id }))).status).toBe(404)
    const own = await api.schedules.POST(request("/api/schedules", "POST", { term: "2271", name: "B's" }))
    expect(own.status).toBe(201)
    expect((await own.json()).isPrimary).toBe(true)

    as(A)
    const after = (await (await api.schedules.GET(request("/api/schedules?term=2271"))).json()).schedules
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ name: "Plan A", isPrimary: true, version: mine.version + 1, blocks: [{ label: "Work" }] })
    expect(after[0].sections[0].courseCode).toBe(offered.data!.course_id.toUpperCase())
    expect((await api.oneSchedule.PUT(request("/api/x", "PUT", save), thread(mine.id))).status).toBe(409)
    const week = await (await api.schedule.GET(request("/api/schedule?week=2027-02-15"))).json()
    expect(week.meetings).toHaveLength(1)
  }, 60_000)

  it("keeps A's survey answers from B", async () => {
    const { INTEREST_IDS, toSubmission } = await import("../survey")
    const interest = INTEREST_IDS[0]
    const survey = { ...toSubmission({ interests: [interest], major_scope: "mix" }, "ugeng-cps_bscs"), submittedAt: "1999-01-01T00:00:00.000Z" }
    as(A)
    const saved = await api.survey.POST(request("/api/survey", "POST", survey))
    expect(saved.status).toBe(201)
    // The server's clock, never the browser's.
    expect((await saved.json()).submittedAt).not.toBe(survey.submittedAt)
    as(B)
    expect(await (await api.survey.GET()).json()).toBeNull()
    as(A)
    expect((await (await api.survey.GET()).json()).answers[0]).toEqual({ questionId: "interests", status: "answered", value: [interest] })
  }, 60_000)

  it("deletes only the student who asked, and nothing can bring the data back", async () => {
    as(B)
    expect((await api.account.DELETE()).status).toBe(200)
    expect((await api.profile.PUT(request("/api/profile", "PUT", profile("Again")))).status).toBe(403)
    expect((await api.coursework.PUT(request("/api/coursework", "PUT", record(0)))).status).toBe(404)
    as(A)
    expect((await api.profile.GET()).status).toBe(200)
    expect((await (await api.coursework.GET()).json()).rows).toHaveLength(1)
  }, 60_000)
})
