import type { PlanView } from "@/lib/api/types"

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
