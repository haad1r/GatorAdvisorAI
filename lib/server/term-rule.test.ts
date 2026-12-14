import { describe, expect, it, vi } from "vitest"
import { prepareRecord, type RecordInput } from "./academic-record"
import { createAcademicEngine } from "@/lib/engines"
import { loadCatalog } from "@/lib/engines/catalog/load"
import { join } from "node:path"
import type { PlanRequest } from "@/lib/api/types"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
const { buildPlan } = await import("./plan")

/* A grade doesn't end a term: the term ends when the next one's classes begin. */

const engine = createAcademicEngine(loadCatalog(join(process.cwd(), "data")))
const request: PlanRequest = { targetTerm: "Spring 2030", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }

/** A first-term student taking MAC 2311 in Fall 2026, with or without its grade entered. */
function student(grade: string | null, now: Date) {
  return prepareRecord({
    userId: "user_test",
    profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026" },
    record: { version: 1, has_florida_aa: false, language_proficiency: null },
    attempts: [{ id: "a1", course_code: "MAC2311", grade, credits: 4, term: "Fall 2026", source: "uf", institution: null, status: grade ? "completed" : "in_progress", original_label: null }],
    examCredits: [],
    electiveCredits: [],
    now,
  } satisfies RecordInput)
}

function planOf({ record, leftOut, early }: ReturnType<typeof student>) {
  const built = buildPlan(record, request, { leftOut, early })
  if ("response" in built) throw new Error("no plan")
  return built.view
}

const during = new Date(2026, 11, 2)
const after = new Date(2027, 0, 20)

describe("a grade entered before the term is over", { timeout: 60_000 }, () => {
  it("leaves planning and graduation as they were", () => {
    const [ungraded, graded] = [planOf(student(null, during)), planOf(student("A", during))]
    expect(graded.terms.map((t) => t.term)).toEqual(ungraded.terms.map((t) => t.term))
    expect(graded.terms[0].term).toBe("Spring 2027")
    expect(graded.terms.flatMap((t) => t.courses.map((c) => c.courseCode))).not.toContain("MAC2311")
    expect(graded.targetTerm).toBe(ungraded.targetTerm)
  })

  it("audits the class as in progress until the next term's classes begin", () => {
    const now = engine.audit(student("A", during).record)
    expect(student("A", during).record.attempts[0]).toMatchObject({ status: "in_progress" })
    expect(JSON.stringify(now)).toBe(JSON.stringify(engine.audit(student(null, during).record)))
    expect(student("A", after).record.attempts[0]).toMatchObject({ status: "completed", grade: "A" })
    expect(student("A", after).record.currentTerm).toEqual({ season: "spring", year: 2027 })
  })
})
