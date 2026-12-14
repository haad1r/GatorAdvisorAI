import type { PlanRequest, PlanTerm, PlanView } from "@/lib/api/types"
import { codeOfTerm } from "@/lib/terms"

const sum = (courses: PlanView["terms"][number]["courses"]) => courses.reduce((n, c) => n + c.credits, 0)

/** A summer the plan doesn't use yet, empty: where a class can be moved to add it. */
export function emptySummer(term: string): PlanTerm {
  return { term, credits: 0, creditCap: 12, summer: true, courses: [], code: null }
}

const byOrder = (a: PlanTerm, b: PlanTerm) => codeOfTerm(a.term).localeCompare(codeOfTerm(b.term))

/** The plan as it will look once a move saves, shown while the save runs. A summer not in the plan yet is added. */
export function moveCards(plan: PlanView, codes: string[], to: string): PlanView {
  const terms = plan.terms.some((t) => t.term === to) ? plan.terms : to.startsWith("Summer") ? [...plan.terms, emptySummer(to)].sort(byOrder) : null
  if (!terms) return plan
  const moving = terms.flatMap((t) => (t.term === to ? [] : t.courses.filter((c) => c.courseCode && codes.includes(c.courseCode))))
  if (!moving.length) return plan
  return {
    ...plan,
    terms: terms.map((t) => {
      const courses = t.term === to ? [...t.courses, ...moving] : t.courses.filter((c) => !moving.includes(c))
      return courses.length === t.courses.length && t.term !== to ? t : { ...t, courses, credits: sum(courses) }
    }),
  }
}

/** The request with this summer planned, if a moved class goes there and it isn't one already. */
export function withSummer(request: PlanRequest, term: string): PlanRequest {
  if (!term.startsWith("Summer")) return request
  if (request.summer && (!request.summerTerms || request.summerTerms.includes(term))) return request
  return { ...request, summer: true, summerTerms: [...(request.summer ? (request.summerTerms ?? []) : []), term] }
}

/** The request without this summer, once its last class has left it, so the planner doesn't fill it again. */
export function withoutSummer(request: PlanRequest, plan: PlanView, term: string): PlanRequest {
  if (!term.startsWith("Summer") || !request.summer || !request.summerTerms?.includes(term)) return request
  if (plan.terms.some((t) => t.term === term && t.courses.length > 0)) return request
  const summerTerms = request.summerTerms.filter((t) => t !== term)
  return { ...request, summer: summerTerms.length > 0, summerTerms }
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
