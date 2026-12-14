import { codeOfTerm } from "@/lib/terms"
import { describe, expect, it } from "vitest"
import { mockPlan, planDefaults } from "@/lib/mocks/plan-fixtures"
import { dropCard, holdOf, moveAll, moveCards, withSummer, withoutSummer } from "./plan-optimistic"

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

  it("leaves the plan alone for a fall or spring that isn't shown, and adds a summer it doesn't use yet", () => {
    expect(moveCards(plan, [code], "Fall 2031")).toBe(plan)
    const moved = moveCards(plan, [code], "Summer 2031")
    expect(moved.terms.find((t) => t.term === "Summer 2031")?.courses.map((c) => c.courseCode)).toEqual([code])
    const codes = moved.terms.map((t) => codeOfTerm(t.term))
    expect(codes).toEqual([...codes].sort())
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

describe("holdOf", () => {
  it("lists every planned class where it is, except the ones changing and the student's own", () => {
    const request = { ...planDefaults, locks: [{ courseCode: code, term: first.term }] }
    const hold = holdOf(plan, request, [second.courses.find((c) => c.courseCode)!.courseCode!])
    expect(hold.some((h) => h.courseCode === code)).toBe(false)
    expect(hold.length).toBe(plan.terms.flatMap((t) => t.courses.filter((c) => c.courseCode)).length - 2)
    expect(hold.every((h) => plan.terms.find((t) => t.term === h.term)!.courses.some((c) => c.courseCode === h.courseCode))).toBe(true)
  })
})

describe("moveAll", () => {
  it("trades two classes between their terms", () => {
    const other = second.courses.find((c) => c.courseCode)!.courseCode!
    const swapped = moveAll(plan, [{ courseCode: code, term: second.term }, { courseCode: other, term: first.term }])
    expect(swapped.terms[0].courses.some((c) => c.courseCode === other)).toBe(true)
    expect(swapped.terms[1].courses.some((c) => c.courseCode === code)).toBe(true)
  })
})

describe("a summer added by a move", () => {
  const summer = "Summer 2031"

  it("is planned while a class is there, and dropped once its last class moves back", () => {
    const there = withSummer(planDefaults, summer)
    expect(there).toMatchObject({ summer: true, summerTerms: [summer] })
    const movedIn = moveCards(plan, [code], summer)
    expect(withoutSummer(there, movedIn, summer)).toBe(there)
    const movedBack = moveCards(movedIn, [code], first.term)
    expect(withoutSummer(there, movedBack, summer)).toMatchObject({ summer: false, summerTerms: [] })
  })

  it("keeps a summer that still has classes, and the other chosen summers", () => {
    const two = { ...planDefaults, summer: true, summerTerms: ["Summer 2030", summer] }
    const movedIn = moveCards(moveCards(plan, [code], summer), [plan.terms[1].courses.find((c) => c.courseCode)!.courseCode!], summer)
    expect(withoutSummer(two, moveCards(movedIn, [code], first.term), summer)).toBe(two)
    expect(withoutSummer(two, dropCard(plan, code), summer)).toMatchObject({ summer: true, summerTerms: ["Summer 2030"] })
  })

  it("leaves fall, spring and summers chosen all at once alone", () => {
    expect(withoutSummer(planDefaults, plan, first.term)).toBe(planDefaults)
    const all = { ...planDefaults, summer: true }
    expect(withoutSummer(all, plan, summer)).toBe(all)
  })
})
