import { describe, expect, it } from "vitest"
import { fixRequest } from "./plan-fix"
import { mockPlan, planDefaults } from "@/lib/mocks/plan-fixtures"
import type { PlanCheckItem, PlanRequest, PlanView } from "@/lib/api/types"

const plan = mockPlan(planDefaults)
const withChecks = (checks: PlanCheckItem[], p: PlanView = plan): PlanView => ({ ...p, checks })
const error = (message: string, courseCodes: string[] = [], term: string | null = null): PlanCheckItem => ({ code: "locked_conflict", severity: "error", message, term, courseCodes })

describe("fixRequest", () => {
  it("is null for a plan without problems", () => {
    expect(fixRequest({ ...planDefaults, hold: [{ courseCode: "COP3530", term: "Fall 2027" }] }, withChecks([]))).toBeNull()
  })

  it("lets the planner place again a class the student put where it breaks the plan, and plans from scratch", () => {
    const request: PlanRequest = { ...planDefaults, locks: [{ courseCode: "COP3530", term: "Spring 2027" }, { courseCode: "PHI3681", term: "Fall 2028" }], hold: [{ courseCode: "CDA3101", term: "Fall 2027" }] }
    const fix = fixRequest(request, withChecks([error("COP 3530 is locked to Spring 2027, but its requisites won't be met then.", ["COP3530"])]))!
    expect(fix.request.locks).toEqual([{ courseCode: "PHI3681", term: "Fall 2028" }])
    expect(fix.request.hold).toBeUndefined()
    expect(fix.message).toBe("Fixed: COP 3530 placed again.")
  })

  it("frees a term over its credit limit", () => {
    const request: PlanRequest = { ...planDefaults, locks: [{ courseCode: "COP3530", term: "Spring 2027" }, { courseCode: "PHI3681", term: "Spring 2027" }] }
    const fix = fixRequest(request, withChecks([error("Spring 2027 has 18 locked credits, over its 15-credit cap.")]))!
    expect(fix.request.locks).toEqual([])
    expect(fix.message).toBe("Fixed: COP 3530 and PHI 3681 placed again.")
  })

  it("puts back a removed class that others need", () => {
    const removed = mockPlan({ ...planDefaults, removed: ["COP3530"] })
    const fix = fixRequest({ ...planDefaults, removed: ["COP3530"] }, removed)!
    expect(fix.request.removed).toEqual([])
    expect(fix.message).toBe("Fixed: COP 3530 put back.")
  })

  it("only plans from scratch when that's all it can do", () => {
    const fix = fixRequest({ ...planDefaults, hold: [{ courseCode: "CDA3101", term: "Fall 2027" }] }, withChecks([error("Something is off.")]))!
    expect(fix.request.hold).toBeUndefined()
    expect(fix.message).toBe("Fixed: your plan was rearranged around its problems.")
  })

  it("is null when nothing it can change would help", () => {
    expect(fixRequest(planDefaults, withChecks([error("COT 3100 is needed by Fall 2026 for Critical Tracking.", ["COT3100"])]))).toBeNull()
  })
})
