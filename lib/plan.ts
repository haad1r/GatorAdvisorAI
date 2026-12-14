import type { FieldErrors } from "@/lib/forms"
import type { PlanHistoryTerm, PlanRequest } from "@/lib/api/types"
import { COURSE_CODE, TERM } from "@/lib/coursework"

/** Credits the UF meter measures against: only classes taken at UF count here, not exam or transfer credit. */
export const UF_CREDIT_GOAL = 120

const NOT_EARNED = ["W", "WF", "E", "F", "U", "I", "NG"]

/** UF credits taken, this term and planned. */
export function ufCredits(history: PlanHistoryTerm[], planned: number) {
  const sum = (status: PlanHistoryTerm["status"]) =>
    history
      .filter((t) => t.status === status)
      .flatMap((t) => t.courses)
      .filter((c) => !c.transfer && !NOT_EARNED.includes(c.grade ?? ""))
      .reduce((n, c) => n + c.credits, 0)
  const [taken, now] = [sum("done"), sum("now")]
  return { taken, now, planned, total: taken + now + planned }
}

/** A planner default, not a UF rule. */
export const DEFAULT_CREDIT_CAP = 15
export const MIN_CREDIT_CAP = 6
export const MAX_CREDIT_CAP = 18
export const MAX_LOCKS = 60
export const MAX_HOLD = 120
export const MAX_PREFER = 60
export const MAX_REMOVED = 60
/** Programs one plan can cover: majors, minors and certificates together. */
export const MAX_PLAN_PROGRAMS = 6

const ORDER: Record<string, number> = { Spring: 0, Summer: 1, Fall: 2 }

/** Sortable number for "Fall 2027". */
export function termIndex(term: string) {
  const [season, year] = term.split(" ")
  return Number(year) * 3 + ORDER[season]
}

/** Fall and spring terms from `first` for `count` terms, for the graduation picker. */
export function regularTerms(first: string, count: number) {
  let [season, year] = [first.split(" ")[0], Number(first.split(" ")[1])]
  if (season === "Summer") season = "Fall"
  const out: string[] = []
  while (out.length < count) {
    out.push(`${season} ${year}`)
    if (season === "Spring") season = "Fall"
    else [season, year] = ["Spring", year + 1]
  }
  return out
}

export function validatePlanRequest(r: Partial<PlanRequest> | null | undefined): FieldErrors {
  const errors: FieldErrors = {}
  const add = (key: string, msg: string) => (errors[key] ??= []).push(msg)
  if (typeof r?.targetTerm !== "string" || !TERM.test(r.targetTerm)) add("targetTerm", "Choose the term you plan to graduate.")
  if (!Number.isInteger(r?.creditCap) || r!.creditCap! < MIN_CREDIT_CAP || r!.creditCap! > MAX_CREDIT_CAP)
    add("creditCap", `Choose between ${MIN_CREDIT_CAP} and ${MAX_CREDIT_CAP} credits per term.`)
  if (typeof r?.summer !== "boolean") add("summer", "Say whether to plan summer terms.")
  if (r?.targetMode !== undefined && r.targetMode !== "earliest" && r.targetMode !== "chosen")
    add("targetMode", "Choose the earliest term or a term of your own.")
  const prefer = r?.prefer
  if (prefer !== undefined && (!Array.isArray(prefer) || prefer.length > MAX_PREFER || prefer.some((c) => typeof c !== "string" || !COURSE_CODE.test(c))))
    add("prefer", "Swapped courses need a course code.")
  const programs = r?.programs
  if (programs !== undefined && (!Array.isArray(programs) || programs.length > 3 || programs.some((id) => typeof id !== "string" || !/^[a-z0-9_-]+$/.test(id))))
    add("programs", "Choose up to 3 programs to add.")
  const programIds = r?.programIds
  if (
    programIds !== undefined &&
    (!Array.isArray(programIds) || programIds.length < 1 || programIds.length > MAX_PLAN_PROGRAMS || new Set(programIds).size !== programIds.length || programIds.some((id) => typeof id !== "string" || !/^[a-z0-9_-]+$/.test(id)))
  )
    add("programIds", `Choose 1 to ${MAX_PLAN_PROGRAMS} programs, each once.`)
  const summerTerms = r?.summerTerms
  if (summerTerms !== undefined && (!Array.isArray(summerTerms) || summerTerms.length > 12 || summerTerms.some((t) => typeof t !== "string" || !/^Summer \d{4}$/.test(t))))
    add("summerTerms", "Choose summers like Summer 2027.")
  const removed = r?.removed ?? (r as { avoid?: unknown } | undefined)?.avoid
  if (removed !== undefined && (!Array.isArray(removed) || removed.length > MAX_REMOVED || removed.some((c) => typeof c !== "string" || !COURSE_CODE.test(c))))
    add("removed", "Removed courses need a course code.")
  const locks = r?.locks
  if (
    !Array.isArray(locks) ||
    locks.length > MAX_LOCKS ||
    locks.some((l) => !l || !COURSE_CODE.test(l.courseCode) || !TERM.test(l.term) || (l.forHours !== undefined && !/^[a-z0-9_-]+\/[a-z0-9_-]+$/.test(l.forHours)))
  )
    add("locks", "Locked courses need a course code and a term.")
  else if (new Set(locks.map((l) => l.courseCode)).size !== locks.length) add("locks", "A course can only be locked into one term.")
  return errors
}
