import "server-only"
import { db } from "@/lib/server/db"
import { getEngine } from "@/lib/server/engine"
import { studentRecord } from "@/lib/server/academic"
import { dbError } from "@/lib/server/route"
import { fail } from "@/lib/server/responses"
import { toPlanOptions, toPlanView } from "@/lib/server/plan-view"
import { termName } from "@/lib/server/audit-view"
import { DEFAULT_CREDIT_CAP, regularTerms, termIndex, validatePlanRequest } from "@/lib/plan"
import { hasErrors } from "@/lib/forms"
import { nextRegularTerm } from "@/lib/engines/schemas/common"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { Plan } from "@/lib/engines/schemas/plan"
import type { PlanRequest, PlanResponse, PlanView } from "@/lib/api/types"

/* A saved plan is the student's choices (target, credit cap, locks) plus the courses they produced. */

/** A validated request, or the 400 to send. */
export function readRequest(body: unknown): { request: PlanRequest } | { response: Response } {
  const b = (body ?? {}) as Partial<PlanRequest>
  const errors = validatePlanRequest(b)
  if (hasErrors(errors)) return { response: fail("VALIDATION_ERROR", "Check your plan choices.", errors) }
  return {
    request: { targetTerm: b.targetTerm!, creditCap: b.creditCap!, summer: b.summer!, locks: b.locks!.map((l) => ({ courseCode: l.courseCode, term: l.term })) },
  }
}

export function buildPlan(record: AcademicRecord, request: PlanRequest): { plan: Plan; view: PlanView } | { response: Response } {
  const engine = getEngine()
  const first = termName(nextRegularTerm(record.currentTerm))
  if (termIndex(request.targetTerm) < termIndex(first))
    return { response: fail("VALIDATION_ERROR", "Check your plan choices.", { targetTerm: [`Choose ${first} or later.`] }) }
  const unknown = request.locks.filter((l) => !engine.catalog.courses[l.courseCode.toLowerCase()])
  if (unknown.length)
    return { response: fail("VALIDATION_ERROR", "Check your plan choices.", { locks: [`Not in the catalog: ${unknown.map((l) => l.courseCode).join(", ")}.`] }) }
  const early = request.locks.filter((l) => termIndex(l.term) <= termIndex(termName(record.currentTerm)) || termIndex(l.term) > termIndex(request.targetTerm))
  if (early.length)
    return { response: fail("VALIDATION_ERROR", "Check your plan choices.", { locks: [`Locked terms must be after ${termName(record.currentTerm)} and no later than ${request.targetTerm}.`] }) }
  try {
    const plan = engine.generatePlan(record, toPlanOptions(request))
    return { plan, view: toPlanView(plan, engine.validatePlan(record, plan), engine.catalog) }
  } catch {
    return { response: fail("SERVER", "We couldn't build a plan from these choices.") }
  }
}

type SavedRow = { id: string; target_graduation: string; max_credits: number; record_version: number; version: number; updated_at: string }
type CourseRow = { id: string; term: string; course_code: string; locked: boolean }

async function savedPlan(userId: string) {
  const plan = await db()
    .from("plans")
    .select("id, target_graduation, max_credits, record_version, version, updated_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (plan.error) return { error: plan.error }
  if (!plan.data) return { saved: null }
  const courses = await db().from("plan_courses").select("id, term, course_code, locked").eq("user_id", userId).eq("plan_id", (plan.data as SavedRow).id)
  if (courses.error) return { error: courses.error }
  return { saved: { row: plan.data as SavedRow, courses: (courses.data ?? []) as CourseRow[] } }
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

export async function planResponse(userId: string): Promise<{ data: PlanResponse } | { response: Response }> {
  const student = await studentRecord(userId)
  if ("response" in student) return student
  const read = await savedPlan(userId)
  if ("error" in read) return { response: dbError(read.error, "We couldn't load your plan.") }
  const defaults: PlanRequest = { targetTerm: await expectedGraduation(userId, student.record), creditCap: DEFAULT_CREDIT_CAP, summer: false, locks: [] }
  const termOptions = regularTerms(termName(nextRegularTerm(student.record.currentTerm)), 16)
  if (!read.saved) return { data: { saved: null, plan: null, defaults, termOptions } }

  const { row, courses } = read.saved
  // Locks for terms that have passed since saving no longer apply.
  const now = termIndex(termName(student.record.currentTerm))
  const locks = courses.filter((c) => c.locked && termIndex(c.term) > now).map((c) => ({ courseCode: c.course_code, term: c.term }))
  const first = termName(nextRegularTerm(student.record.currentTerm))
  const request: PlanRequest = {
    targetTerm: termIndex(row.target_graduation) >= termIndex(first) ? row.target_graduation : first,
    creditCap: row.max_credits,
    // There's no column for it: a saved summer course means summers were planned.
    summer: courses.some((c) => c.term.startsWith("Summer")),
    locks: locks.filter((l) => termIndex(l.term) <= termIndex(row.target_graduation)),
  }
  const built = buildPlan(student.record, request)
  if ("response" in built) return built
  const current = planned(built.view)
  const shown = new Set(current.map((c) => `${c.term}|${c.code}`))
  // A saved lock the planner couldn't place is listed in the plan's blockers, not as a change.
  const savedCourses = courses.filter((c) => !c.locked || shown.has(`${c.term}|${c.course_code}`))
  const stale =
    String(row.record_version) !== student.record.recordVersion ||
    keysOf(savedCourses.map((c) => ({ term: c.term, code: c.course_code }))) !== keysOf(current)
  return { data: { saved: { version: row.version, savedAt: row.updated_at, request, stale }, plan: built.view, defaults, termOptions } }
}

const STALE = () => fail("STALE_WRITE", "Your plan was changed somewhere else. Reload to see the latest before saving.")

/**
 * Adds a course to the student's plan in one term (from Recommendations), keeping
 * their other choices. The planner builds the plan again with it locked there, and
 * it's saved only if the course lands in that term; otherwise nothing changes.
 */
export async function addToPlan(userId: string, courseCode: string, term: string): Promise<Response | null> {
  const current = await planResponse(userId)
  if ("response" in current) return current.response
  const { saved, defaults } = current.data
  const base = saved?.request ?? defaults
  const request: PlanRequest = {
    ...base,
    targetTerm: termIndex(term) > termIndex(base.targetTerm) ? term : base.targetTerm,
    locks: [...base.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term }],
  }
  const errors = validatePlanRequest(request)
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", errors.locks?.[0] ?? "That can't be added to your plan.", errors)

  const student = await studentRecord(userId)
  if ("response" in student) return student.response
  const built = buildPlan(student.record, request)
  if ("response" in built) return built.response
  const placed = built.view.terms.find((t) => t.term === term)?.courses.some((c) => c.courseCode === courseCode)
  // A lock is placed even when it breaks a rule; the planner reports that as an error for the course in that term.
  const label = `${courseCode.slice(0, 3)} ${courseCode.slice(3)} in ${term}: `
  const broken = built.view.issues.filter((i) => i.severity === "error" && i.message.startsWith(label)).map((i) => i.message.slice(label.length))
  if (!placed || broken.length) {
    const why = broken.length ? broken : (built.view.unplaced.find((u) => u.label.replace(/\s+/g, "") === courseCode)?.reasons ?? built.view.blockers)
    return fail("VALIDATION_ERROR", `${courseCode} can't go in your plan for ${term}${why.length ? `: ${why.join(" ")}` : "."}`)
  }
  return savePlan(userId, saved?.version ?? 0, request)
}

/** Saves the choices and their courses. `version` is the saved plan's version, 0 when none is saved. */
export async function savePlan(userId: string, version: number, request: PlanRequest): Promise<Response | null> {
  const student = await studentRecord(userId)
  if ("response" in student) return student.response
  const built = buildPlan(student.record, request)
  if ("response" in built) return built.response
  const read = await savedPlan(userId)
  if ("error" in read) return dbError(read.error, "We couldn't save your plan.")
  if ((read.saved?.row.version ?? 0) !== version) return STALE()

  const values = {
    program_id: built.view.program.id,
    catalog_year: student.record.catalogYear,
    target_graduation: request.targetTerm,
    max_credits: request.creditCap,
    record_version: Number(student.record.recordVersion),
  }
  // Claiming the next version first means two saves can't both write.
  const claimed = read.saved
    ? await db().from("plans").update({ ...values, version: version + 1 }).eq("user_id", userId).eq("id", read.saved.row.id).eq("version", version).select("id").maybeSingle()
    : await db().from("plans").insert({ ...values, user_id: userId }).select("id").single()
  if (claimed.error) return dbError(claimed.error, "We couldn't save your plan.")
  if (!claimed.data) return STALE()
  const planId = (claimed.data as { id: string }).id

  // A lock the planner couldn't place is still the student's choice, so keep it.
  const rows = new Map(
    [...planned(built.view), ...request.locks.map((l) => ({ term: l.term, code: l.courseCode, locked: true, why: "locked" }))].map((c) => [
      `${c.term}|${c.code}`,
      { plan_id: planId, user_id: userId, term: c.term, course_code: c.code, locked: c.locked, reason: c.why },
    ])
  )
  // Write the new courses before removing the old ones, so a failure never loses a lock.
  if (rows.size) {
    const written = await db().from("plan_courses").upsert([...rows.values()], { onConflict: "plan_id,term,course_code" })
    if (written.error) return dbError(written.error, "We couldn't save your plan's courses. Try saving again.")
  }
  const old = (read.saved?.courses ?? []).filter((c) => !rows.has(`${c.term}|${c.course_code}`)).map((c) => c.id)
  if (old.length) {
    const removed = await db().from("plan_courses").delete().eq("user_id", userId).in("id", old)
    if (removed.error) return dbError(removed.error, "We couldn't finish saving your plan. Try saving again.")
  }
  return null
}
