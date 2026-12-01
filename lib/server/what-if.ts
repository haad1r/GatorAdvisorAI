import "server-only"
import { toDisplayCode } from "@/lib/engines"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { Plan } from "@/lib/engines/schemas/plan"
import { getEngine } from "@/lib/server/engine"
import { buildPlan } from "@/lib/server/plan"
import { outlook } from "@/lib/server/plan-view"
import { fail } from "@/lib/server/responses"
import type { PlanRequest, WhatIfMode, WhatIfView } from "@/lib/api/types"
import type { LeftOut } from "@/lib/server/academic-record"

const needed = (p: Plan) => p.totals.planned + p.unplacedCourses.reduce((n, u) => n + u.credits, 0)
const courses = (p: Plan) =>
  new Set([...p.terms.flatMap((t) => t.courses.map((c) => c.courseId)), ...p.unplacedCourses.map((u) => u.courseId)].filter((id): id is string => !!id))

/**
 * Another program on a copy of the record, planned with the student's own
 * choices and held to the current plan's graduation term, so "does it fit" has
 * one answer. Nothing is saved.
 */
export function whatIfView(record: AcademicRecord, request: PlanRequest, programId: string, mode: WhatIfMode, leftOut: LeftOut[] = []): { data: WhatIfView } | { response: Response } {
  const engine = getEngine()
  const program = engine.catalog.programs[programId]
  const declared = record.programs.map((p) => p.programId)
  if (mode === "add" && declared.includes(programId)) return { response: fail("VALIDATION_ERROR", `${program.name} is already one of your programs.`, { programId: ["Choose a program you don't have yet."] }) }

  const now = buildPlan(record, request, { leftOut })
  if ("response" in now) return now
  const scenarioRecord: AcademicRecord = {
    ...structuredClone(record),
    programs: mode === "add" ? [...structuredClone(record.programs), { programId }] : [{ programId }],
    recordVersion: `${record.recordVersion}+what-if`,
  }
  const then = buildPlan(scenarioRecord, {
    ...request,
    targetMode: "chosen",
    targetTerm: now.view.targetTerm,
    locks: mode === "add" ? request.locks : [],
  }, { leftOut })
  if ("response" in then) return then

  const summary = engine.whatIf(record, mode === "add" ? { add: [programId] } : { programs: [{ programId }] })
  const before = courses(now.plan)
  const after = courses(then.plan)
  return {
    data: {
      mode,
      baseline: summary.baseline.programs.map(outlook),
      scenario: summary.scenario.programs.map(outlook),
      currentPlan: now.view,
      scenarioPlan: then.view,
      coursesAdded: [...after].filter((c) => !before.has(c)).map(toDisplayCode).sort(),
      coursesDropped: [...before].filter((c) => !after.has(c)).map(toDisplayCode).sort(),
      // The plans are compared here, not by the engine, so its "no plan options" note doesn't apply.
      caveats: [...new Set(summary.caveats.filter((c) => !c.message.startsWith("No plan options")).map((c) => c.message))],
      fit: {
        programName: program.name,
        kind: program.kind,
        // Courses it couldn't place still need credits, so they count too.
        extraCredits: needed(then.plan) - needed(now.plan),
        room: now.view.room,
        fits: then.view.status === "feasible",
        by: now.view.targetTerm,
        suggestions: then.view.suggestions,
      },
    },
  }
}
