import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { createAcademicEngine } from ".."
import { loadCatalog } from "../catalog/load"
import { recommendSynthetic } from "./synthetic-pipeline"
import { AcademicRecord, type Grade } from "../schemas"

// Loaded once at collection, outside any test timeout (1 to 2 s alone, several times that in a busy full run).
const catalog = loadCatalog("data")

describe("local synthetic recommendation pipeline", () => {
  it("filters using the engine, retains evidence, suppresses dismissals and avoids duplicate courses", () => {
    const engine = createAcademicEngine(catalog)
    const record = JSON.parse(readFileSync("lib/engines/examples/record.json", "utf8"))
    const term = { season: "spring" as const, year: 2027 }
    const all = Object.keys(catalog.courses)
    const eligible = engine.filterCandidates(record, all, term).courses.filter((course) => course.decision === "candidate" && course.courseId && /^[a-z]{3}[1-4]/.test(course.courseId))
    expect(eligible.length).toBeGreaterThanOrEqual(2)
    const dismissed = eligible[0].courseId!
    const kept = eligible[1].courseId!
    const result = recommendSynthetic(engine, record, [dismissed, kept, kept.toUpperCase(), "BSC 2010", "not a course"], term, {}, {}, [dismissed.toUpperCase()])
    expect(result.dismissed).toEqual([dismissed])
    expect(result.results.map((item) => item.courseId)).toEqual([kept])
    expect(result.results[0].eligibility).toMatch(/^eligible/)
    expect(["confirmed_course_offering", "historical_course_offering"]).toContain(result.results[0].offeringState)
    expect(["eligible_for_target_term", "conditional_for_target_term"]).toContain(result.results[0].eligibilityState)
    expect(result.decisions.find((item) => item.courseId === "bsc2010")?.decision).toBe("excluded")
    expect(result.decisions.find((item) => item.input === "not a course")?.decision).toBe("excluded")
    expect(result.versions).toEqual(engine.filterCandidates(record, [kept], term).versions)
  }, 20000)
  it("fails closed when academic evidence versions differ", () => {
    const engine = createAcademicEngine(catalog)
    const record = JSON.parse(readFileSync("lib/engines/examples/record.json", "utf8"))
    const inconsistent = { ...engine, requirementFlags: (...args: Parameters<typeof engine.requirementFlags>) => {
      const result = engine.requirementFlags(...args)
      return { ...result, versions: { ...result.versions, recordVersion: "changed" } }
    } }
    expect(() => recommendSynthetic(inconsistent, record, ["BSC 2010"], { season: "spring", year: 2027 }, {}, {})).toThrow(/evidence changed/)
  }, 20000)
})

// Owner-reviewed handoff cases: exercise the same pipeline as the live service.
describe("retake handoff regressions", () => {
  const engine = createAcademicEngine(catalog)
  const term = { season: "spring" as const, year: 2027 }
  const baselineRecord = AcademicRecord.parse(JSON.parse(readFileSync("lib/engines/examples/record.json", "utf8")))
  // Select a scheduled, otherwise eligible open-major option so offering/prerequisite
  // exclusions do not mask the retake behavior under test.
  const baseline = recommendSynthetic(engine, baselineRecord, Object.keys(catalog.courses), term, {}, {})
  const target = baseline.results.find((r) => r.fillsRequirement === "yes" && r.fillsMajorSlot === "yes")!
  if (!target) throw new Error("Retake fixture needs an eligible open-major option")
  const withAttempt = (courseId: string, grade?: Grade, inProgress = false) => {
    const record = AcademicRecord.parse(JSON.parse(readFileSync("lib/engines/examples/record.json", "utf8")))
    record.attempts.push({ attemptId: "handoff-retake", courseId, credits: 3, source: "uf",
      status: inProgress ? "in_progress" : "completed", ...(grade ? { grade } : {}),
      term: inProgress ? record.currentTerm : { season: "spring", year: 2026 } })
    return AcademicRecord.parse(record)
  }

  it.each(["W", "E"] as const)("scores a %s retake with its still-open requirement and eligibility evidence", (grade) => {
    const record = withAttempt(target.courseId, grade)
    const result = recommendSynthetic(engine, record, [target.courseId], term, {}, {})
    expect(result.decisions[0]).toMatchObject({ decision: "candidate", taken: "not_passed" })
    expect(result.results).toHaveLength(1)
    expect(result.results[0]).toMatchObject({ courseId: target.courseId, fillsRequirement: "yes", fillsMajorSlot: "yes" })
    expect(result.results[0].requirements).toEqual(target.requirements)
    expect(result.results[0].reasons).toContain("Counts toward a requirement")
    expect(result.results[0].eligibility).toBe(target.eligibility)
  }, 20000)

  it.each(["A", "D"] as const)("keeps an already-held %s attempt out of scoring under the current data contract", (grade) => {
    const result = recommendSynthetic(engine, withAttempt(target.courseId, grade), [target.courseId], term, {}, {})
    expect(result.decisions[0]).toMatchObject({ decision: "excluded", taken: "passed" })
    expect(result.decisions[0].reasons[0].code).toBe("already_held")
    expect(result.results).toEqual([])
  }, 20000)

  it("does not score a missing-grade completion or a currently enrolled retake", () => {
    for (const inProgress of [false, true]) {
      const result = recommendSynthetic(engine, withAttempt(target.courseId, undefined, inProgress), [target.courseId], term, {}, {})
      expect(result.decisions[0].decision).toBe(inProgress ? "excluded" : "needs_check")
      expect(result.decisions[0].reasons.some((r) => r.code === (inProgress ? "already_held" : "missing_grade"))).toBe(true)
      expect(result.results).toEqual([])
    }
  }, 20000)

  it("records the repeatable-course limitation without bypassing the engine", () => {
    // Shaun identifies PSY4930 as repeatable, but catalog metadata cannot express it yet.
    // This characterizes the known gap; it is not acceptance of the exclusion policy.
    const result = recommendSynthetic(engine, withAttempt("psy4930", "A"), ["PSY4930"], term, {}, {})
    expect(result.decisions[0]).toMatchObject({ decision: "excluded", taken: "passed" })
    expect(result.decisions[0].reasons[0].code).toBe("already_held")
    expect(result.results).toEqual([])
  }, 20000)
})
