import { describe, expect, it, vi } from "vitest"
import { prepareRecord, type RecordInput } from "./academic-record"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
vi.mock("@/lib/server/route", () => ({
  requireUser: async () => ({ userId: "user_test" }),
  readJson: (r: Request) => r.json().catch(() => null),
}))
const input: RecordInput = {
  userId: "user_test",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026" },
  record: { version: 1, has_florida_aa: false, language_proficiency: null },
  attempts: [],
  examCredits: [],
  electiveCredits: [],
  now: new Date(2026, 10, 30),
}
vi.mock("@/lib/server/academic", () => ({
  studentRecord: async () => ({ ...prepareRecord(input), leftOut: [] }),
}))
vi.mock("@/lib/server/record", () => ({ loadRecordInput: async () => ({ input }) }))

const { getCourse } = await import("./courses")
const { courseEligibility } = await import("./eligibility")
const { buildPlan } = await import("./plan")
const { POST: whatIf } = await import("../../app/api/what-if/route")

warmEngine()

// Catalog maps are plain objects, so "constructor" and "__proto__" are keys that exist on any of them.
describe("ids that are Object.prototype keys", () => {
  it("are not courses", async () => {
    expect(await getCourse("constructor")).toBeNull()
    expect(await getCourse("__proto__")).toBeNull()
    const r = await courseEligibility("user_test", "constructor")
    expect("response" in r && r.response.status).toBe(404)
  })

  it("are not programs to add to a plan", () => {
    const { record } = prepareRecord(input)
    const built = buildPlan(record, { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [], programs: ["constructor"] })
    expect("response" in built && built.response.status).toBe(400)
  })

  it("are not programs to try in what-if", async () => {
    const res = await whatIf(
      new Request("http://x/api/what-if", {
        method: "POST",
        body: JSON.stringify({ programId: "constructor", targetTerm: "Spring 2030", creditCap: 15, summer: false, locks: [] }),
      })
    )
    expect(res.status).toBe(400)
  })
})
