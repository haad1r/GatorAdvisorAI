import "server-only"
import { ufCredits } from "@/lib/plan"
import { toDisplayCode } from "@/lib/engines"
import type { Catalog, RequisiteNode } from "@/lib/engines/schemas/catalog"
import type { Term } from "@/lib/engines/schemas/common"
import type { Plan, PlanCheck, PlanOptions, PlannedCourse } from "@/lib/engines/schemas/plan"
import type { ProgramSummary } from "@/lib/engines/schemas/student"
import { termName } from "@/lib/server/audit-view"
import type { Suggestions } from "@/lib/server/plan-balance"
import type { PlanCheckItem, PlanRequest, PlanView, ProgramOutlook } from "@/lib/api/types"

/* The planner's results in the shapes /plan shows. Values are copied, never recalculated. */

/** The planner doesn't cover these, whatever the result says. */
export const NOT_INCLUDED = [
  "Free electives: you may need more courses to reach your program's total credits.",
  "UF residency and upper-division credit minimums.",
  "Class times, seats, holds and permissions. A course in the plan isn't a registration guarantee.",
]

export function parseTermName(text: string): Term {
  const [season, year] = text.split(" ")
  return { season: season.toLowerCase() as Term["season"], year: Number(year) }
}

export function toPlanOptions(request: PlanRequest): PlanOptions {
  return {
    targetTerm: parseTermName(request.targetTerm),
    creditCap: request.creditCap,
    summer: request.summer,
    locks: request.locks.map((l) => ({ course: l.courseCode, term: parseTermName(l.term) })),
    prefer: request.prefer ?? [],
  }
}


/** What the balancer worked out around the plan. */
export type PlanContext = {
  mode: "earliest" | "chosen"
  load: number
  earliest: Term | null
  suggestions: Suggestions | null
  /** Courses the student already has, never offered as a swap. */
  held: Set<string>
  /** Blocker messages no choice can fix, reported as "tracking_missed". */
  standing?: string[]
  shared?: PlanView["shared"]
  /** Courses the server pinned (senior projects at the end), shown as the planner's choice, not the student's. */
  pinned?: Set<string>
  /** Courses the student is registered for in a later term. */
  registered?: Set<string>
  history?: PlanView["history"]
  earlier?: PlanView["earlier"]
  /** Courses the student chose for credits described in words, and which requirement's. */
  chosenFor?: Map<string, string>
  /** Taken courses counted for credits described in words, as sentences. */
  heldNotes?: string[]
  /** Courses the student took out of the plan. */
  removed?: Set<string>
  /** A course the student has no attempt of but a held higher course vouches for. */
  vouched?: (courseId: string) => boolean
}

const POOL_OPTIONS = 25

const WHY_LABEL: Partial<Record<PlannedCourse["why"], string>> = {
  prerequisite: "Prerequisite",
  corequisite: "Corequisite",
  locked: "Your pick",
}

/** "ugeng-cps_bscs/interdisciplinary-electives" -> "Interdisciplinary Electives". */
function groupName(catalog: Catalog, id: string) {
  const [programId, key] = id.split("/")
  return catalog.programs[programId]?.requirements.find((g) => g.key === key)?.name ?? null
}

/** The requirement a planned course counts toward, as its group is named ("Major Electives"); a second program's name goes first. */
function requirementOf(plan: Plan, catalog: Catalog, c: PlannedCourse): string | null {
  const primary = plan.programIds[0]
  for (const slotId of c.slotIds) {
    const [programId, rest] = slotId.split("/")
    const group = catalog.programs[programId]?.requirements.find((g) => g.key === rest?.split("#")[0])
    if (!group) continue
    const name = group.name.replace(/\s*\(derived from model plan\)/i, "")
    return programId === primary ? name : `${catalog.programs[programId].name}: ${name}`
  }
  return WHY_LABEL[c.why] ?? null
}
const CHOICE_OPTIONS = 40

function leaves(node: RequisiteNode | null | undefined): string[] {
  if (!node) return []
  if (node.type === "and" || node.type === "or") return node.items.flatMap(leaves)
  return node.type === "course" ? [node.course_id] : []
}

/** Can this tree be met by `available`? Text the data can't read is assumed met; the validator reports it. */
function satisfiable(node: RequisiteNode | null | undefined, available: (id: string) => boolean): boolean {
  if (!node) return true
  if (node.type === "and") return node.items.every((n) => satisfiable(n, available))
  if (node.type === "or") return node.items.some((n) => satisfiable(n, available))
  return node.type === "course" ? available(node.course_id) : true
}

/**
 * Planned courses that can't be taken because a course they need, directly
 * or through another planned course, was removed, mapped to those removed
 * courses. An alternative the plan still has ("COP 3530 or ...") clears it.
 */
function blockedCourses(plan: Plan, catalog: Catalog, context: PlanContext) {
  const removed = context.removed ?? new Set<string>()
  const blocked = new Map<string, Set<string>>()
  if (!removed.size) return blocked
  const planned = plan.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseId ? [c.courseId] : [])))
  const available = (id: string) =>
    !blocked.has(id) && !(removed.has(id) && !context.held.has(id)) && (context.held.has(id) || planned.includes(id) || !!context.vouched?.(id))
  const trees = (id: string) => [catalog.courses[id]?.prerequisite?.tree, catalog.courses[id]?.corequisite?.tree]
  for (let changed = true; changed; ) {
    changed = false
    for (const id of planned) {
      if (blocked.has(id) || trees(id).every((t) => satisfiable(t, available))) continue
      const needs = trees(id).flatMap(leaves)
      const because = new Set(needs.filter((n) => removed.has(n)))
      for (const n of needs) for (const r of blocked.get(n) ?? []) because.add(r)
      if (!because.size) continue
      blocked.set(id, because)
      changed = true
    }
  }
  return blocked
}

/** For each planned course, how many later planned courses need it first, directly or through others. */
function unlockCounts(plan: Plan, catalog: Catalog) {
  const planned = new Set(plan.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseId ? [c.courseId] : []))))
  const dependents = new Map<string, Set<string>>()
  for (const id of planned)
    for (const pre of leaves(catalog.courses[id]?.prerequisite?.tree))
      if (planned.has(pre) && pre !== id) (dependents.get(pre) ?? dependents.set(pre, new Set()).get(pre)!).add(id)
  const count = (id: string) => {
    const seen = new Set<string>()
    const walk = (x: string) => {
      for (const d of dependents.get(x) ?? [])
        if (!seen.has(d)) {
          seen.add(d)
          walk(d)
        }
    }
    walk(id)
    return seen.size
  }
  return new Map([...planned].map((id) => [id, count(id)]))
}

function swapOptions(plan: Plan, catalog: Catalog, courseId: string, slotIds: string[], taken: Set<string>) {
  const slots = plan.slots.filter((s) => slotIds.includes(s.slotId) && (s.kind === "choice" || (s.kind === "credits" && s.courseIds.length > 1)))
  const ids = [...new Set(slots.flatMap((s) => s.courseIds))].filter((id) => id !== courseId && !taken.has(id) && catalog.courses[id])
  const limit = slots.some((s) => s.kind === "choice") ? CHOICE_OPTIONS : POOL_OPTIONS
  const offered = (id: string) => catalog.schedule.offeredTerms[id]?.length ?? 0
  return ids
    .sort((a, b) => offered(b) - offered(a) || a.localeCompare(b))
    .slice(0, limit)
    .sort()
    .map((id) => ({ courseCode: code(id), title: catalog.courses[id]?.name ?? null }))
}

function checksOf(plan: Plan, check: PlanCheck | null, standing: Set<string>): PlanCheckItem[] {
  const items: PlanCheckItem[] = []
  const seen = new Set<string>()
  const add = (i: PlanCheckItem) => {
    if (seen.has(i.message)) return
    seen.add(i.message)
    items.push(i)
  }
  for (const b of plan.blockers) add({ code: standing.has(b.message) ? "tracking_missed" : b.code, severity: "error", message: b.message, term: null, courseCodes: (b.courseIds ?? []).map(code) })
  for (const i of check?.issues ?? [])
    // Every course in an unpublished term gets this; the assumptions say it once.
    if (i.code !== "offering_unconfirmed")
      add({ code: i.code, severity: i.severity, message: i.message, term: i.term ? termName(i.term) : null, courseCodes: (i.courseIds ?? []).map(code) })
  const hours = new Map<string, number>()
  for (const t of plan.terms) for (const c of t.courses) if (c.why === "placeholder") hours.set(c.label, (hours.get(c.label) ?? 0) + c.credits)
  for (const [label, credits] of hours) add({ code: "placeholder", severity: "info", message: `${credits} credits: ${label}`, term: null, courseCodes: [] })
  for (const a of plan.assumptions) add({ code: a.code, severity: "info", message: a.message, term: null, courseCodes: [] })
  return items
}

const unique = (list: string[]) => [...new Set(list)]
const code = (id: string) => toDisplayCode(id).replace(" ", "")

export function toPlanView(plan: Plan, check: PlanCheck | null, catalog: Catalog, context: PlanContext): PlanView {
  return buildView(plan, check, catalog, context)
}

function buildView(plan: Plan, check: PlanCheck | null, catalog: Catalog, context: PlanContext): PlanView {
  const slotLabel = new Map(plan.slots.map((s) => [s.slotId, s.label]))
  const programId = plan.programIds[0]
  const unlocks = unlockCounts(plan, catalog)
  const blocked = blockedCourses(plan, catalog, context)
  const planned = new Set(plan.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseId ? [c.courseId] : []))))
  const taken = new Set([...planned, ...context.held])
  const room = plan.terms
    .filter((t) => t.term.season !== "summer" && !t.locked)
    .reduce((n, t) => n + Math.max(0, context.load - t.credits), 0)
  return {
    status: plan.status,
    program: { id: programId, name: catalog.programs[programId]?.name ?? programId },
    targetTerm: termName(plan.targetTerm),
    terms: plan.terms.map((t) => ({
      term: termName(t.term),
      credits: t.credits,
      creditCap: t.creditCap,
      summer: t.term.season === "summer",
      code: null,
      courses: t.courses.map((planned) => {
        const registered = !!planned.courseId && !!context.registered?.has(planned.courseId)
        const forHours = (planned.courseId && context.chosenFor?.get(planned.courseId)) || null
        const ours = registered || (!!planned.courseId && !!context.pinned?.has(planned.courseId))
        const c = ours ? { ...planned, locked: false, why: (planned.slotIds.length ? "requirement" : "prerequisite") as PlannedCourse["why"] } : planned
        return {
          courseCode: c.courseId ? code(c.courseId) : null,
          label: c.label,
          title: c.courseId ? (catalog.courses[c.courseId]?.name ?? null) : null,
          credits: c.credits,
          why: c.why,
          fills: unique(c.slotIds.map((id) => slotLabel.get(id)).filter((l): l is string => !!l)),
          locked: c.locked,
          offering: c.offering,
          deadline: c.deadline ? termName(c.deadline) : null,
          // "Might not be offered" is true of every future term; the plan's assumptions say it once.
          notes: unique(c.notes.filter((n) => n.code !== "offering_unconfirmed").map((n) => n.message)),
          unlocks: c.courseId ? (unlocks.get(c.courseId) ?? 0) : 0,
          options: c.courseId ? swapOptions(plan, catalog, c.courseId, c.slotIds, taken) : [],
          takeWith: c.courseId
            ? [...new Set(leaves(catalog.courses[c.courseId]?.corequisite?.tree))].filter((id) => id !== c.courseId && t.courses.some((x) => x.courseId === id)).map(code)
            : [],
          removable: !!c.courseId,
          blockedBy: c.courseId ? [...(blocked.get(c.courseId) ?? [])].map(code) : [],
          requirement: (forHours && groupName(catalog, forHours)) ?? requirementOf(plan, catalog, c) ?? (registered ? "Elective" : null),
          registered,
          hoursFor: c.why === "placeholder" ? (c.slotIds[0]?.split("#")[0] ?? null) : forHours,
          details: null,
        }
      }),
    })),
    blockers: unique(plan.blockers.map((b) => b.message)),
    unplaced: [
      ...plan.unplacedCourses.map((u) => ({ label: u.label, reasons: u.reasons.map((r) => r.message) })),
      ...plan.unplacedSlots
        .filter((s) => !plan.unplacedCourses.some((u) => u.slotIds.includes(s.slotId)))
        .map((s) => ({ label: s.label, reasons: [] })),
    ],
    assumptions: unique(plan.assumptions.map((a) => a.message)),
    issues: (check?.issues ?? []).map((i) => ({ severity: i.severity, message: i.message, term: i.term ? termName(i.term) : null })),
    notIncluded: NOT_INCLUDED,
    credits: { ...plan.totals, uf: ufCredits(context.history ?? [], plan.totals.planned) },
    targetMode: context.mode,
    load: context.load,
    earliestTerm: context.earliest ? termName(context.earliest) : null,
    suggestions: context.suggestions && {
      earliestTerm: context.suggestions.earliestTerm ? termName(context.suggestions.earliestTerm) : null,
      loadForTarget: context.suggestions.loadForTarget,
      summer: context.suggestions.summer,
    },
    room,
    checks: [
      ...(context.heldNotes ?? []).map((message): PlanCheckItem => ({ code: "placeholder_filled", severity: "info", message, term: null, courseCodes: [] })),
      ...checksOf(plan, check, new Set(context.standing ?? [])),
    ],
    shared: context.shared ?? null,
    history: context.history ?? [],
    adds: [],
    programs: [],
    earlier: context.earlier ?? null,
    breakdown: { programs: [], genEd: [], tracking: [], removedElsewhere: [] },
  }
}

const STATUS = { satisfied: "met", in_progress: "in_progress", not_satisfied: "not_met", unknown: "unknown" } as const

export function outlook(p: ProgramSummary): ProgramOutlook {
  return {
    programId: p.programId,
    name: p.name,
    status: STATUS[p.overallStatus],
    completedCredits: p.completedCredits,
    inProgressCredits: p.inProgressCredits,
    remainingCredits: p.remainingCredits,
    requirements: { met: p.requirements.satisfied, inProgress: p.requirements.in_progress, notMet: p.requirements.not_satisfied, unknown: p.requirements.unknown },
  }
}
