import { describe, expect, it } from "vitest"
import { mockPlan, planDefaults } from "@/lib/mocks/plan-fixtures"
import { dropCard, moveCards } from "./plan-optimistic"

const plan = mockPlan(planDefaults)
const [first, second] = plan.terms
const code = first.courses.find((c) => c.courseCode)!.courseCode!
const credits = first.courses.find((c) => c.courseCode === code)!.credits

describe("moveCards", () => {
  it("moves the card and its credits to the new term", () => {
    const moved = moveCards(plan, [code], second.term)
    expect(moved.terms[0].courses.some((c) => c.courseCode === code)).toBe(false)
    expect(moved.terms[1].courses.at(-1)?.courseCode).toBe(code)
    expect(moved.terms[0].credits).toBe(first.credits - credits)
    expect(moved.terms[1].credits).toBe(second.credits + credits)
  })

  it("leaves the plan alone for a term that isn't shown", () => {
    expect(moveCards(plan, [code], "Summer 2031")).toBe(plan)
  })

  it("leaves the plan alone when the card is already there", () => {
    expect(moveCards(plan, [code], first.term)).toBe(plan)
  })
})

describe("dropCard", () => {
  it("takes the card and its credits out", () => {
    const dropped = dropCard(plan, code)
    expect(dropped.terms[0].courses.some((c) => c.courseCode === code)).toBe(false)
    expect(dropped.terms[0].credits).toBe(first.credits - credits)
    expect(dropped.terms[1]).toBe(second)
  })
})
