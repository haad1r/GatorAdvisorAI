import type { PlanRequest, PlanView } from "@/lib/api/types"

const sum = (courses: PlanView["terms"][number]["courses"]) => courses.reduce((n, c) => n + c.credits, 0)

/** The plan as it will look once a move saves, shown while the save runs. A term not on screen leaves it as is. */
export function moveCards(plan: PlanView, codes: string[], to: string): PlanView {
  if (!plan.terms.some((t) => t.term === to)) return plan
  const moving = plan.terms.flatMap((t) => (t.term === to ? [] : t.courses.filter((c) => c.courseCode && codes.includes(c.courseCode))))
  if (!moving.length) return plan
  return {
    ...plan,
    terms: plan.terms.map((t) => {
      const courses = t.term === to ? [...t.courses, ...moving] : t.courses.filter((c) => !moving.includes(c))
      return courses.length === t.courses.length && t.term !== to ? t : { ...t, courses, credits: sum(courses) }
    }),
  }
}

/** The plan without one course, shown while its removal saves. */
export function dropCard(plan: PlanView, code: string): PlanView {
  return {
    ...plan,
    terms: plan.terms.map((t) => {
      const courses = t.courses.filter((c) => c.courseCode !== code)
      return courses.length === t.courses.length ? t : { ...t, courses, credits: sum(courses) }
    }),
  }
}

/** Every planned class except these, where it is now: kept in place while the student changes something else. */
export function holdOf(plan: PlanView, request: PlanRequest, except: string[] = []): NonNullable<PlanRequest["hold"]> {
  const skip = new Set([...except, ...request.locks.map((l) => l.courseCode), ...(request.removed ?? [])])
  return plan.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode && !skip.has(c.courseCode) ? [{ courseCode: c.courseCode, term: t.term }] : [])))
}

/** Several moves at once (a swap): each group of courses to its term. */
export function moveAll(plan: PlanView, locks: { courseCode: string; term: string }[]): PlanView {
  const byTerm = new Map<string, string[]>()
  for (const l of locks) byTerm.set(l.term, [...(byTerm.get(l.term) ?? []), l.courseCode])
  return [...byTerm].reduce((p, [term, codes]) => moveCards(p, codes, term), plan)
}
