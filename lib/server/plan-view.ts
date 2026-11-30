import "server-only"
import { toDisplayCode } from "@/lib/engines"
import type { Catalog } from "@/lib/engines/schemas/catalog"
import type { Term } from "@/lib/engines/schemas/common"
import type { Plan, PlanCheck, PlanOptions } from "@/lib/engines/schemas/plan"
import type { ProgramSummary, WhatIfResult } from "@/lib/engines/schemas/student"
import { termName } from "@/lib/server/audit-view"
import type { PlanRequest, PlanView, ProgramOutlook, WhatIfView } from "@/lib/api/types"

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
  }
}

const unique = (list: string[]) => [...new Set(list)]
const code = (id: string) => toDisplayCode(id).replace(" ", "")

export function toPlanView(plan: Plan, check: PlanCheck | null, catalog: Catalog): PlanView {
  const slotLabel = new Map(plan.slots.map((s) => [s.slotId, s.label]))
  const programId = plan.programIds[0]
  return {
    status: plan.status,
    program: { id: programId, name: catalog.programs[programId]?.name ?? programId },
    targetTerm: termName(plan.targetTerm),
    terms: plan.terms.map((t) => ({
      term: termName(t.term),
      credits: t.credits,
      creditCap: t.creditCap,
      courses: t.courses.map((c) => ({
        courseCode: c.courseId ? code(c.courseId) : null,
        label: c.label,
        title: c.courseId ? (catalog.courses[c.courseId]?.name ?? null) : null,
        credits: c.credits,
        why: c.why,
        fills: unique(c.slotIds.map((id) => slotLabel.get(id)).filter((l): l is string => !!l)),
        locked: c.locked,
        offering: c.offering,
        deadline: c.deadline ? termName(c.deadline) : null,
        notes: c.notes.map((n) => n.message),
      })),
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
    credits: plan.totals,
  }
}

const STATUS = { satisfied: "met", in_progress: "in_progress", not_satisfied: "not_met", unknown: "unknown" } as const

function outlook(p: ProgramSummary): ProgramOutlook {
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

export function toWhatIfView(result: WhatIfResult, catalog: Catalog): WhatIfView {
  const plans = result.plans!
  const courses = (p: Plan) => new Set(p.terms.flatMap((t) => t.courses.map((c) => c.courseId)).filter((id): id is string => !!id))
  const before = courses(plans.baseline)
  const after = courses(plans.scenario)
  return {
    baseline: result.baseline.programs.map(outlook),
    scenario: result.scenario.programs.map(outlook),
    currentPlan: toPlanView(plans.baseline, null, catalog),
    scenarioPlan: toPlanView(plans.scenario, null, catalog),
    coursesAdded: [...after].filter((c) => !before.has(c)).map(toDisplayCode).sort(),
    coursesDropped: [...before].filter((c) => !after.has(c)).map(toDisplayCode).sort(),
    caveats: unique((result.caveats ?? []).map((c) => c.message)),
  }
}
