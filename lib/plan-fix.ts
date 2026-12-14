import type { PlanRequest, PlanView } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"

const OVER = /^((?:Spring|Summer|Fall) \d{4}) has \d+ (?:locked )?credits, over/

const list = (codes: string[]) => {
  const names = codes.map(formatCourseCode)
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

/**
 * What "Fix plan" changes: plan from scratch instead of keeping classes where
 * they are, let the planner place again the classes the student put somewhere
 * that breaks the plan, and put back removed classes that others need. Null
 * when nothing here can help (a missed deadline, say).
 */
export function fixRequest(request: PlanRequest, plan: PlanView): { request: PlanRequest; message: string } | null {
  const errors = plan.checks.filter((c) => c.severity === "error")
  const blocked = plan.terms.flatMap((t) => t.courses.flatMap((c) => c.blockedBy))
  if (!errors.length && !blocked.length) return null

  const named = new Set(errors.flatMap((e) => e.courseCodes))
  const full = new Set(errors.flatMap((e) => OVER.exec(e.message)?.[1] ?? []))
  const released = request.locks.filter((l) => named.has(l.courseCode) || full.has(l.term)).map((l) => l.courseCode)
  const back = (request.removed ?? []).filter((c) => blocked.includes(c))
  const held = !!request.hold?.length
  if (!released.length && !back.length && !held) return null

  const next: PlanRequest = {
    ...request,
    hold: undefined,
    locks: request.locks.filter((l) => !released.includes(l.courseCode)),
    removed: (request.removed ?? []).filter((c) => !back.includes(c)),
  }
  const parts = [released.length ? `${list(released)} placed again` : null, back.length ? `${list(back)} put back` : null].filter(Boolean)
  return { request: next, message: parts.length ? `Fixed: ${parts.join(", ")}.` : "Fixed: your plan was rearranged around its problems." }
}
