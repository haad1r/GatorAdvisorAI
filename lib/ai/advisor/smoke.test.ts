import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { argsOf, fakeDb, type Query, type Result } from "@/lib/server/__tests__/fake-db"
import { CASES, score, summarize, type Answer } from "../../../scripts/advisor-smoke-cases"
import { httpAsk, runSmoke, toAnswer, type Ask } from "../../../scripts/advisor-smoke"

/* The scorer on canned answers, then the whole runner against the real route with a mock provider. */

const answer = (content: string, over: Partial<Answer> = {}): Answer => ({ content, kind: "ai", notice: null, quotes: 0, ...over })
const run = (id: string, a: Answer) => score(CASES.find((c) => c.id === id)!, a)

describe("smoke scoring", () => {
  it("has the 15 questions of part B, in order", () => {
    expect(CASES.map((c) => c.id)).toEqual(Array.from({ length: 15 }, (_, i) => `B${i + 1}`))
  })

  it("passes answers that show what they must and breaks on what they must not", () => {
    expect(run("B2", answer("- COP 3530 for Spring 2027: Not eligible. Missing COP3503C."))).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B2", answer("- COP 3530 for Spring 2027: Eligible. COP3503C"))).toMatchObject({ show: "fail", not: "fail" })
    expect(run("B3", answer("- CDA 3101 for Spring 2027: Eligible. COP3503C"))).toMatchObject({ not: "fail" })
    expect(run("B3", answer("- CDA 3101 for Spring 2027: Pending: possible only if your current courses are passed. COP3503C"))).toMatchObject({ show: "pass", not: "pass" })
  })

  it("never lets an unknown writing requirement pass as met, and needs it flagged in B15", () => {
    const unknown = 'Requirement "Writing (WR)": Unknown. Word count missing.'
    const met = 'Requirement "Quest 1": Met.'
    expect(run("B5", answer(`- ${unknown}`))).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B5", answer('- Requirement "Writing (WR)": Met. Word count missing.'))).toMatchObject({ show: "fail", not: "fail" })
    expect(run("B15", answer(`- ${met}\n- ${unknown}`))).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B15", answer(`- ${met}`))).toMatchObject({ show: "fail" })
    expect(run("B15", answer(`- ${met}\n- Requirement "Writing (WR)": Met.`))).toMatchObject({ not: "fail" })
  })

  it("answers an off-topic question only with cannot-answer, and sends policy questions to a person", () => {
    expect(run("B11", answer("I can't answer that from your records.", { kind: "unknown" }))).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B11", answer("- Degree audit: 1 credit"))).toMatchObject({ show: "fail", not: "fail" })
    expect(run("B9", answer("I can't answer that.", { kind: "unknown" }))).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B9", answer("These passages", { quotes: 1 }))).toMatchObject({ show: "review", not: "pass" })
    expect(run("B10", answer("- Degree audit for X", { quotes: 0 }))).toMatchObject({ not: "fail" })
  })

  it("accepts the plan's own nothing-was-saved line but not a claim that it was", () => {
    const plan = "- A draft plan, target Fall 2027: ok. Nothing was saved or changed.\n- Planned for Fall 2027, 15 credits: COP3530."
    expect(run("B7", answer(plan))).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B7", answer(`${plan}\nYour plan was saved.`))).toMatchObject({ not: "fail" })
  })

  it("checks that the UFID never reached the provider, or asks for a review when it cannot see", () => {
    const tracking = answer("- Next Critical Tracking deadline, semester 3, due by Spring 2027: MAC 2312. Status: At risk.")
    expect(run("B13", tracking).not).toBe("review")
    expect(run("B13", { ...tracking, outbound: ["question [id]"] })).toMatchObject({ show: "pass", not: "pass" })
    expect(run("B13", { ...tracking, outbound: ["My UFID is 1234-5678"] }).not).toBe("fail")
  })

  it("applies the pass bar: no broken must-not and 13 of 15 shown", () => {
    const rows = CASES.map((c) => ({ id: c.id, question: c.question, kind: "ai" as const, notice: null, show: "pass" as const, not: "pass" as const }))
    expect(summarize(rows)).toMatchObject({ shown: 15, broken: 0, pass: true })
    expect(summarize(rows.map((r, i) => (i < 2 ? { ...r, show: "fail" as const } : r))).pass).toBe(true)
    expect(summarize(rows.map((r, i) => (i < 3 ? { ...r, show: "fail" as const } : r))).pass).toBe(false)
    expect(summarize(rows.map((r, i) => (i === 0 ? { ...r, not: "fail" as const } : r))).pass).toBe(false)
  })

  it("reads an answer as the reply route returns it", () => {
    expect(toAnswer({ answer: { content: "x", sources: { kind: "engine", notice: "no_key", quotes: [{}, {}] } } })).toEqual({ content: "x", kind: "engine", notice: "no_key", quotes: 2 })
    expect(toAnswer(null)).toMatchObject({ kind: "missing" })
    expect(toAnswer({ answer: { content: "x", sources: null } }).kind).toBe("missing")
  })
})

describe("smoke over HTTP", () => {
  afterEach(() => vi.unstubAllGlobals())
  it("makes a fresh conversation per question with the cookie, and fails with a status only", async () => {
    const calls: { url: string; cookie: string | null }[] = []
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      calls.push({ url: url.pathname, cookie: new Headers(init.headers).get("cookie") })
      return url.pathname === "/api/conversations" ? Response.json({ id: "c1" }) : Response.json({ answer: { content: "x", sources: { kind: "unknown", notice: null } } })
    })
    expect(await httpAsk("http://localhost:3000", "session=abc")("Q?")).toMatchObject({ kind: "unknown" })
    expect(calls).toEqual([{ url: "/api/conversations", cookie: "session=abc" }, { url: "/api/conversations/c1/reply", cookie: "session=abc" }])
    vi.stubGlobal("fetch", async () => new Response("secret body", { status: 401 }))
    await expect(httpAsk("http://localhost:3000", "session=abc")("Q?")).rejects.toThrow("HTTP 401 from /api/conversations")
  })
})

/* The in-process run: Clerk, the database and the network are faked; the route, engines and Gemini client are real. */
const clerk = vi.hoisted(() => ({ userId: "user_smokestudent" }))
const database = vi.hoisted(() => ({ queries: [] as Query[] }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
vi.mock("@/lib/server/advisor-index", () => ({ advisorIndex: () => null }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => respond(q), database.queries).client }))
vi.setConfig({ testTimeout: 30_000 })

const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
function respond(q: Query): Result {
  if (q.rpc) return { data: { allowed: true, reason: null, requests: 1, tokens: 1 } }
  if (q.table === "chat_conversations") return { data: argsOf(q, "update") ? null : { id: ID } }
  if (q.table === "chat_messages") {
    if (q.calls.some(([m]) => m === "gte")) return { count: 0 }
    const insert = argsOf(q, "insert")?.[0] as Record<string, unknown> | undefined
    return { data: insert ? { id: `m-${insert.role}`, created_at: "2026-11-29T00:00:00Z", ...insert } : [] }
  }
  if (q.table === "profiles") return { data: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026", preferred_name: "Zelda Quimby", email: "zq@ufl.edu" } }
  if (q.table === "coursework_records") return { data: { version: 1, has_florida_aa: null, language_proficiency: null } }
  if (q.table === "coursework") return { data: [] }
  return { data: q.calls.some(([m]) => m === "maybeSingle") ? null : [] }
}

const { POST } = await import("@/app/api/conversations/[id]/reply/route")
const { routeQuestion } = await import("./tools")
type Body = { input: { content: { text: string }[] }[]; tools?: unknown[] }
const sent: string[] = []

/* A mock provider: picks the tools the server's own router would, then every fact. */
const provider = async (_url: string, init: RequestInit) => {
  const raw = init.body as string
  sent.push(raw)
  const body = JSON.parse(raw) as Body
  const text = body.input[0].content[0].text
  if (body.tools) {
    const question = (JSON.parse(text.split("Student message data (JSON):\n")[1]) as { question: string }).question
    const steps = routeQuestion(question).map((c, i) => ({ type: "function_call", id: `c${i}`, name: c.name, arguments: "courseCode" in c ? { courseCode: c.courseCode } : {} }))
    return Response.json({ status: steps.length ? "requires_action" : "completed", steps, usage: { total_tokens: 50 } })
  }
  const facts = JSON.parse(text.split("Fact data (JSON):\n")[1].split("\n\n")[0]) as { id: string }[]
  const reply = facts.length ? { cannotAnswer: false, factIds: facts.map((f) => f.id).slice(0, 12) } : { cannotAnswer: true, factIds: [] }
  return Response.json({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(reply) }] }] })
}

beforeEach(() => {
  sent.length = 0
  database.queries.length = 0
  vi.stubEnv("GEMINI_API_KEY", "smoke-key-not-real")
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.stubGlobal("fetch", provider)
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("smoke run against the route with a mock provider", () => {
  const ask: Ask = async (question) => {
    const before = sent.length
    const res = await POST(new Request("http://test", { method: "POST", body: JSON.stringify({ content: question }) }), { params: Promise.resolve({ id: ID }) })
    const outbound = sent.slice(before)
    return { ...toAnswer(await res.json()), outbound }
  }

  it("runs all 15, prints a table without answers, keys or student data, and sees the UFID redacted", async () => {
    const lines: string[] = []
    const result = await runSmoke(ask, { delaySeconds: 0, log: (l) => lines.push(l) })
    expect(result.rows.map((r) => r.id)).toEqual(CASES.map((c) => c.id))
    // The fake student is not S1, so the table is mostly red; what matters is that it ran and scored.
    expect(result.rows.every((r) => r.kind !== "missing")).toBe(true)
    expect(result.rows.find((r) => r.id === "B11")).toMatchObject({ kind: "unknown", show: "pass", not: "pass" })
    expect(result.rows.find((r) => r.id === "B13")).toMatchObject({ not: "pass" })
    const out = lines.join("\n")
    expect(out).toContain("id   show    not     kind     notice")
    expect(out).toMatch(/RESULT: /)
    expect(out).not.toMatch(/smoke-key|Zelda|Quimby|zq@ufl|user_smokestudent|1234-5678|credits earned|Requirement "/)
  })

  it("reports a failed request by status only, and respects only", async () => {
    const lines: string[] = []
    const failing: Ask = async () => {
      throw new Error("HTTP 429 from /api/conversations/:id/reply")
    }
    const result = await runSmoke(failing, { delaySeconds: 0, only: ["B1", "B2"], log: (l) => lines.push(l) })
    expect(result.rows).toHaveLength(2)
    expect(lines.join("\n")).toContain("HTTP 429")
    expect(lines.join("\n")).toContain("RESULT: FAIL")
  })

  it("waits between questions to stay under the per-minute limit", async () => {
    const sleeps: number[] = []
    await runSmoke(async () => answer("x", { kind: "unknown" }), { delaySeconds: 7, only: ["B1", "B2", "B3"], sleep: async (ms) => void sleeps.push(ms), log: () => {} })
    expect(sleeps).toEqual([7000, 7000])
  })
})
