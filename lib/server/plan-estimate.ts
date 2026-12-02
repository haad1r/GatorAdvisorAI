import "server-only"
import { getEngine } from "@/lib/server/engine"
import { fail } from "@/lib/server/responses"
import { MAX_PLAN_PROGRAMS } from "@/lib/plan"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { Term } from "@/lib/engines/schemas/common"
import type { PlanEstimate } from "@/lib/api/types"

/** Far enough and loose enough that the planner places everything, so its total is just what's left to take. */
const YEARS_AHEAD = 8
const ROOMY_CAP = 30

/**
 * Credits each program adds on top of the ones before it, in the order given.
 * The planner counts a shared course once and adds the prerequisites still
 * needed, so the numbers add up to the total.
 */
export function estimatePrograms(record: AcademicRecord, programIds: string[]): PlanEstimate | Response {
  const engine = getEngine()
  const ids = [...new Set(programIds)]
  if (ids.length < 1 || ids.length > MAX_PLAN_PROGRAMS || ids.some((id) => !engine.catalog.programs[id]))
    return fail("VALIDATION_ERROR", `Choose 1 to ${MAX_PLAN_PROGRAMS} programs from the catalog.`, { programIds: ["One of the programs isn't in the catalog."] })
  const target: Term = { season: "spring", year: record.currentTerm.year + YEARS_AHEAD }
  const planned = (k: number) => {
    const copy = { ...structuredClone(record), programs: ids.slice(0, k).map((programId) => ({ programId })), recordVersion: `${record.recordVersion}+estimate` }
    return engine.generatePlan(copy, { targetTerm: target, creditCap: ROOMY_CAP }).totals.planned
  }
  const totals = ids.map((_, i) => planned(i + 1))
  const programs = ids.map((id, i) => {
    const p = engine.catalog.programs[id]
    // A program can change which options the planner picks for the others; it never adds less than nothing.
    return { id, name: p.name, kind: p.kind, adds: Math.max(0, totals[i] - (i ? totals[i - 1] : 0)) }
  })
  return { programs, total: programs.reduce((n, p) => n + p.adds, 0) }
}
