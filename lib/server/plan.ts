import "server-only"
import { createHash } from "node:crypto"
import { db } from "@/lib/server/db"
import { timed, timedSync } from "@/lib/server/timing"
import { getEngine } from "@/lib/server/engine"
import { studentRecord } from "@/lib/server/academic"
import { dbError } from "@/lib/server/route"
import { fail } from "@/lib/server/responses"
import { parseTermName, toPlanView } from "@/lib/server/plan-view"
import { listDetails } from "@/lib/server/class-details"
import { openTerms } from "@/lib/server/schedules"
import { planBreakdown } from "@/lib/server/plan-breakdown"
import { createBalancer, firstPlanTerm, following, type Shape } from "@/lib/server/plan-balance"
import { createCache } from "@/lib/server/rate-limit"
import { termName } from "@/lib/server/audit-view"
import { allTermsBetween, codeOfTerm } from "@/lib/terms"
import { DEFAULT_CREDIT_CAP, MAX_CREDIT_CAP, MAX_HOLD, MIN_CREDIT_CAP, regularTerms, termIndex, validatePlanRequest } from "@/lib/plan"
import { hasErrors } from "@/lib/forms"
import { compareTerms, nextRegularTerm, toCourseId, type Term } from "@/lib/engines/schemas/common"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { Plan, PlanDraft } from "@/lib/engines/schemas/plan"
import { draftOf } from "@/lib/engines/validate"
import type { Catalog, RequisiteNode } from "@/lib/engines/schemas/catalog"
import { CourseHistory } from "@/lib/engines/history"
import type { PlanHistoryTerm, PlanMoveOption, PlanRequest, PlanResponse, PlanSwapOption, PlanView } from "@/lib/api/types"
import type { LeftOut } from "@/lib/server/academic-record"

/* A saved plan is the student's choices (load, graduation, summers, locks, swaps) plus the courses they produced. */

/** A validated request, or the 400 to send. */
export function readRequest(body: unknown): { request: PlanRequest } | { response: Response } {
  const b = (body ?? {}) as Partial<PlanRequest>
  const errors = validatePlanRequest(b)
  if (hasErrors(errors)) return { response: fail("VALIDATION_ERROR", "Check your plan choices.", errors) }
  return {
    request: {
      targetTerm: b.targetTerm!,
      targetMode: b.targetMode ?? "chosen",
      creditCap: b.creditCap!,
      summer: b.summer!,
      locks: b.locks!.map((l) => ({ courseCode: l.courseCode, term: l.term, ...(l.forHours && { forHours: l.forHours }) })),
      prefer: [...new Set(b.prefer ?? [])],
      // Plans saved before removing left a gap sent `avoid`.
      removed: [...new Set(b.removed ?? (b as { avoid?: string[] }).avoid ?? [])],
      programs: [...new Set(b.programs ?? [])],
      ...(b.programIds && { programIds: [...b.programIds] }),
      ...(b.summerTerms && { summerTerms: [...new Set(b.summerTerms)] }),
      ...(Array.isArray(b.hold) && { hold: readHold(b.hold) }),
    },
  }
}

const COURSE = /^[A-Z]{3}\d{4}[A-Z]?$/
const TERM_NAME = /^(Spring|Summer|Fall) \d{4}$/

/** Held classes are a convenience, not a choice: anything malformed is dropped rather than refusing the save. */
function readHold(hold: unknown[]): NonNullable<PlanRequest["hold"]> {
  const seen = new Set<string>()
  const out: NonNullable<PlanRequest["hold"]> = []
  for (const h of hold.slice(0, MAX_HOLD)) {
    const { courseCode, term } = (h ?? {}) as { courseCode?: unknown; term?: unknown }
    if (typeof courseCode !== "string" || typeof term !== "string" || !COURSE.test(courseCode) || !TERM_NAME.test(term) || seen.has(courseCode)) continue
    seen.add(courseCode)
    out.push({ courseCode, term })
  }
  return out
}

/** The held classes that still apply: real courses, in a term the plan covers, not removed or placed by the student. */
function holdFor(record: AcademicRecord, request: PlanRequest): NonNullable<PlanRequest["hold"]> {
  const { catalog } = getEngine()
  const now = termIndex(termName(record.currentTerm))
  const chosen = (request.targetMode ?? "chosen") === "chosen"
  const placed = new Set([...request.locks.map((l) => l.courseCode), ...(request.removed ?? [])])
  return (request.hold ?? []).filter(
    (h) => catalog.courses[h.courseCode.toLowerCase()] && !placed.has(h.courseCode) && termIndex(h.term) > now && (!chosen || termIndex(h.term) <= termIndex(request.targetTerm))
  )
}

const held = (record: AcademicRecord) => new Set([...record.attempts.map((a) => a.courseId), ...record.examCredits.flatMap((e) => e.courseIds)])

export const shapeOf = (request: PlanRequest, programIds?: string[]): Shape => ({
  load: request.creditCap,
  summer: request.summer,
  ...(request.summerTerms && { summerTerms: request.summerTerms }),
  locks: [...request.locks, ...(request.hold ?? [])].map((l) => ({ course: l.courseCode, term: parseTermName(l.term) })),
  prefer: request.prefer ?? [],
  ...(programIds && { programIds }),
})

function checkRequest(record: AcademicRecord, request: PlanRequest): Response | null {
  const engine = getEngine()
  const first = termName(nextRegularTerm(record.currentTerm))
  if (termIndex(request.targetTerm) < termIndex(first))
    return fail("VALIDATION_ERROR", "Check your plan choices.", { targetTerm: [`Choose ${first} or later.`] })
  const unknown = [...request.locks.map((l) => l.courseCode), ...(request.prefer ?? []), ...(request.removed ?? [])].filter((c) => !engine.catalog.courses[c.toLowerCase()])
  if (unknown.length) return fail("VALIDATION_ERROR", "Check your plan choices.", { locks: [`Not in the catalog: ${unknown.join(", ")}.`] })
  if ((request.programIds ?? []).some((id) => !Object.hasOwn(engine.catalog.programs, id)))
    return fail("VALIDATION_ERROR", "Check your plan choices.", { programIds: ["One of the programs isn't in the catalog."] })
  const added = request.programIds ? [] : (request.programs ?? [])
  if (added.some((id) => !Object.hasOwn(engine.catalog.programs, id)))
    return fail("VALIDATION_ERROR", "Check your plan choices.", { programs: ["One of the added programs isn't in the catalog."] })
  if (added.some((id) => record.programs.some((p) => p.programId === id)))
    return fail("VALIDATION_ERROR", "Check your plan choices.", { programs: ["That program is already yours."] })
  const chosen = request.targetMode === "chosen"
  const early = request.locks.filter((l) => termIndex(l.term) <= termIndex(termName(record.currentTerm)) || (chosen && termIndex(l.term) > termIndex(request.targetTerm)))
  if (early.length)
    return fail("VALIDATION_ERROR", "Check your plan choices.", {
      locks: [chosen ? `Pinned terms must be after ${termName(record.currentTerm)} and no later than ${request.targetTerm}.` : `Pinned terms must be after ${termName(record.currentTerm)}.`],
    })
  return null
}

/**
 * Courses a student arranges with a sponsor (individual study, research,
 * practical work, co-op, internships, study abroad) or that carry no credit.
 * They can fill an elective pool, but a plan shouldn't choose them for anyone.
 */
const ARRANGED = /individual study|independent (study|research)|directed independent|undergraduate research|practical work|co-?op work|internship|overseas stud|study abroad/i
export const isArranged = (catalog: Catalog, id: string) => {
  const c = catalog.courses[id]
  return !!c && (c.creditsMin === 0 || ARRANGED.test(c.name))
}

/** Offered only in summers (UF term codes ending in 5): a plan that fills its summers first can't fit it, so it's a last resort. */
export const summerOnly = (catalog: Catalog, id: string) => {
  const offered = catalog.schedule.offeredTerms[id] ?? []
  return offered.length > 0 && offered.every((code) => code.endsWith("5"))
}

const leavesOf = (node: RequisiteNode | null | undefined): string[] =>
  !node ? [] : node.type === "and" || node.type === "or" ? node.items.flatMap(leavesOf) : node.type === "course" ? [node.course_id] : []

/**
 * For each requirement whose list includes arranged or summer-only courses,
 * every regular option first, so the planner only falls back on one of those
 * when nothing else fills it (FRE 1180, summers only, would otherwise make 8
 * credits of foreign language exactly with FRE 1130). Regular options are ordered the way the planner would roughly
 * rank them: fewest prerequisites still to take, then most often offered.
 */
/** A check nobody can verify ahead of time: permission, placement, "or equivalent", text the data can't read. */
const GATE = 2

/**
 * What a prerequisite still asks of this student: "and" adds up, "or" takes the
 * cheapest way, a course not yet held is 1, and a gate no plan can satisfy on
 * its own is GATE. Standing, program, GPA and credit rules are met over time.
 */
function costOf(node: RequisiteNode | null | undefined, has: Set<string>): number {
  if (!node) return 0
  if (node.type === "and") return node.items.reduce((n, item) => n + costOf(item, has), 0)
  if (node.type === "or") return Math.min(...node.items.map((item) => costOf(item, has)))
  if (node.type === "course") return has.has(node.course_id) ? 0 : 1
  if (node.type === "credits" || node.type === "standing" || node.type === "program" || node.type === "gpa") return 0
  return GATE
}

export function regularFirst(record: AcademicRecord, catalog: Catalog, programIds: string[]): string[] {
  const has = held(record)
  // Never in a published schedule: a plan can't count on it, so it's a last resort like summer-only courses.
  const neverOffered = (id: string) => !(catalog.schedule.offeredTerms[id]?.length)
  const last = (id: string) => isArranged(catalog, id) || summerOnly(catalog, id) || neverOffered(id)
  const missing = (id: string) => costOf(catalog.courses[id]?.prerequisite?.tree, has)
  const offered = (id: string) => catalog.schedule.offeredTerms[id]?.length ?? 0
  const out: string[] = []
  for (const pid of programIds)
    for (const g of catalog.programs[pid]?.requirements ?? []) {
      const pool = g.logic.from ?? []
      if (!pool.some(last)) continue
      out.push(
        ...pool
          .filter((id) => catalog.courses[id] && !last(id) && !has.has(id))
          .sort((a, b) => missing(a) - missing(b) || offered(b) - offered(a) || a.localeCompare(b))
      )
    }
  return [...new Set(out)]
}

const slotProgram = (slotId: string) => slotId.split("/")[0]
const formatCode = (code: string) => code.replace(/^([A-Z]{3})(\d)/, "$1 $2")
const slotGroup = (catalog: Catalog, slotId: string) => {
  const [programId, rest] = slotId.split("/")
  return catalog.programs[programId]?.requirements.find((g) => g.key === rest.split("#")[0])
}

/**
 * Hours a program describes in words that a second program's courses can
 * fill, as its catalog page says: CS's interdisciplinary electives are
 * "courses toward a formal minor", or "a 3000+ concentration outside CISE,
 * prearranged with a CISE advisor". The second program's own courses (those
 * filling nothing in the first) count toward those hours, so a minor isn't
 * planned on top of them.
 */
export function sharedHours(record: AcademicRecord, plan: Plan, catalog: Catalog): PlanView["shared"] & { slotIds: string[] } | null {
  const [primary, ...others] = record.programs.map((p) => p.programId)
  if (!others.length) return null
  const kinds = new Set(others.map((id) => catalog.programs[id]?.kind))
  const hours = [
    ...plan.terms.flatMap((t) => t.courses.filter((c) => c.why === "placeholder")),
    ...plan.unplacedCourses.filter((u) => u.courseId === null),
  ].filter((h) => h.slotIds.some((id) => slotProgram(id) === primary))
  for (const h of hours) {
    const group = slotGroup(catalog, h.slotIds[0])
    const words = (group?.logic.placeholders ?? []).join(" ")
    if (!group || !/formal minor/i.test(words)) continue
    const byMinor = kinds.has("minor")
    // A second major only counts as the "concentration" route, at 3000 level and up, with an advisor's approval.
    if (!byMinor && !(kinds.has("major") && /concentration/i.test(words))) continue
    const own = [...plan.terms.flatMap((t) => t.courses), ...plan.unplacedCourses].filter(
      (c) => c.courseId && c.slotIds.length > 0 && c.slotIds.every((id) => others.includes(slotProgram(id))) && (byMinor || Number(c.courseId[3]) >= 3)
    )
    const slotIds = [...new Set(hours.filter((x) => slotGroup(catalog, x.slotIds[0])?.key === group.key).flatMap((x) => x.slotIds))]
    const available = hours.filter((x) => slotIds.includes(x.slotIds[0])).reduce((n, x) => n + x.credits, 0)
    const credits = Math.min(available, own.reduce((n, c) => n + c.credits, 0))
    if (credits <= 0) return null
    return { credits, requirement: group.name, needsApproval: !byMinor, slotIds }
  }
  return null
}

/** Senior projects, senior design (IPPD), capstones and senior theses: the last thing a student takes. */
const CAPSTONE = /senior (project|design|capstone|thesis|seminar)|capstone|integrated product and process design/i
export const isCapstone = (catalog: Catalog, id: string) => CAPSTONE.test(catalog.courses[id]?.name ?? "")

type Balancer = ReturnType<typeof createBalancer>

/**
 * The planner puts each course in the earliest term it fits, which puts a
 * senior project a year early. Pin each one the student didn't place as late
 * as it goes without moving graduation, the later part of a sequence first
 * (IPPD 2, then IPPD 1 before it).
 */
function latePins(balancer: Balancer, shape: Shape, plan: Plan, catalog: Catalog): Shape["locks"] {
  if (plan.status !== "feasible") return []
  const mine = new Set(shape.locks.map((l) => toCourseId(l.course)))
  const regular = plan.terms.filter((t) => t.term.season !== "summer").map((t) => t.term)
  const found = plan.terms
    .flatMap((t) => t.courses.filter((c) => c.courseId && !mine.has(c.courseId) && isCapstone(catalog, c.courseId)).map((c) => ({ id: c.courseId!, term: t.term })))
    .sort((a, b) => compareTerms(b.term, a.term))
  const pins: Shape["locks"] = []
  // The end of the student's actual coursework, not a later graduation term they picked with empty terms before it.
  const busy = (t: Plan["terms"][number]) => t.courses.some((c) => !c.courseId || !isCapstone(catalog, c.courseId))
  const lastBusy = regular.reduce((last, term, i) => (busy(plan.terms.find((t) => compareTerms(t.term, term) === 0)!) ? i : last), 0)
  let limit = lastBusy
  for (const f of found) {
    let at = -1
    for (let i = limit; i >= 0 && compareTerms(regular[i], f.term) > 0; i--) {
      const trial = balancer.plan({ ...shape, locks: [...shape.locks, ...pins, { course: f.id, term: regular[i] }] }, "chosen", plan.targetTerm, { smooth: false })
      if (trial.plan.status === "feasible") {
        pins.push({ course: f.id, term: regular[i] })
        at = i
        break
      }
    }
    // An earlier part of a sequence can't go after this one; the same term is checked by the planner.
    limit = at >= 0 ? at : regular.findIndex((t) => compareTerms(t, f.term) === 0)
  }
  return pins
}

/**
 * A lab's corequisite is often "PHY 2049 or the equivalent"; the planner can't
 * decide "the equivalent", so it may put the lab terms before its lecture. Pin
 * any course whose corequisite is planned later into that course's term.
 */
/**
 * A course planned before its corequisite (a lab before its lecture): pin it
 * to the lecture's term, or with `earlier`, pin the lecture back to its term.
 */
function corequisitePins(shape: Shape, plan: Plan, catalog: Catalog, earlier = false): Shape["locks"] {
  const mine = new Set(shape.locks.map((l) => toCourseId(l.course)))
  const where = new Map(plan.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseId ? [[c.courseId, t.term] as const] : []))))
  const pins: Shape["locks"] = []
  for (const [id, term] of where) {
    // A lab the student pinned stays put; only its lecture can move back to it.
    if (mine.has(id) && !earlier) continue
    const partners = leavesOf(catalog.courses[id]?.corequisite?.tree).filter((p) => where.has(p))
    const late = partners.filter((p) => compareTerms(where.get(p)!, term) > 0)
    if (!late.length) continue
    if (earlier) pins.push(...late.filter((p) => !mine.has(p)).map((p) => ({ course: p, term })))
    else pins.push({ course: id, term: late.map((p) => where.get(p)!).sort(compareTerms).at(-1)! })
  }
  return pins
}

/**
 * Everything that shapes a plan, in one place so the page and the Move
 * previews agree: the student's swaps, regular courses ahead of arranged or
 * removed ones, a minor's courses as interdisciplinary electives, and senior
 * projects at the end.
 */
type PlanInputs = { programIds?: string[]; leftOut?: LeftOut[]; early?: Record<string, string> }

/**
 * Credits described in words that a course the student already took fills,
 * when the words name its kind: "Writing or public speaking course, as
 * approved by department" and a finished SPC (speaking) or 2000+ ENC (writing)
 * course no requirement list already uses. The department still approves it,
 * so the plan says so.
 */
export function heldHours(record: AcademicRecord, plan: Plan, catalog: Catalog): { group: string; credits: number; courseCode: string; requirement: string }[] {
  const primary = record.programs[0]?.programId
  const listed = new Set((catalog.programs[primary]?.requirements ?? []).flatMap((g) => [...g.eligibleCourseIds, ...(g.logic.from ?? [])]))
  const passed = record.attempts.filter((a) => a.status === "completed" && a.grade && !["W", "E", "F", "U", "I", "NG", "WF"].includes(a.grade) && !listed.has(a.courseId))
  const used = new Set<string>()
  const out: { group: string; credits: number; courseCode: string; requirement: string }[] = []
  const hours = [...plan.terms.flatMap((t) => t.courses.filter((c) => c.why === "placeholder")), ...plan.unplacedCourses.filter((u) => u.courseId === null)]
  for (const h of hours) {
    const group = slotGroup(catalog, h.slotIds[0])
    if (!group || slotProgram(h.slotIds[0]) !== primary) continue
    const words = (group.logic.placeholders ?? []).join(" ")
    const fits = (id: string) => (/public speaking/i.test(words) && id.startsWith("spc")) || (/writing/i.test(words) && id.startsWith("enc") && Number(id[3]) >= 2)
    const match = passed.find((a) => !used.has(a.courseId) && fits(a.courseId))
    if (!match) continue
    used.add(match.courseId)
    out.push({ group: h.slotIds[0].split("#")[0], credits: Math.min(h.credits, match.credits), courseCode: match.courseId.toUpperCase(), requirement: (group.logic.placeholders ?? [group.name])[0] })
  }
  return out
}

/** Courses the student is already registered for in a later term: fixed in their term. */
function registeredLocks(leftOut: LeftOut[] = [], catalog: Catalog): Shape["locks"] {
  return leftOut
    .filter((l) => l.term && l.reason.startsWith("Registered for") && catalog.courses[toCourseId(l.courseCode)])
    .map((l) => ({ course: toCourseId(l.courseCode), term: parseTermName(l.term!) }))
}

function computePlan(record: AcademicRecord, request: PlanRequest, balancer: Balancer, { programIds, leftOut, smooth = true }: PlanInputs & { smooth?: boolean } = {}) {
  const { catalog } = getEngine()
  const mode = request.targetMode ?? "chosen"
  const target = parseTermName(request.targetTerm)
  const programs = programIds ?? record.programs.map((p) => p.programId)
  const own = shapeOf(request, programIds)
  const mine = new Set(own.locks.map((l) => toCourseId(l.course)))
  // A registration the student took out of this plan isn't pinned; their saved courses keep it.
  const dropped = new Set((request.removed ?? []).map(toCourseId))
  const registered = registeredLocks(leftOut, catalog).filter((l) => !mine.has(l.course) && !dropped.has(l.course))
  const base = { ...own, locks: [...own.locks, ...registered] }
  const prefer = [...base.prefer, ...regularFirst(record, catalog, programs)]
  // Courses the student chose for credits described in words take those credits' place.
  const chosen = request.locks
    .filter((l) => l.forHours)
    .map((l) => ({ group: l.forHours!, credits: catalog.courses[toCourseId(l.courseCode)]?.creditsMin ?? 3 }))
  let shape: Shape = { ...base, prefer: [...new Set(prefer)], ...(chosen.length && { covered: chosen }) }
  let result = balancer.plan(shape, mode, target, { smooth })
  // A minor's courses can be the major's interdisciplinary electives: plan again without those hours.
  const shared = sharedHours(record, result.plan, catalog)
  if (shared) {
    const groups = [...new Set(shared.slotIds.map((id) => id.split("#")[0]))]
    shape = { ...shape, covered: [...(shape.covered ?? []), ...groups.map((group) => ({ group, credits: shared.credits }))] }
    result = balancer.plan(shape, mode, target, { smooth })
  }
  // A course already taken that the words describe (public speaking) fills those credits.
  const held = heldHours(record, result.plan, catalog)
  if (held.length) {
    shape = { ...shape, covered: [...(shape.covered ?? []), ...held.map((h) => ({ group: h.group, credits: h.credits }))] }
    result = balancer.plan(shape, mode, target, { smooth })
  }
  // Keep each lab with its lecture: move the lab later, or failing that, the lecture earlier.
  let together: Shape["locks"] = []
  for (const pins of [corequisitePins(shape, result.plan, catalog), corequisitePins(shape, result.plan, catalog, true)]) {
    if (!pins.length) continue
    const kept = balancer.plan({ ...shape, locks: [...shape.locks, ...pins] }, "chosen", result.plan.targetTerm, { smooth })
    if (kept.plan.status !== "feasible") continue
    together = pins
    shape = { ...shape, locks: [...shape.locks, ...pins] }
    result = { ...kept, earliest: result.earliest, suggestions: null }
    break
  }
  let pins = [...together, ...latePins(balancer, shape, result.plan, catalog)]
  if (pins.length > together.length) {
    const lateLocks = pins.slice(together.length)
    const pinned = balancer.plan({ ...shape, locks: [...shape.locks, ...lateLocks] }, "chosen", result.plan.targetTerm, { smooth })
    if (pinned.plan.status === "feasible") {
      result = { ...pinned, earliest: result.earliest, suggestions: null }
      // Pinning the senior project can split a lab from its lecture again; join them once more.
      const after = { ...shape, locks: [...shape.locks, ...lateLocks] }
      for (const extra of [corequisitePins(after, result.plan, catalog), corequisitePins(after, result.plan, catalog, true)]) {
        if (!extra.length) continue
        const kept = balancer.plan({ ...after, locks: [...after.locks, ...extra] }, "chosen", result.plan.targetTerm, { smooth })
        if (kept.plan.status !== "feasible") continue
        result = { ...kept, earliest: result.earliest, suggestions: null }
        pins = [...pins, ...extra]
        break
      }
    }
  }
  return { result, shared, held, pinned: new Set(pins.map((p) => toCourseId(p.course))), registered: new Set(registered.map((l) => l.course)) }
}

/**
 * Terms from the first UF term through the current one, as the record has
 * them, and the credit from before (transfer, dual enrollment, exams), so the
 * plan reads from the student's first semester to graduation.
 */
function timeline(record: AcademicRecord, catalog: Catalog, early: Record<string, string> = {}): { history: PlanHistoryTerm[]; earlier: PlanView["earlier"] } {
  const first = record.firstTerm
  // UF posts AP, IB and transfer credit under the first UF term; it wasn't taken then, so it isn't counted there.
  const ufAttempts = record.attempts.filter((a) => a.source === "uf")
  const terms: Term[] = []
  for (let t = first; compareTerms(t, record.currentTerm) <= 0; t = following(t))
    if (t.season !== "summer" || ufAttempts.some((a) => a.term && compareTerms(a.term, t) === 0)) terms.push(t)
  const history = terms.map((t): PlanHistoryTerm => {
    const here = ufAttempts.filter((a) => a.term && compareTerms(a.term, t) === 0)
    return {
      term: termName(t),
      status: compareTerms(t, record.currentTerm) === 0 ? "now" : "done",
      credits: here.filter((a) => a.grade !== "W").reduce((n, a) => n + a.credits, 0),
      code: codeOfTerm(termName(t)),
      published: false,
      courses: here.map((a) => ({
        courseCode: a.courseId.toUpperCase(),
        title: catalog.courses[a.courseId]?.name ?? null,
        credits: a.credits,
        grade: a.grade ?? early[a.attemptId] ?? null,
        transfer: a.source !== "uf",
        details: null,
      })),
    }
  })
  // Credit from before the first UF term: transfer work that earned credit, and UF work dated before the history starts.
  const earned = (a: (typeof record.attempts)[number]) => a.status === "completed" && a.credits > 0 && !["W", "WF", "E", "F", "U", "I", "NG"].includes(a.grade ?? "")
  const before = record.attempts.filter((a) => earned(a) && (a.source !== "uf" || (a.term && compareTerms(a.term, first) < 0)))
  const credits = before.reduce((n, a) => n + a.credits, 0) + record.examCredits.reduce((n, e) => n + e.credits, 0)
  const courses = before.length + record.examCredits.length
  return { history, earlier: courses ? { credits, courses } : null }
}

/**
 * The plan with the courses the student removed taken out, leaving their
 * requirements short; nothing is planned in their place. A course the student
 * is registered for stays. Returns which requirement slots each one filled.
 */
export function withoutRemoved(plan: Plan, removed: string[], keep: Set<string> = new Set()): { plan: Plan; removedFrom: Map<string, string[]> } {
  const ids = new Set(removed.map(toCourseId).filter((id) => !keep.has(id)))
  const removedFrom = new Map<string, string[]>()
  if (!ids.size) return { plan, removedFrom }
  const terms = plan.terms.map((t) => {
    const courses = t.courses.filter((c) => {
      if (!c.courseId || !ids.has(c.courseId)) return true
      removedFrom.set(c.courseId, c.slotIds)
      return false
    })
    return { ...t, courses, credits: courses.reduce((n, c) => n + c.credits, 0) }
  })
  return { plan: { ...plan, terms, totals: { ...plan.totals, planned: terms.reduce((n, t) => n + t.credits, 0) } }, removedFrom }
}

/** The balanced plan for these choices. With programIds, plans those programs instead (a what-if). */
export function buildPlan(record: AcademicRecord, request: PlanRequest, inputs: PlanInputs = {}): { plan: Plan; view: PlanView } | { response: Response } {
  return timedSync("build", () => build(record, request, inputs))
}

function build(record: AcademicRecord, request: PlanRequest, inputs: PlanInputs): { plan: Plan; view: PlanView } | { response: Response } {
  const refused = checkRequest(record, request)
  if (refused) return { response: refused }
  const hold = holdFor(record, request)
  request = { ...request, hold }
  const engine = getEngine()
  // A plan that adds a second major or minor is built on a copy of the record with it declared.
  // A plan set up with its own programs uses those, even without the declared major.
  const declared = record.programs[0]?.programId
  const own = request.programIds?.filter((id) => engine.catalog.programs[id])
  const added = own ? own.filter((id) => id !== declared) : (request.programs ?? []).filter((id) => engine.catalog.programs[id])
  if (own?.length) record = { ...structuredClone(record), programs: own.map((programId) => ({ programId })), recordVersion: `${record.recordVersion}+plan` }
  else if (added.length)
    record = { ...structuredClone(record), programs: [...structuredClone(record.programs), ...added.map((programId) => ({ programId }))], recordVersion: `${record.recordVersion}+plan` }
  try {
    const computed = computePlan(record, request, createBalancer(engine, record), inputs)
    const { shared, held: takenFor, pinned, registered } = computed
    const { plan, removedFrom } = withoutRemoved(computed.result.plan, request.removed ?? [])
    const result = { ...computed.result, plan }
    const history = new CourseHistory(record, engine.catalog)
    const view = toPlanView(result.plan, engine.validatePlan(record, result.plan), engine.catalog, {
      removed: new Set((request.removed ?? []).map(toCourseId)),
      vouched: (id) => !!history.implied(id),
      mode: request.targetMode ?? "chosen",
      load: request.creditCap,
      earliest: result.earliest,
      suggestions: result.suggestions,
      held: held(record),
      standing: result.standing,
      shared: shared && { credits: shared.credits, requirement: shared.requirement, needsApproval: shared.needsApproval },
      // Held classes are where the plan already had them: show them as the planner's, not the student's.
      pinned: new Set([...pinned, ...hold.map((h) => toCourseId(h.courseCode))]),
      registered,
      heldNotes: takenFor.map((h) => `${formatCode(h.courseCode)} counts as your "${h.requirement}". Confirm it with your department.`),
      chosenFor: new Map(request.locks.filter((l) => l.forHours).map((l) => [toCourseId(l.courseCode), l.forHours!])),
      ...timeline(record, engine.catalog, inputs.early),
    })
    view.adds = added.map((id) => ({ id, name: engine.catalog.programs[id].name.split(" — ")[0], kind: engine.catalog.programs[id].kind }))
    view.programs = record.programs.map(({ programId: id }) => ({
      id,
      name: engine.catalog.programs[id]?.name ?? id,
      kind: engine.catalog.programs[id]?.kind ?? "major",
      declared: id === declared,
    }))
    view.breakdown = planBreakdown({
      plan: result.plan,
      view,
      audit: engine.audit(record),
      tracking: engine.tracking(record),
      catalog: engine.catalog,
      removedFrom,
      removed: (request.removed ?? []).map(toCourseId),
    })
    return { plan: result.plan, view }
  } catch {
    return { response: fail("SERVER", "We couldn't build a plan from these choices.") }
  }
}

const termOf = (view: PlanView) => new Map(view.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode ? [[c.courseCode, t.term] as const] : []))))

/**
 * The validator's messages for one move or swap, shortened: the moved courses'
 * own prerequisites first, then the rest, then what depends on them. With one
 * course moving its prerequisites are "Its"; in a swap each is named.
 */
function moveIssues(messages: string[], ids: string[]): string[] {
  const own = new Map<string, { name: string; needs: string[] }>()
  const later = new Set<string>()
  const rest: string[] = []
  for (const message of messages) {
    const requisite = /^(.+?) in \w+ \d{4}: Prerequisite not met: (.*?)\.?$/.exec(message)
    if (requisite) {
      const id = requisite[1].replace(/\s+/g, "").toLowerCase()
      if (ids.includes(id)) {
        const entry = own.get(id) ?? { name: requisite[1], needs: [] }
        entry.needs.push(...requisite[2].replace(/ \(min [A-Z][+-]?\)/g, "").split("; "))
        own.set(id, entry)
      } else later.add(requisite[1])
      continue
    }
    const cap = /has (\d+) credits, over the (\d+)-credit cap/.exec(message)
    rest.push(cap ? `${cap[1]} credits there, over your ${cap[2]}-credit limit.` : message)
  }
  const list = (needs: string[]) => {
    const unique = [...new Set(needs)]
    return `${unique.slice(0, 3).join(", ")}${unique.length > 3 ? ` and ${unique.length - 3} more` : ""}`
  }
  return [
    ...[...own.values()].map((o) => `${ids.length === 1 ? "Its" : `${o.name}'s`} prerequisites won't be done by then: ${list(o.needs)}.`),
    ...[...new Set(rest)],
    ...(later.size ? [`${later.size} later ${later.size === 1 ? "course needs" : "courses need"} ${ids.length === 1 ? "it" : "them"} first and would move later.`] : []),
  ]
}

/** Courses taken alongside this one: its corequisites, and the courses (a lab) that name it as theirs. */
function takenWith(catalog: Catalog, id: string, others: string[]) {
  const names = (a: string, b: string) => leavesOf(catalog.courses[a]?.corequisite?.tree).includes(b)
  return others.filter((other) => other !== id && (names(id, other) || names(other, id)))
}

/**
 * Where one course could go, for move mode: each term it could join, and each
 * planned class it could trade places with (every summer within the plan is a
 * term it could join, used or not). Each is checked by changing the
 * plan as it stands and validating that draft once, not by planning again, so
 * this is quick. Everything can be chosen; a choice that would break something
 * lists what. `locks` is exactly what to pin for it: labs travel with their class.
 */
export function moveOptions(record: AcademicRecord, request: PlanRequest, courseCode: string, leftOut: LeftOut[] = []): { options: PlanMoveOption[]; swaps: PlanSwapOption[] } | { response: Response } {
  const now = buildPlan(record, request, { leftOut })
  if ("response" in now) return now
  const engine = getEngine()
  const before = termOf(now.view)
  const from = before.get(courseCode)
  if (!from) return { response: fail("VALIDATION_ERROR", `${courseCode} isn't in your plan.`) }
  const planned = now.view.terms.map((t) => t.term)
  // Every summer from the first plannable term on, even one the plan doesn't use: moving a class there adds that summer.
  const first = termName(firstPlanTerm(record.currentTerm))
  const terms = planned.length ? allTermsBetween(first, planned[planned.length - 1]).filter((t) => planned.includes(t) || t.startsWith("Summer")) : planned
  const id = courseCode.toLowerCase()
  const draft = draftOf(now.plan)
  const check = (d: PlanDraft) => timedSync("validate", () => engine.validatePlan(record, { ...d, creditCap: request.creditCap }))
  // A course's own notes name its term, so compare them without it: the same note in a new term isn't new.
  const plain = (message: string) => message.replace(/ in (Spring|Summer|Fall) \d{4}: /, ": ")
  // Errors, and an offering that can't be confirmed there; only errors block the move.
  // Notes about rules the engine can't read yet are on the course wherever it goes.
  const found = (d: PlanDraft) => check(d).issues.filter((i) => i.severity === "error" || i.code === "offering_unconfirmed" || /credit cap/.test(i.message))
  const had = new Set(found(draft).map((i) => plain(i.message)))
  const codesIn = (term: string) => [...before].flatMap(([c, t]) => (t === term ? [c.toLowerCase()] : []))
  // A course and the ones taken with it in its own term move together.
  const group = (course: string, term: string) => [course, ...takenWith(engine.catalog, course, codesIn(term))]
  const mine = group(id, from)

  /** The plan with these courses in these terms, adding a term the plan doesn't have yet. */
  const moved = (to: Map<string, string>) => {
    const out = draft.terms.map((t) => ({ ...t, courses: t.courses.filter((c) => !to.has(c)) }))
    for (const [course, term] of to) {
      const target = parseTermName(term)
      let slot = out.find((t) => compareTerms(t.term, target) === 0)
      if (!slot) {
        const at = out.findIndex((t) => compareTerms(t.term, target) > 0)
        slot = { term: target, courses: [] }
        out.splice(at === -1 ? out.length : at, 0, slot)
      }
      slot.courses = [...slot.courses, course]
    }
    return { ...draft, terms: out }
  }
  const issuesOf = (to: Map<string, string>, ids: string[]) => {
    const added = found(moved(to)).filter((i) => !had.has(plain(i.message)))
    added.sort((a, b) => Number(b.severity === "error") - Number(a.severity === "error"))
    return { ok: added.every((i) => i.severity !== "error"), issues: moveIssues([...new Set(added.map((i) => i.message))], ids) }
  }
  const locksOf = (to: Map<string, string>) => [...to].map(([course, term]) => ({ courseCode: course.toUpperCase(), term }))

  const options = terms.map((term): PlanMoveOption => {
    if (term === from) return { term, current: true, ok: true, reason: null, graduation: now.view.targetTerm, delayed: 0, issues: [], locks: [] }
    const keeps = takenWith(engine.catalog, id, codesIn(term))
    const to = new Map([...mine, ...keeps].map((c) => [c, term]))
    const { ok, issues } = issuesOf(to, [id])
    return {
      term,
      current: false,
      ok,
      reason: issues[0] ?? null,
      graduation: null,
      delayed: 0,
      issues,
      locks: locksOf(to),
      ...(keeps.length && { keeps: keeps.map((c) => c.toUpperCase()) }),
    }
  })

  const swaps = [...before].flatMap(([code, term]): PlanSwapOption[] => {
    const other = code.toLowerCase()
    if (term === from || mine.includes(other)) return []
    const theirs = group(other, term)
    const to = new Map([...mine.map((c) => [c, term] as const), ...theirs.map((c) => [c, from] as const)])
    return [{ courseCode: code, term, ...issuesOf(to, [id, other]), locks: locksOf(to) }]
  })
  return { options, swaps }
}

type SavedRow = {
  id: string
  name: string
  is_primary: boolean
  extra_programs: string[]
  target_graduation: string
  max_credits: number
  summer: boolean
  target_mode: "earliest" | "chosen"
  prefer: string[]
  avoid: string[]
  program_ids: string[] | null
  summer_terms: string[] | null
  total_credits?: number | null
  record_version: number
  version: number
  updated_at: string
}
type CourseRow = { id: string; term: string; course_code: string; locked: boolean; reason: string | null }
/** A pinned course chosen for credits described in words saves which requirement in `reason`. */
const FILLS = "fills:"
export const MAX_PLANS = 5
const LEGACY_COLUMNS = "id, name, is_primary, extra_programs, target_graduation, max_credits, summer, target_mode, prefer, avoid, record_version, version, updated_at"
const SETUP_COLUMNS = LEGACY_COLUMNS.replace("avoid, ", "avoid, program_ids, summer_terms, ")
const PLAN_COLUMNS = SETUP_COLUMNS.replace("record_version", "total_credits, record_version")
/** Postgres "undefined_column": the database hasn't had migration 20261202090000_plan_programs_summers.sql yet. */
const NO_COLUMN = "42703"

/** One plan with its courses: the one asked for, else the main one, else the newest. */
async function savedPlan(userId: string, planId?: string) {
  const read = (columns: string) => db().from("plans").select(columns).eq("user_id", userId).order("created_at", { ascending: true })
  let all = await read(PLAN_COLUMNS)
  // Deploying before a migration must not take every plan read down: read the columns that exist.
  if (all.error?.code === NO_COLUMN && all.error.message.includes("total_credits")) all = await read(SETUP_COLUMNS)
  if (all.error?.code === NO_COLUMN) all = await read(LEGACY_COLUMNS)
  if (all.error) return { error: all.error }
  const rows = (all.data ?? []) as unknown as SavedRow[]
  const row = planId ? rows.find((r) => r.id === planId) : (rows.find((r) => r.is_primary) ?? rows.at(-1))
  if (planId && !row) return { missing: true as const }
  if (!row) return { saved: null, rows }
  const courses = await db().from("plan_courses").select("id, term, course_code, locked, reason").eq("user_id", userId).eq("plan_id", row.id)
  if (courses.error) return { error: courses.error }
  return { saved: { row, courses: (courses.data ?? []) as CourseRow[] }, rows }
}

function tabsOf(rows: SavedRow[]): PlanResponse["plans"] {
  const { catalog } = getEngine()
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    primary: r.is_primary,
    adds: (r.program_ids?.slice(1) ?? r.extra_programs ?? []).map((id) => catalog.programs[id]?.name.split(" — ")[0] ?? id),
    credits: r.total_credits ?? null,
  }))
}

const keysOf = (courses: { term: string; code: string }[]) => courses.map((c) => `${c.term}|${c.code}`).sort().join()
const planned = (view: PlanView) =>
  view.terms.flatMap((t) => t.courses.filter((c) => c.courseCode).map((c) => ({ term: t.term, code: c.courseCode!, locked: c.locked, why: c.why })))

async function expectedGraduation(userId: string, record: AcademicRecord) {
  const { data } = await db().from("profiles").select("expected_graduation").eq("user_id", userId).maybeSingle()
  const first = termName(nextRegularTerm(record.currentTerm))
  const wanted = (data as { expected_graduation?: string } | null)?.expected_graduation
  return wanted && termIndex(wanted) >= termIndex(first) ? wanted : first
}

/**
 * Gives terms with a published schedule their term code, and each class taken,
 * under way or planned there what the student entered about it. The plan still loads if this can't.
 */
async function attachClassDetails(userId: string, view: PlanView) {
  try {
    const [open, details] = await Promise.all([openTerms(), listDetails(userId)])
    for (const term of view.history) {
      term.published = open.some((o) => o.code === term.code)
      for (const course of term.courses) course.details = details.find((d) => d.term === term.code && d.courseCode === course.courseCode) ?? null
    }
    for (const term of view.terms) {
      term.code = open.find((o) => o.name === term.term)?.code ?? null
      if (!term.code) continue
      for (const course of term.courses) course.details = details.find((d) => d.term === term.code && d.courseCode === course.courseCode) ?? null
    }
  } catch {
    // Class details are extra; the plan itself is already built.
  }
}

type Student = { record: AcademicRecord; leftOut: LeftOut[]; early?: Record<string, string> }
type Built = { plan: Plan; view: PlanView }
/** A plan just saved, with what was built for it, so the response needn't build it again. */
export type Saved = { planId: string; student: Student; built: Built; request: PlanRequest }
type Loaded = {
  student: Student
  rows: SavedRow[]
  saved: { row: SavedRow; courses: CourseRow[]; request: PlanRequest } | null
  defaults: PlanRequest
  termOptions: string[]
  firstTerm: string
}

/** The student's record and one saved plan's choices, read back as a request. Builds nothing. */
async function loadSaved(userId: string, planId?: string, known?: Student): Promise<Loaded | { response: Response }> {
  const student = known ?? (await timed("record", () => studentRecord(userId)))
  if ("response" in student) return student
  const read = await timed("plan-read", () => savedPlan(userId, planId))
  if ("error" in read) return { response: dbError(read.error, "We couldn't load your plan.") }
  if ("missing" in read) return { response: fail("NOT_FOUND", "That plan doesn't exist anymore.") }
  const defaults: PlanRequest = {
    targetTerm: await expectedGraduation(userId, student.record),
    targetMode: "earliest",
    creditCap: DEFAULT_CREDIT_CAP,
    summer: false,
    locks: [],
    prefer: [],
    removed: [],
  }
  const termOptions = regularTerms(termName(nextRegularTerm(student.record.currentTerm)), 16)
  const firstTerm = termName(firstPlanTerm(student.record.currentTerm))
  if (!read.saved) return { student, rows: read.rows, saved: null, defaults, termOptions, firstTerm }

  const { row, courses } = read.saved
  // Locks for terms that have passed since saving no longer apply.
  const now = termIndex(termName(student.record.currentTerm))
  const locks = courses
    .filter((c) => c.locked && termIndex(c.term) > now)
    .map((c) => ({ courseCode: c.course_code, term: c.term, ...(c.reason?.startsWith(FILLS) && { forHours: c.reason.slice(FILLS.length) }) }))
  const first = termName(nextRegularTerm(student.record.currentTerm))
  const mode = row.target_mode ?? "chosen"
  const request: PlanRequest = {
    targetTerm: termIndex(row.target_graduation) >= termIndex(first) ? row.target_graduation : first,
    targetMode: mode,
    creditCap: Math.min(MAX_CREDIT_CAP, Math.max(MIN_CREDIT_CAP, row.max_credits)),
    summer: row.summer ?? courses.some((c) => c.term.startsWith("Summer")),
    locks: mode === "earliest" ? locks : locks.filter((l) => termIndex(l.term) <= termIndex(row.target_graduation)),
    prefer: row.prefer ?? [],
    removed: row.avoid ?? [],
    programs: row.extra_programs ?? [],
    ...(row.program_ids && { programIds: row.program_ids }),
    ...(row.summer_terms && { summerTerms: row.summer_terms }),
    // Everything else stays where it was saved until the student changes a setting or asks to fix the plan.
    hold: courses.filter((c) => !c.locked && termIndex(c.term) > now).map((c) => ({ courseCode: c.course_code, term: c.term })),
  }
  return { student, rows: read.rows, saved: { row, courses, request }, defaults, termOptions, firstTerm }
}

/**
 * Whether two requests build the same plan. "earliest" works its own term out,
 * so its saved term (the one it found) doesn't matter while the plan fits. The
 * held classes read back are where the plan put them, so they don't either.
 */
function sameChoices(a: PlanRequest, b: PlanRequest, feasible: boolean) {
  const key = (r: PlanRequest) =>
    JSON.stringify({
      term: (r.targetMode ?? "chosen") === "earliest" && feasible ? null : r.targetTerm,
      mode: r.targetMode ?? "chosen",
      cap: r.creditCap,
      summer: !!r.summer,
      locks: r.locks.map((l) => `${l.term}|${l.courseCode}|${l.forHours ?? ""}`).sort(),
      prefer: r.prefer ?? [],
      removed: [...(r.removed ?? [])].sort(),
      programs: r.programIds ? [] : (r.programs ?? []),
      ids: r.programIds ?? null,
      summers: r.summerTerms ?? null,
    })
  return key(a) === key(b)
}

/**
 * The plan to show: one saved plan built from its choices. `fresh` is a plan
 * just built from the same choices (by a save), so it isn't built again.
 */
// A saved plan rebuilt for the same record shows the same thing, so reloads within a minute skip the planner. Per server instance.
const builds = createCache<Built>(60_000, 100)

export async function planResponse(
  userId: string,
  planId?: string,
  fresh?: Omit<Saved, "planId">
): Promise<{ data: PlanResponse } | { response: Response }> {
  const loaded = await loadSaved(userId, planId, fresh?.student)
  if ("response" in loaded) return loaded
  const { student, saved, defaults, termOptions, firstTerm } = loaded
  if (!saved) return { data: { plans: [], saved: null, plan: null, defaults, termOptions, firstTerm } }

  const { row, courses, request } = saved
  const reuse = fresh && sameChoices(fresh.request, request, fresh.built.view.status === "feasible")
  // Everything the planner reads about the student, so a profile or coursework change can't be served an old build.
  const inputs = createHash("sha256").update(JSON.stringify([student.record, student.leftOut, student.early, request])).digest("base64url")
  const key = `${userId}|${row.id}|${row.version}|${inputs}`
  const built = reuse ? fresh.built : (builds.get(key) ?? buildPlan(student.record, request, { leftOut: student.leftOut, early: student.early }))
  if ("response" in built) return built
  builds.set(key, built)
  const current = planned(built.view)
  const shown = new Set(current.map((c) => `${c.term}|${c.code}`))
  // A saved lock the planner couldn't place is listed in the plan's blockers, not as a change.
  const savedCourses = courses.filter((c) => !c.locked || shown.has(`${c.term}|${c.course_code}`))
  const stale =
    String(row.record_version) !== student.record.recordVersion ||
    keysOf(savedCourses.map((c) => ({ term: c.term, code: c.course_code }))) !== keysOf(current)
  const view = structuredClone(built.view)
  await timed("details", () => attachClassDetails(userId, view))
  // Keep the tab's total in step with what the plan shows now.
  const total = built.view.credits.uf.total
  if (row.total_credits !== undefined && row.total_credits !== total) {
    const kept = await db().from("plans").update({ total_credits: total }).eq("user_id", userId).eq("id", row.id)
    if (!kept.error) row.total_credits = total
  }
  return {
    data: {
      plans: tabsOf(loaded.rows),
      saved: { id: row.id, name: row.name, version: row.version, savedAt: row.updated_at, request, stale },
      plan: view,
      defaults,
      termOptions,
      firstTerm,
    },
  }
}

const STALE = () => fail("STALE_WRITE", "Your plan was changed somewhere else. Reload to see the latest before saving.")

/**
 * Adds a course to the student's plan in one term (from Recommendations), keeping
 * their other choices. The planner builds the plan again with it locked there, and
 * it's saved only if the course lands in that term; otherwise nothing changes.
 */
export async function addToPlan(userId: string, courseCode: string, term: string): Promise<Saved | Response> {
  const current = await loadSaved(userId)
  if ("response" in current) return current.response
  const { saved, defaults, student } = current
  const base = saved?.request ?? defaults
  const request: PlanRequest = {
    ...base,
    targetTerm: base.targetMode !== "earliest" && termIndex(term) > termIndex(base.targetTerm) ? term : base.targetTerm,
    locks: [...base.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term }],
  }
  const errors = validatePlanRequest(request)
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", errors.locks?.[0] ?? "That can't be added to your plan.", errors)

  const built = buildPlan(student.record, request, { leftOut: student.leftOut, early: student.early })
  if ("response" in built) return built.response
  const placed = built.view.terms.find((t) => t.term === term)?.courses.some((c) => c.courseCode === courseCode)
  // A lock is placed even when it breaks a rule; the planner reports that as an error for the course in that term.
  const label = `${courseCode.slice(0, 3)} ${courseCode.slice(3)} in ${term}: `
  const broken = built.view.issues.filter((i) => i.severity === "error" && i.message.startsWith(label)).map((i) => i.message.slice(label.length))
  if (!placed || broken.length) {
    const why = broken.length ? broken : (built.view.unplaced.find((u) => u.label.replace(/\s+/g, "") === courseCode)?.reasons ?? built.view.blockers)
    return fail("VALIDATION_ERROR", `${courseCode} can't go in your plan for ${term}${why.length ? `: ${why.join(" ")}` : "."}`)
  }
  return savePlan(userId, saved?.row.version ?? 0, request, { planId: saved?.row.id, prepared: { student, built } })
}

/**
 * Saves the choices and their courses into one plan (the main one when no id
 * is given). `version` is that plan's version, 0 when none is saved. With
 * `create`, adds a new plan instead; the first plan is the main one.
 */
export async function savePlan(
  userId: string,
  version: number,
  request: PlanRequest,
  { planId, create, prepared }: { planId?: string; create?: { name: string }; prepared?: { student: Student; built: Built } } = {}
): Promise<Saved | Response> {
  const student = prepared?.student ?? (await timed("record", () => studentRecord(userId)))
  if ("response" in student) return student.response
  const built = prepared?.built ?? buildPlan(student.record, request, { leftOut: student.leftOut, early: student.early })
  if ("response" in built) return built.response
  const read = await timed("plan-read", () => (create ? savedPlan(userId) : savedPlan(userId, planId)))
  if ("error" in read) return dbError(read.error, "We couldn't save your plan.")
  if ("missing" in read) return fail("NOT_FOUND", "That plan doesn't exist anymore.")
  if (create && read.rows.length >= MAX_PLANS) return fail("VALIDATION_ERROR", `You can keep up to ${MAX_PLANS} plans. Delete one first.`)
  const target = create ? null : read.saved
  if (!create && (target?.row.version ?? 0) !== version) return STALE()

  const values = {
    program_id: built.view.program.id,
    catalog_year: student.record.catalogYear,
    // For "earliest" this is the term the plan worked out, so a reload starts there.
    target_graduation: built.view.targetTerm,
    max_credits: request.creditCap,
    summer: request.summer,
    target_mode: request.targetMode ?? "chosen",
    prefer: request.prefer ?? [],
    avoid: request.removed ?? [],
    extra_programs: request.programIds ? [] : (request.programs ?? []),
    program_ids: request.programIds ?? null,
    summer_terms: request.summerTerms ?? null,
    total_credits: built.view.credits.uf.total,
    record_version: Number(student.record.recordVersion),
  }
  // Claiming the next version first means two saves can't both write.
  const first = read.rows.length === 0
  const claim = (fields: Partial<typeof values>) =>
    target
      ? db().from("plans").update({ ...fields, version: version + 1 }).eq("user_id", userId).eq("id", target.row.id).eq("version", version).select("id").maybeSingle()
      : db()
          .from("plans")
          .insert({ ...fields, user_id: userId, is_primary: first, ...(create && { name: create.name }) })
          .select("id")
          .single()
  let claimed = await claim(values)
  // A database without the total column yet (20261202120000) still saves the plan.
  if (claimed.error?.code === NO_COLUMN || claimed.error?.code === "PGRST204") {
    const rest: Partial<typeof values> = { ...values }
    delete rest.total_credits
    claimed = await claim(rest)
  }
  if (claimed.error) return dbError(claimed.error, "We couldn't save your plan.")
  if (!claimed.data) return STALE()
  const savedId = (claimed.data as { id: string }).id

  // A lock the planner couldn't place is still the student's choice, so keep it.
  const rows = new Map(
    [...planned(built.view), ...request.locks.map((l) => ({ term: l.term, code: l.courseCode, locked: true, why: l.forHours ? `${FILLS}${l.forHours}` : "locked" }))].map((c) => [
      `${c.term}|${c.code}`,
      { plan_id: savedId, user_id: userId, term: c.term, course_code: c.code, locked: c.locked, reason: c.why },
    ])
  )
  // Write the new courses before removing the old ones, so a failure never loses a lock.
  if (rows.size) {
    const written = await db().from("plan_courses").upsert([...rows.values()], { onConflict: "plan_id,term,course_code" })
    if (written.error) return dbError(written.error, "We couldn't save your plan's courses. Try saving again.")
  }
  const old = (target?.courses ?? []).filter((c) => !rows.has(`${c.term}|${c.course_code}`)).map((c) => c.id)
  if (old.length) {
    const removed = await db().from("plan_courses").delete().eq("user_id", userId).in("id", old)
    if (removed.error) return dbError(removed.error, "We couldn't finish saving your plan. Try saving again.")
  }
  return { planId: savedId, student, built, request }
}

/**
 * A new plan, copied from another (the main one by default), optionally adding
 * a program on top of the major: "CS + Statistics" from the fit check.
 */
export async function createPlan(
  userId: string,
  { name, copyFrom, addProgram, request: chosen }: { name?: string; copyFrom?: string; addProgram?: string; request?: PlanRequest }
): Promise<Saved | Response> {
  // Set up from "New plan": the student's own choices, saved as they are. They aren't merged with a copy, so naming a source too is refused rather than ignored.
  if (chosen && (copyFrom || addProgram))
    return fail("VALIDATION_ERROR", "Send either the plan's choices or a plan to copy, not both.", { request: ["Send either the plan's choices or a plan to copy, not both."] })
  if (chosen) return savePlan(userId, 0, chosen, { create: { name: name?.trim().slice(0, 60) || "New plan" } })
  const source = await loadSaved(userId, copyFrom)
  if ("response" in source) return source.response
  const base = source.saved?.request ?? source.defaults
  const { catalog } = getEngine()
  if (addProgram && !Object.hasOwn(catalog.programs, addProgram)) return fail("VALIDATION_ERROR", "Choose a program to add.", { programs: ["Choose a program to add."] })
  const add = addProgram ? [addProgram] : []
  const request: PlanRequest = base.programIds
    ? { ...base, programIds: [...new Set([...base.programIds, ...add])] }
    : { ...base, programs: [...new Set([...(base.programs ?? []), ...add])] }
  const short = (id: string) => catalog.programs[id].name.split(" — ")[0]
  const major = source.student.record.programs[0]?.programId
  const label = name?.trim().slice(0, 60) || (addProgram ? `${major && catalog.programs[major] ? short(major) : "Plan"} + ${short(addProgram)}` : "New plan")
  return savePlan(userId, 0, request, { create: { name: label } })
}

/** Renames a plan, or makes it the main one. */
export async function updatePlan(userId: string, planId: string, { name, primary }: { name?: string; primary?: boolean }): Promise<Response | null> {
  const exists = await db().from("plans").select("id").eq("user_id", userId).eq("id", planId).maybeSingle()
  if (exists.error) return dbError(exists.error, "We couldn't change that plan.")
  if (!exists.data) return fail("NOT_FOUND", "That plan doesn't exist anymore.")
  if (name !== undefined) {
    const named = await db().from("plans").update({ name: name.trim().slice(0, 60) || "My plan" }).eq("user_id", userId).eq("id", planId)
    if (named.error) return dbError(named.error, "We couldn't rename that plan.")
  }
  if (primary) {
    // One main plan per student (a unique index): clear the old one first.
    const cleared = await db().from("plans").update({ is_primary: false }).eq("user_id", userId).eq("is_primary", true)
    if (cleared.error) return dbError(cleared.error, "We couldn't change your main plan.")
    const set = await db().from("plans").update({ is_primary: true }).eq("user_id", userId).eq("id", planId)
    if (set.error) return dbError(set.error, "We couldn't change your main plan.")
  }
  return null
}

/** Deletes a plan. The last one can't go, and a deleted main plan hands that role to the oldest left. */
export async function deletePlan(userId: string, planId: string): Promise<Response | null> {
  const all = await db().from("plans").select("id, is_primary").eq("user_id", userId).order("created_at", { ascending: true })
  if (all.error) return dbError(all.error, "We couldn't delete that plan.")
  const rows = (all.data ?? []) as { id: string; is_primary: boolean }[]
  const row = rows.find((r) => r.id === planId)
  if (!row) return fail("NOT_FOUND", "That plan doesn't exist anymore.")
  if (rows.length === 1) return fail("VALIDATION_ERROR", "This is your only plan, so it can't be deleted.")
  const removed = await db().from("plans").delete().eq("user_id", userId).eq("id", planId)
  if (removed.error) return dbError(removed.error, "We couldn't delete that plan.")
  if (row.is_primary) {
    const next = rows.find((r) => r.id !== planId)!
    const set = await db().from("plans").update({ is_primary: true }).eq("user_id", userId).eq("id", next.id)
    if (set.error) return dbError(set.error, "We couldn't change your main plan.")
  }
  return null
}
