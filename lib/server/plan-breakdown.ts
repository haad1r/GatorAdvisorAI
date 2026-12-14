import "server-only"
import { toDisplayCode } from "@/lib/engines"
import type { Catalog } from "@/lib/engines/schemas/catalog"
import type { Plan } from "@/lib/engines/schemas/plan"
import type { RequirementResult } from "@/lib/engines/schemas/results"
import type { StudentAudit, StudentTracking } from "@/lib/engines/schemas/student"
import { termName, toTrackingView } from "@/lib/server/audit-view"
import { termIndex } from "@/lib/plan"
import type { BreakdownRequirement, PlanBreakdown, PlanView } from "@/lib/api/types"

/*
 * The plan by requirement. Done and in-progress credits are the audit's;
 * planned credits are the plan's courses in each requirement's slots. Nothing
 * is judged here beyond adding those up against what the requirement needs.
 */

const code = (id: string) => toDisplayCode(id).replace(" ", "")
const NOTE_CODES = new Set(["waived", "rule_not_modeled", "missing_input", "program_needs_review"])

type Inputs = {
  plan: Plan
  view: PlanView
  audit: StudentAudit
  tracking: StudentTracking
  catalog: Catalog
  /** Removed course id -> the slots it filled before it was taken out. */
  removedFrom: Map<string, string[]>
  /** Every course the student removed, as course ids. */
  removed: string[]
  /** Hours another program's courses fill, so the planner left them out. */
  shared?: { credits: number; needsApproval: boolean; slotIds: string[] } | null
}

function requirement(r: RequirementResult, plan: Plan, removedFrom: Inputs["removedFrom"], shared?: Inputs["shared"]): BreakdownRequirement {
  const prefix = `${r.programId}/${r.requirementKey}`
  const inGroup = (slotId: string) => slotId === prefix || slotId.startsWith(`${prefix}#`)
  const planned = plan.terms.flatMap((t) =>
    t.courses
      .filter((c) => c.slotIds.some(inGroup))
      .map((c) => ({ courseCode: c.courseId ? code(c.courseId) : null, label: c.label, credits: c.credits, state: "planned" as const, term: termName(t.term) }))
  )
  const done = r.appliedCourses.map((c) => ({ courseCode: code(c.courseId), label: c.code, credits: c.credits, state: "done" as const, term: c.term ? termName(c.term) : null }))
  const now = r.pendingCourses.map((c) => ({ courseCode: code(c.courseId), label: c.code, credits: c.credits, state: "now" as const, term: c.term ? termName(c.term) : null }))
  const elsewhere = shared?.slotIds.some(inGroup)
    ? [{ courseCode: null, label: shared.needsApproval ? "Your second major's 3000+ courses (advisor approval)" : "Courses from your minor", credits: shared.credits, state: "planned" as const, term: null }]
    : []
  const plannedCredits = [...planned, ...elsewhere].reduce((n, c) => n + c.credits, 0)
  const needed = r.required.credits
  const have = r.completed.credits + r.inProgress.credits + plannedCredits
  const short = needed === null ? null : Math.max(0, needed - have)
  const status: BreakdownRequirement["status"] =
    r.status === "satisfied" ? "done" : needed === null ? (plannedCredits > 0 ? "covered" : "unknown") : short === 0 ? "covered" : "short"
  const note = r.reasons.find((x) => NOTE_CODES.has(x.code))?.message ?? null
  return {
    id: prefix,
    name: r.name.replace(/\s*\(derived from model plan\)/i, ""),
    needed: { credits: needed, courses: r.required.courses },
    done: r.completed.credits,
    inProgress: r.inProgress.credits,
    planned: plannedCredits,
    status,
    short: status === "done" ? 0 : short,
    note,
    courses: [...done, ...now, ...planned, ...elsewhere],
    removed: [...removedFrom].filter(([, slots]) => slots.some(inGroup)).map(([id]) => code(id)),
  }
}

export function planBreakdown({ plan, view, audit, tracking, catalog, removedFrom, removed, shared }: Inputs): PlanBreakdown {
  const programs = audit.programs.map((p) => {
    const reqs = p.requirements.filter((r) => r.countsTowardDegree)
    const own = reqs.filter((r) => r.section !== "geneed")
    const mine = (slotId: string) => slotId.startsWith(`${p.programId}/`)
    const planned = plan.terms.reduce(
      (n, t) => n + t.courses.filter((c) => c.slotIds.some(mine)).reduce((m, c) => m + c.credits, 0),
      shared?.slotIds.some(mine) ? shared.credits : 0
    )
    const area = (kind: "major" | "college") => ({
      kind,
      requirements: own.filter((r) => (kind === "college" ? r.section === "college" : r.section !== "college")).map((r) => requirement(r, plan, removedFrom, shared)),
    })
    return {
      id: p.programId,
      name: p.programName,
      kind: catalog.programs[p.programId]?.kind ?? "major",
      credits: { needed: p.totals.required.credits, done: p.totals.completed.credits, inProgress: p.totals.inProgress.credits, planned },
      areas: [area("major"), area("college")].filter((a) => a.requirements.length),
    }
  })

  // Each program lists its own share of Gen Ed; keep each area once, at the most any program asks.
  const genEd = new Map<string, BreakdownRequirement>()
  for (const p of audit.programs)
    for (const r of p.requirements.filter((x) => x.countsTowardDegree && x.section === "geneed")) {
      const row = requirement(r, plan, removedFrom)
      const key = r.requirementKey
      const kept = genEd.get(key)
      if (!kept || (row.needed.credits ?? 0) > (kept.needed.credits ?? 0)) genEd.set(key, { ...row, id: key })
    }

  const deadlineCourses = view.terms.flatMap((t) => t.courses.filter((c) => c.courseCode && c.deadline).map((c) => ({ courseCode: c.courseCode!, term: t.term, deadline: c.deadline! })))
  const trackingMaps = tracking.programs.map((t) => {
    const shown = toTrackingView(tracking, t.programId)
    return {
      programId: t.programId,
      programName: catalog.programs[t.programId]?.name ?? t.programId,
      nextDeadline: shown.nextDeadline?.id ?? null,
      milestones: shown.milestones.map((m) => ({
        id: m.id,
        semester: m.semester,
        dueTerm: m.deadlineTerm,
        description: m.description,
        status: m.status,
        reason: m.reason,
        plannedIn: m.status === "met" ? [] : deadlineCourses.filter((c) => c.deadline === m.deadlineTerm).map((c) => ({ courseCode: c.courseCode, term: c.term, late: termIndex(c.term) > termIndex(m.deadlineTerm) })),
      })),
    }
  })

  const placed = new Set(programs.flatMap((p) => p.areas.flatMap((a) => a.requirements.flatMap((r) => r.removed))).concat([...genEd.values()].flatMap((r) => r.removed)))
  return {
    programs,
    genEd: [...genEd.values()],
    tracking: trackingMaps,
    removedElsewhere: removed.map(code).filter((c) => !placed.has(c)),
  }
}
