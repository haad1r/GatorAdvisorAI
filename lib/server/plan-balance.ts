import "server-only"
import { timedSync } from "@/lib/server/timing"
import type { AcademicEngine } from "@/lib/engines"
import { compareTerms, nextRegularTerm, toCourseId, type Term } from "@/lib/engines/schemas/common"
import type { Plan } from "@/lib/engines/schemas/plan"
import type { AcademicRecord } from "@/lib/engines/schemas/record"

/*
 * The engine's planner fills each term to its cap before the next, so a plain
 * 15-credit cap front-loads and leaves the last terms nearly empty. This layer
 * picks per-term caps (the engine's `termCaps`) so fall and spring loads come
 * out even, and summers stay light: about 6 credits, never more than 12.
 */

/** Fall and spring terms aim for at least this many credits (UF's full-time load), unless the student's own load is lower. */
export const FULL_TIME = 12
export const LIGHT_SUMMER = 6
export const SUMMER_STEPS = [6, 9, 12] as const
export const MIN_LOAD = 6
export const MAX_LOAD = 18
/** How far ahead to look for a graduation term: eight years of fall and spring. */
export const SEARCH_TERMS = 16
const ASSUMED_CREDITS = 3
const HOURS_PIECE = 3

export type Shape = {
  /** Credits per fall or spring term, at most. */
  load: number
  summer: boolean
  /** The summers to plan ("Summer 2027"); without it every summer, when `summer` is on. */
  summerTerms?: string[]
  locks: { course: string; term: Term }[]
  prefer: string[]
  programIds?: string[]
  /**
   * Hours described in words that are already filled, by requirement
   * ("ugeng-cps_bscs/interdisciplinary-electives"): a minor's courses, or a
   * course the student chose for them.
   */
  covered?: { group: string; credits: number }[]
}

export type Suggestions = { earliestTerm: Term | null; loadForTarget: number | null; summer: boolean }

export type Balanced = {
  plan: Plan
  /** Earliest graduation at this load (with light summers when summers are on); null when none within reach works. */
  earliest: Term | null
  /** Ways to make an infeasible plan fit; null when it fits. */
  suggestions: Suggestions | null
  /** Blockers no choice here can fix (a Critical Tracking milestone already missed). */
  standing: string[]
}

type Planner = Pick<AcademicEngine, "generatePlan" | "validatePlan" | "catalog">

export function following(t: Term): Term {
  if (t.season === "spring") return { season: "summer", year: t.year }
  if (t.season === "summer") return { season: "fall", year: t.year }
  return { season: "spring", year: t.year + 1 }
}

/** The first term a plan can hold: the summer after a spring, when the student plans one, otherwise the next fall or spring. */
export const firstPlanTerm = (current: Term) => following(current)

/** Fall and spring terms from the next one, for SEARCH_TERMS terms. */
export function regularTargets(record: AcademicRecord): Term[] {
  const out = [nextRegularTerm(record.currentTerm)]
  while (out.length < SEARCH_TERMS) out.push(nextRegularTerm(out[out.length - 1]))
  return out
}

const key = (t: Term) => `${t.season} ${t.year}`
const named = (t: Term) => `${t.season.charAt(0).toUpperCase()}${t.season.slice(1)} ${t.year}`
/** Is this term one the plan may use? Fall and spring always; a summer when summers are on and it's chosen. */
const plans = (shape: Pick<Shape, "summer" | "summerTerms">, t: Term) =>
  t.season !== "summer" || (shape.summer && (!shape.summerTerms || shape.summerTerms.includes(named(t))))
const sum = (cs: { credits: number }[]) => cs.reduce((n, c) => n + c.credits, 0)
const label = (t: Term) => `${t.season[0].toUpperCase()}${t.season.slice(1)} ${t.year}`
const isHoursBlocker = (r: { code: string; message: string }) => r.code === "credit_cap" && r.message.startsWith("No term has room for")
const isLockRequisiteBlocker = (r: { code: string; message: string }) => r.code === "locked_conflict" && r.message.includes("requisites won't be met")
const statusOf = (p: Pick<Plan, "blockers" | "unplacedCourses" | "unplacedSlots">): Plan["status"] =>
  p.blockers.length || p.unplacedCourses.length || p.unplacedSlots.length ? "infeasible" : "feasible"

/**
 * The engine places hours for a requirement described in prose (a 14-credit
 * "approved electives" block) whole, in one term, so a load under 14 can never
 * fit them. Here they're taken out and spread in 3-credit pieces into the
 * earliest terms with room under their caps.
 */
export function spreadHours(plan: Plan, filled?: Shape["covered"]): Plan {
  const blocks = [
    ...plan.terms.flatMap((t) => t.courses.filter((c) => c.why === "placeholder").map((c) => ({ label: c.label, slotIds: c.slotIds, credits: c.credits, notes: c.notes }))),
    ...plan.unplacedCourses.filter((u) => u.courseId === null).map((u) => ({ label: u.label, slotIds: u.slotIds, credits: u.credits, notes: [] })),
  ]
  if (!blocks.length) return plan
  for (const f of filled ?? []) {
    let left = f.credits
    for (const b of blocks)
      if (left > 0 && b.slotIds.some((id) => id.split("#")[0] === f.group)) {
        const take = Math.min(b.credits, left)
        b.credits -= take
        left -= take
      }
  }
  const terms = plan.terms.map((t) => {
    const courses = t.courses.filter((c) => c.why !== "placeholder")
    return { ...t, courses, credits: sum(courses) }
  })
  const left: Plan["unplacedCourses"] = []
  for (const b of blocks) {
    let remaining = b.credits
    while (remaining > 1e-9) {
      const piece = Math.min(HOURS_PIECE, remaining)
      // The earliest term with room: filling the emptiest would stretch a plan out to a far-off graduation term.
      const t = terms.find((x) => !x.locked && x.creditCap - x.credits + 1e-9 >= piece)
      if (!t) break
      const same = t.courses.find((c) => c.why === "placeholder" && c.label === b.label)
      if (same) same.credits += piece
      else t.courses.push({ courseId: null, label: b.label, why: "placeholder", slotIds: b.slotIds, credits: piece, locked: false, offering: "confirmed", deadline: null, notes: b.notes })
      t.credits += piece
      remaining -= piece
    }
    if (remaining > 1e-9)
      left.push({
        courseId: null,
        label: b.label,
        slotIds: b.slotIds,
        credits: remaining,
        reasons: [{ code: "credit_cap", message: `No room left for ${remaining} credits of "${b.label}" by ${label(plan.targetTerm)}.` }],
      })
  }
  const covered = new Set(blocks.flatMap((b) => b.slotIds))
  const short = new Set(left.flatMap((l) => l.slotIds))
  const next = {
    unplacedCourses: [...plan.unplacedCourses.filter((u) => u.courseId !== null), ...left],
    unplacedSlots: plan.unplacedSlots.filter((s) => !covered.has(s.slotId) || short.has(s.slotId)),
    blockers: [...plan.blockers.filter((b) => !isHoursBlocker(b)), ...left.flatMap((l) => l.reasons)],
  }
  return { ...plan, ...next, status: statusOf(next), terms, totals: { ...plan.totals, planned: sum(terms) } }
}

export function createBalancer(engine: Planner, record: AcademicRecord) {
  const start = firstPlanTerm(record.currentTerm)
  const memo = new Map<string, Plan>()
  const lockCredits = (shape: Shape, t: Term) =>
    shape.locks
      .filter((l) => compareTerms(l.term, t) === 0)
      .reduce((n, l) => n + (engine.catalog.courses[toCourseId(l.course)]?.creditsMin ?? ASSUMED_CREDITS), 0)

  function termsTo(target: Term, shape: Pick<Shape, "summer" | "summerTerms">) {
    const out: Term[] = []
    for (let t = start; compareTerms(t, target) <= 0; t = following(t)) if (plans(shape, t)) out.push(t)
    return out
  }

  /**
   * A locked course is checked against the other locks only, before the rest
   * is placed, so locking COP 3530 after its planned prerequisites still reads
   * as a conflict. The validator checks the finished plan in order; keep only
   * the conflicts it confirms.
   */
  function recheckLocks(plan: Plan): Plan {
    const doubtful = plan.blockers.filter(isLockRequisiteBlocker)
    if (!doubtful.length) return plan
    const broken = new Set(
      engine.validatePlan(record, plan).issues.filter((i) => i.severity === "error" && i.code === "prerequisite_chain").flatMap((i) => i.courseIds ?? [])
    )
    const blockers = plan.blockers.filter((b) => !isLockRequisiteBlocker(b) || (b.courseIds ?? []).some((id) => broken.has(id)))
    return { ...plan, blockers, status: statusOf({ ...plan, blockers }) }
  }

  type Caps = { fallSpring: number; summer: number; overrides?: Map<string, number> }

  function run(shape: Shape, target: Term, caps: Caps): Plan {
    // Summers the student didn't choose are locked, so the engine adds nothing to them.
    const terms = termsTo(target, { summer: shape.summer })
    const skipped = terms.filter((t) => !plans(shape, t))
    const capOf = (t: Term) =>
      // `|| 1` keeps a summer term's cap above 0. No caller reaches it today: a summer term is only in `terms` when
      // summers are on, and then the cap is one of SUMMER_STEPS (6 or more); with summers off there are no summer
      // terms at all (test "are not planned at all with summers off"). Removing it changes no plan; it is only a guard.
      Math.max(lockCredits(shape, t), caps.overrides?.get(key(t)) ?? (t.season === "summer" ? caps.summer || 1 : caps.fallSpring))
    const termCaps = terms.map((t) => ({ term: t, credits: capOf(t) }))
    const id = JSON.stringify([shape, key(target), termCaps.map((c) => c.credits)])
    let plan = memo.get(id)
    if (!plan) {
      const raw = engine.generatePlan(record, {
        targetTerm: target,
        ...(terms.length && { startTerm: terms[0] }),
        creditCap: caps.fallSpring,
        termCaps,
        summer: shape.summer,
        ...(skipped.length && { lockedTerms: skipped }),
        locks: shape.locks,
        prefer: shape.prefer,
        ...(shape.programIds && { programIds: shape.programIds }),
      })
      const chosen = { ...raw, terms: raw.terms.filter((t) => plans(shape, t.term) || t.courses.length > 0) }
      plan = recheckLocks(spreadHours(chosen, shape.covered))
      memo.set(id, plan)
    }
    return plan
  }

  /**
   * Blockers no load or graduation term can fix, such as a Critical Tracking
   * milestone that has already passed. They're reported, but a plan with only
   * these still counts as fitting, or nothing ever would.
   */
  const standingMemo = new Map<string, Set<string>>()
  function standing(shape: Shape): Set<string> {
    const id = JSON.stringify([shape.summer, shape.summerTerms, shape.prefer, shape.programIds])
    let found = standingMemo.get(id)
    if (!found) {
      const targets = regularTargets(record)
      const generous = run({ ...shape, locks: [], load: MAX_LOAD }, targets[targets.length - 1], { fallSpring: MAX_LOAD, summer: shape.summer ? SUMMER_STEPS[SUMMER_STEPS.length - 1] : 0 })
      found = new Set(generous.blockers.filter((b) => b.code === "deadline_unreachable").map((b) => b.message))
      standingMemo.set(id, found)
    }
    return found
  }
  const fitsFor = (shape: Shape) => {
    const fixed = standing(shape)
    return (p: Plan) => !p.unplacedCourses.length && !p.unplacedSlots.length && p.blockers.every((b) => fixed.has(b.message))
  }
  const asFitting = (p: Plan): Plan => (p.status === "feasible" ? p : { ...p, status: "feasible" })

  /** The first graduation term where everything fits at this load, or null. */
  function earliest(shape: Shape, summerCap: number): Term | null {
    const fits = fitsFor(shape)
    const targets = regularTargets(record)
    const at = (t: Term) => fits(run(shape, t, { fallSpring: shape.load, summer: summerCap }))
    if (!at(targets[targets.length - 1])) return null
    let [lo, hi] = [0, targets.length - 1]
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (at(targets[mid])) hi = mid
      else lo = mid + 1
    }
    return targets[lo]
  }

  /**
   * Fall and spring terms one at a time, each as light as an even share of
   * what's left allows while the rest still fits: the greedy planner would
   * otherwise leave all the slack in the last terms.
   */
  function smooth(shape: Shape, target: Term, plan: Plan, caps: Caps): Plan {
    const fits = fitsFor(shape)
    const regular = plan.terms.filter((t) => t.term.season !== "summer" && !t.locked)
    const overrides = new Map<string, number>()
    let best = plan
    let left = sum(regular)
    for (let i = 0; i < regular.length - 1; i++) {
      const t = regular[i].term
      // An even share of what's left, but not under a full-time load: later terms come out lighter instead.
      const share = Math.max(Math.ceil(left / (regular.length - i)), Math.min(FULL_TIME, shape.load))
      for (let cap = share; cap < caps.fallSpring; cap++) {
        const tried = run(shape, target, { ...caps, overrides: new Map([...overrides, [key(t), cap]]) })
        if (fits(tried)) {
          overrides.set(key(t), cap)
          best = tried
          break
        }
      }
      left -= best.terms.find((x) => compareTerms(x.term, t) === 0)?.credits ?? 0
    }
    return best
  }

  /**
   * The lightest even load that still fits by `target`. Summers are tried at
   * each step of `summerSteps` in turn, so a summer only gets heavier when
   * lighter summers can't make the date.
   */
  function balance(shape: Shape, target: Term, summerSteps: readonly number[], even: boolean): Plan | null {
    const fits = fitsFor(shape)
    const front = run(shape, target, { fallSpring: shape.load, summer: summerSteps[summerSteps.length - 1] })
    if (!fits(front)) return null
    const terms = termsTo(target, shape)
    const regular = terms.filter((t) => t.season !== "summer").length
    const summers = terms.length - regular
    for (const s of summerSteps) {
      const evenShare = Math.ceil(Math.max(0, front.totals.planned - s * summers) / Math.max(1, regular))
      const lowest = Math.max(evenShare, Math.min(FULL_TIME, shape.load), 1)
      for (let c = Math.min(lowest, shape.load); c <= shape.load; c++) {
        const caps = { fallSpring: c, summer: s }
        const p = run(shape, target, caps)
        if (fits(p)) return even ? smooth(shape, target, p, caps) : p
      }
    }
    return front
  }

  function loadFor(shape: Shape, target: Term): number | null {
    const heaviest = shape.summer ? SUMMER_STEPS[SUMMER_STEPS.length - 1] : 0
    for (let load = shape.load + 1; load <= MAX_LOAD; load++)
      if (fitsFor(shape)(run({ ...shape, load }, target, { fallSpring: load, summer: heaviest }))) return load
    return null
  }

  function suggest(shape: Shape, target: Term, soonest: Term | null): Suggestions {
    return {
      earliestTerm: soonest,
      loadForTarget: loadFor(shape, target),
      summer: !shape.summer && fitsFor({ ...shape, summer: true })(run({ ...shape, summer: true }, target, { fallSpring: shape.load, summer: SUMMER_STEPS[SUMMER_STEPS.length - 1] })),
    }
  }

  /**
   * earliest: graduate as soon as this load allows. chosen: graduate in
   * `target`, spreading the courses so every term gets lighter when there's time.
   * `smooth: false` skips evening out term by term, for quick previews.
   */
  function plan(shape: Shape, mode: "earliest" | "chosen", target: Term, { smooth = true } = {}): Balanced {
    const soonest = earliest(shape, shape.summer ? LIGHT_SUMMER : 0)
    const goal = mode === "earliest" && soonest ? soonest : target
    const steps = !shape.summer ? [0] : mode === "earliest" && soonest ? [LIGHT_SUMMER] : SUMMER_STEPS
    const balanced = balance(shape, goal, steps, smooth)
    const fixed = [...standing(shape)]
    if (balanced && fitsFor(shape)(balanced)) return { plan: asFitting(balanced), earliest: soonest, suggestions: null, standing: fixed }
    // Heavier summers didn't make it fit, so show the plan with the lightest ones (`steps[0]`: 6 credits, or
    // 0 with summers off) rather than the heaviest, which only looked maxed out without helping. This changes
    // what a saved plan shows only when it can't fit anyway; a plan that fits is returned above, unchanged.
    const attempt = run(shape, goal, { fallSpring: shape.load, summer: steps[0] })
    return { plan: attempt, earliest: soonest, suggestions: suggest(shape, goal, soonest), standing: fixed }
  }

  return { plan: (...args: Parameters<typeof plan>) => timedSync("planner", () => plan(...args)), earliest }
}
