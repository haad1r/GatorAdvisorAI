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
 *
 * Nothing is hidden: a difference can be negative (adding a program can change
 * which options the planner picks for the others), and it is reported as is.
 * When the planner can't place every course at some step (`unplacedCourses` or
 * `unplacedSlots`), its planned total is only a floor, so that step's `adds`
 * and every later one are null, and `total` is null if the last step is
 * unfinished. Blockers are counted per step so the page can call the number approximate.
 */
export function estimatePrograms(record: AcademicRecord, programIds: string[]): PlanEstimate | Response {
  const engine = getEngine()
  const ids = [...new Set(programIds)]
  if (ids.length < 1 || ids.length > MAX_PLAN_PROGRAMS || ids.some((id) => !Object.hasOwn(engine.catalog.programs, id)))
    return fail("VALIDATION_ERROR", `Choose 1 to ${MAX_PLAN_PROGRAMS} programs from the catalog.`, { programIds: ["One of the programs isn't in the catalog."] })
  const target: Term = { season: "spring", year: record.currentTerm.year + YEARS_AHEAD }
  const planned = (k: number) => {
    const copy = { ...structuredClone(record), programs: ids.slice(0, k).map((programId) => ({ programId })), recordVersion: `${record.recordVersion}+estimate` }
    const plan = engine.generatePlan(copy, { targetTerm: target, creditCap: ROOMY_CAP })
    return { credits: plan.totals.planned, complete: plan.unplacedCourses.length === 0 && plan.unplacedSlots.length === 0, blockers: plan.blockers.length }
  }
  const steps = ids.map((_, i) => planned(i + 1))
  const programs = ids.map((id, i) => {
    const p = engine.catalog.programs[id]
    const known = steps[i].complete && (i === 0 || steps[i - 1].complete)
    return { id, name: p.name, kind: p.kind, adds: known ? steps[i].credits - (i ? steps[i - 1].credits : 0) : null, blockers: steps[i].blockers }
  })
  const last = steps[steps.length - 1]
  return { programs, total: last.complete ? last.credits : null }
}
