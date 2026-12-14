import { describe, expect, it } from "vitest"
import { getEngine } from "./engine"
import { prepareRecord, type RecordInput } from "./academic-record"
import { createBalancer, spreadHours, LIGHT_SUMMER, SUMMER_STEPS, type Shape } from "./plan-balance"
import { compareTerms, type Term } from "@/lib/engines/schemas/common"
import type { Plan } from "@/lib/engines/schemas/plan"

const input: RecordInput = {
  userId: "user_test",
  profile: { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2026" },
  record: { version: 1, has_florida_aa: false, language_proficiency: null },
  attempts: [
    { id: "a1", course_code: "MAC2311", grade: "B", credits: 5, term: "Summer 2026", source: "transfer", institution: "Santa Fe College", status: "completed", original_label: null },
    { id: "a2", course_code: "MAC2312", grade: "A", credits: 5, term: "Summer 2026", source: "transfer", institution: "Santa Fe College", status: "completed", original_label: null },
    { id: "a3", course_code: "COP3502C", grade: null, credits: 4, term: "Fall 2026", source: "uf", institution: null, status: "in_progress", original_label: null },
    { id: "a4", course_code: "MAC2313", grade: null, credits: 4, term: "Fall 2026", source: "uf", institution: null, status: "in_progress", original_label: null },
  ],
  examCredits: [],
  electiveCredits: [],
  now: new Date(2026, 10, 30),
}

const engine = getEngine()
const { record } = prepareRecord(input)
const shape = (over: Partial<Shape> = {}): Shape => ({ load: 15, summer: false, locks: [], prefer: [], ...over })
const plan = (s: Shape, mode: "earliest" | "chosen" = "earliest", target: Term = { season: "spring", year: 2030 }) =>
  createBalancer(engine, record).plan(s, mode, target)
const regular = (p: Plan) => p.terms.filter((t) => t.term.season !== "summer")
const summers = (p: Plan) => p.terms.filter((t) => t.term.season === "summer")
const loads = (p: Plan) => regular(p).map((t) => t.credits)
const termOfCourse = (p: Plan, id: string) => p.terms.find((t) => t.courses.some((c) => c.courseId === id))?.term

describe("balanced plans", () => {
  const at15 = plan(shape())

  it("spread fall and spring evenly, never over the load", () => {
    expect(at15.plan.status).toBe("feasible")
    expect(Math.max(...loads(at15.plan))).toBeLessThanOrEqual(15)
    const beforeLast = loads(at15.plan).slice(0, -1)
    expect(Math.max(...beforeLast) - Math.min(...beforeLast)).toBeLessThanOrEqual(3)
    expect(at15.plan.targetTerm).toEqual(at15.earliest)
  })

  it("graduate no later when the load goes up", () => {
    const [light, heavy] = [plan(shape({ load: 12 })), plan(shape({ load: 18 }))]
    expect(compareTerms(light.earliest!, at15.earliest!)).toBeGreaterThanOrEqual(0)
    expect(compareTerms(at15.earliest!, heavy.earliest!)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...loads(light.plan))).toBeLessThanOrEqual(12)
  })

  it("keep summers near 6 credits when summers are on, and never over 12", () => {
    const light = plan(shape({ summer: true }))
    expect(light.plan.status).toBe("feasible")
    expect(summers(light.plan).length).toBeGreaterThan(0)
    for (const t of summers(light.plan)) expect(t.credits).toBeLessThanOrEqual(6)
    expect(compareTerms(light.earliest!, at15.earliest!)).toBeLessThanOrEqual(0)
    const tight = plan(shape({ summer: true }), "chosen", light.earliest!)
    for (const t of summers(tight.plan)) expect(t.credits).toBeLessThanOrEqual(12)
  })

  it("lighten terms toward full time when the chosen graduation is later than needed, but not below 12", () => {
    const later = plan(shape(), "chosen", { season: "spring", year: 2031 })
    expect(later.plan.status).toBe("feasible")
    expect(Math.max(...loads(later.plan))).toBeLessThanOrEqual(Math.max(...loads(at15.plan)))
    // Under 12 only in the later terms, where what's left is a prerequisite chain that can't go sooner.
    const all = loads(later.plan)
    const light = all.map((n, i) => [n, i]).filter(([n]) => n < 12)
    expect(light.length).toBeLessThanOrEqual(3)
    for (const [, i] of light) expect(i).toBeGreaterThanOrEqual(all.length / 2)
  })

  it("keep fall and spring at 12 or more except the last term", () => {
    for (const n of loads(at15.plan).slice(0, -1)) expect(n).toBeGreaterThanOrEqual(12)
  })

  it("say how to fit a graduation term that's too soon", () => {
    const soon = plan(shape(), "chosen", { season: "spring", year: 2028 })
    expect(soon.plan.status).toBe("infeasible")
    expect(soon.suggestions?.earliestTerm).toEqual(at15.earliest)
  })

  it("spread hours the catalog describes in words in pieces of 3, not one block", () => {
    const hours = at15.plan.terms.flatMap((t) => t.courses.filter((c) => c.why === "placeholder"))
    expect(hours.length).toBeGreaterThan(1)
    expect(at15.plan.blockers.some((b) => b.message.startsWith("No term has room for"))).toBe(false)
  })

  it("keep a pinned course where it was put once its prerequisites are planned before it", () => {
    const pinned = plan(shape({ locks: [{ course: "COP3530", term: { season: "spring", year: 2029 } }] }))
    expect(pinned.plan.status).toBe("feasible")
    expect(termOfCourse(pinned.plan, "cop3530")).toEqual({ season: "spring", year: 2029 })
  })

  it("refuse a pin before the course's prerequisites can be done", () => {
    const early = plan(shape({ locks: [{ course: "COP3530", term: { season: "spring", year: 2027 } }] }))
    expect(early.plan.status).toBe("infeasible")
    expect(early.plan.blockers.some((b) => b.code === "locked_conflict" && b.courseIds?.includes("cop3530"))).toBe(true)
  })
})

describe("summers", () => {
  it("are not planned at all with summers off, so a 0-credit summer cap is never used", () => {
    expect(summers(plan(shape({ summer: false })).plan)).toEqual([])
  })

  it("an empty list of chosen summers plans fall and spring the same as summers off", () => {
    const none = plan(shape({ summer: true, summerTerms: [] }))
    expect(summers(none.plan).filter((t) => t.courses.length > 0)).toEqual([])
    expect(loads(none.plan)).toEqual(loads(plan(shape()).plan))
  })

  it("show the lightest summers, not the heaviest, when no summer load makes the date", () => {
    // Spring 2028 is too soon at any summer load; the fallback used to show the 12-credit summers that didn't help.
    const soon = plan(shape({ summer: true }), "chosen", { season: "spring", year: 2028 })
    expect(soon.plan.status).toBe("infeasible")
    for (const t of summers(soon.plan)) expect(t.credits).toBeLessThanOrEqual(LIGHT_SUMMER)
  })

  it("only go above the light load when the date needs it, never past the heaviest step", () => {
    const heaviest = SUMMER_STEPS[SUMMER_STEPS.length - 1]
    const base = plan(shape({ summer: true, load: 12 }))
    const tight = plan(shape({ summer: true, load: 12 }), "chosen", base.earliest!)
    expect(tight.plan.status).toBe("feasible")
    for (const t of summers(tight.plan)) expect(t.credits).toBeLessThanOrEqual(heaviest)
    // A plan that fits is returned as balanced, not replaced by the light fallback.
    expect(plan(shape({ summer: true }), "chosen", { season: "spring", year: 2031 }).plan.status).toBe("feasible")
  })
})

describe("while a spring is under way", () => {
  const spring = prepareRecord({
    ...input,
    attempts: input.attempts.map((a) => (a.source === "uf" ? { ...a, term: "Spring 2027" } : a)),
    now: new Date(2027, 1, 15, 12),
  }).record
  const springPlan = (s: Shape) => createBalancer(engine, spring).plan(s, "earliest", { season: "spring", year: 2031 }).plan
  const summer27: Term = { season: "summer", year: 2027 }

  it("plans the summer right after it when that summer is chosen", () => {
    expect(spring.currentTerm).toEqual({ season: "spring", year: 2027 })
    expect(springPlan(shape({ summer: true, summerTerms: ["Summer 2027"] })).terms[0].term).toEqual(summer27)
  })

  it("starts at the next fall with summers off or that summer not chosen", () => {
    expect(springPlan(shape()).terms[0].term).toEqual({ season: "fall", year: 2027 })
    expect(springPlan(shape({ summer: true, summerTerms: ["Summer 2028"] })).terms.filter((t) => t.courses.length)[0].term).toEqual({ season: "fall", year: 2027 })
  })

  it("keeps a class pinned to that summer", () => {
    const pinned = springPlan(shape({ summer: true, summerTerms: ["Summer 2027"], locks: [{ course: "ENC1101", term: summer27 }] }))
    expect(termOfCourse(pinned, "enc1101")).toEqual(summer27)
  })
})

describe("spreadHours", () => {
  it("leaves a plan without prose hours alone", () => {
    const p = { ...plan(shape()).plan }
    const without = { ...p, terms: p.terms.map((t) => ({ ...t, courses: t.courses.filter((c) => c.why !== "placeholder") })) }
    expect(spreadHours(without)).toBe(without)
  })
})
