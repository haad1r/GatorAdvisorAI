import "server-only"
import { toDisplayCode } from "@/lib/engines"
import { meetsMinimum } from "@/lib/engines/history"
import { compareTerms } from "@/lib/engines/schemas/common"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import type { SourceReference as EngineSource, Term } from "@/lib/engines/schemas/common"
import type { AppliedCourse, MilestoneResult, RequirementResult as EngineRequirement } from "@/lib/engines/schemas/results"
import type { StudentAudit, StudentTracking } from "@/lib/engines/schemas/student"
import type { LeftOut } from "@/lib/server/academic-record"
import { getEngine } from "@/lib/server/engine"
import { termName, ufTimeline } from "@/lib/server/history"
import { ufCredits } from "@/lib/plan"
import { auditItems } from "@/lib/server/audit-items"
import { shortProgramName } from "@/lib/programs-label"
import type {
  AuditStatus,
  CountedCourse,
  DegreeAudit,
  GenEdProgress,
  GpaKind,
  RequirementResult,
  SourceReference,
  TrackingMilestone,
  TrackingProgram,
  TrackingResult,
  TrackingStatus,
} from "@/lib/api/types"

/*
 * The engine's results in the shapes the Audit and Dashboard screens read
 * (lib/api/types.ts). Nothing is recalculated here: values are copied, and
 * whatever the engine couldn't decide goes into `unknowns` with its reason.
 */

export { termName }

const STATUS: Record<string, AuditStatus> = {
  satisfied: "met",
  in_progress: "in_progress",
  not_satisfied: "not_met",
  unknown: "unknown",
}

const GPA_KIND: Record<string, GpaKind | undefined> = {
  uf_cumulative: "overall",
}

/** How many remaining options to list before "and N more". */
const OPTIONS_SHOWN = 6

function source(s: EngineSource): SourceReference {
  return { label: s.label, url: s.url ?? "", fetchedAt: s.fetchedAt ?? "" }
}

function counted(c: AppliedCourse, inProgress: boolean): CountedCourse {
  return {
    courseCode: c.courseId.toUpperCase(),
    grade: c.grade ?? null,
    credits: c.credits,
    term: c.term ? termName(c.term) : "",
    source: c.via,
    inProgress,
  }
}

/**
 * UF credits per term from the record's dated attempts, the way the plan counts
 * them. UF posts AP, IB, dual enrollment and transfer credit under the first UF
 * term, so those aren't counted in it. A passing grade counts, by the engine's
 * rule (W, E and U earn nothing). A UF course finished without a grade makes
 * that term unknown.
 */
export function termCredits(record: AcademicRecord): DegreeAudit["terms"] {
  const byTerm = new Map<string, { at: Term; passed: number | null; inProgress: number }>()
  for (const a of record.attempts) {
    if (!a.term || a.source !== "uf") continue
    const key = termName(a.term)
    const t = byTerm.get(key) ?? { at: a.term, passed: 0, inProgress: 0 }
    if (a.status === "in_progress") t.inProgress += a.credits
    else if (!a.grade) t.passed = null
    else if (t.passed !== null && meetsMinimum(a.grade)) t.passed += a.credits
    byTerm.set(key, t)
  }
  return [...byTerm.entries()].sort(([, x], [, y]) => compareTerms(x.at, y.at)).map(([term, t]) => ({ term, passed: t.passed, inProgress: t.inProgress }))
}

const GEN_ED: [GenEdProgress["areas"][number]["area"], string][] = [
  ["composition", "Composition"],
  ["humanities", "Humanities"],
  ["mathematics", "Mathematics"],
  ["biological", "Biological Sciences"],
  ["physical", "Physical Sciences"],
  ["social", "Social and Behavioral Sciences"],
  ["international", "International"],
]
const NO_CREDIT = new Set(["E", "F", "U", "W", "WF", "I", "NG"])

/**
 * Gen Ed credit by area, from the designation the catalog gives each course a
 * student passed, is taking or registered for (transfer courses count by their
 * UF code) and from exam credit. A course in two areas counts in both.
 */
export function genEdProgress(record: AcademicRecord, leftOut: LeftOut[]): GenEdProgress {
  const { catalog } = getEngine()
  const areas = new Map(GEN_ED.map(([area, label]) => [area, { area, label, credits: 0, inProgress: 0, courses: [] as string[] }]))
  let writingWords = 0
  const add = (courseId: string, credits: number, pending: boolean) => {
    const course = catalog.courses[courseId]
    if (!course) return
    if (!pending) writingWords += course.writingWords ?? 0
    for (const g of course.genEd) {
      const a = areas.get(g as GenEdProgress["areas"][number]["area"])
      if (!a) continue
      if (pending) a.inProgress += credits
      else a.credits += credits
      a.courses.push(toDisplayCode(courseId))
    }
  }
  for (const a of record.attempts) if (!(a.grade && NO_CREDIT.has(a.grade))) add(a.courseId, a.credits, a.status === "in_progress")
  for (const e of record.examCredits) for (const id of e.courseIds) add(id, catalog.courses[id]?.creditsMin ?? 0, false)
  for (const l of leftOut) if (l.reason.startsWith("Registered for")) add(l.courseCode.toLowerCase(), catalog.courses[l.courseCode.toLowerCase()]?.creditsMin ?? 0, true)
  return { areas: [...areas.values()], writingWords, floridaAA: record.facts?.hasFloridaAA ?? false }
}

export function toDegreeAudit(
  audit: StudentAudit,
  record: AcademicRecord,
  leftOut: LeftOut[],
  now: Date,
  { early, tracking }: { early?: Record<string, string>; tracking?: StudentTracking } = {}
): DegreeAudit {
  const program = audit.programs[0]
  const unknowns: DegreeAudit["unknowns"] = audit.unknowns
    .filter((u) => u.programId === program.programId)
    .map((u) => ({ requirementId: u.requirementKey, message: u.reasons.map((r) => r.message).join(" ") }))

  // Each program lists its own share of Gen Ed; keep each area once, at the most any program asks.
  const genEd = new Map<string, EngineRequirement>()
  const own: EngineRequirement[] = []
  for (const p of audit.programs)
    for (const r of p.requirements.filter((x) => x.countsTowardDegree)) {
      if (r.section !== "geneed") own.push(r)
      else if (!genEd.has(r.requirementKey) || (r.required.credits ?? 0) > (genEd.get(r.requirementKey)!.required.credits ?? 0)) genEd.set(r.requirementKey, r)
    }
  const minors = new Set(audit.programs.filter((p) => p.programKind === "minor").map((p) => p.programId))

  const requirements: RequirementResult[] = [...own, ...genEd.values()]
    .map((r) => {
      const { courseIds, total, openSlots } = r.remainingOptions
      const options = courseIds.slice(0, OPTIONS_SHOWN).map(toDisplayCode)
      const more = total - options.length
      return {
        id: r.requirementKey,
        programId: r.programId,
        category: r.section === "geneed" ? "gen_ed" : minors.has(r.programId) ? "minor" : "major",
        title: r.name,
        status: STATUS[r.status],
        needed: { credits: r.required.credits, courses: r.required.courses },
        earned: { credits: r.completed.credits, courses: r.completed.courses },
        counted: [...r.appliedCourses.map((c) => counted(c, false)), ...r.pendingCourses.map((c) => counted(c, true))],
        stillToTake:
          r.status === "satisfied"
            ? []
            : [...(options.length ? [options.join(", ") + (more > 0 ? `, and ${more} more` : "")] : []), ...openSlots.map((s) => s.label)],
        reason: r.reasons.map((x) => x.message).join(" ") || (r.status === "satisfied" ? "Done." : ""),
        sources: r.sources.map(source),
      }
    })

  const uf = ufCredits(ufTimeline(record, getEngine().catalog, early).history, 0)
  const required = program.totals.required.credits
  const remaining = program.totals.remaining.credits
  if (required === null) unknowns.push({ requirementId: null, message: "The total credits this program needs couldn't be worked out from the catalog." })
  else if (remaining === null) unknowns.push({ requirementId: null, message: "The credits still to take couldn't be worked out: a requirement doesn't state its credits." })
  for (const c of program.caveats) unknowns.push({ requirementId: null, message: `Not checked: ${c.message}` })
  for (const row of leftOut) unknowns.push({ requirementId: null, message: `${toDisplayCode(row.courseCode)}${row.term ? ` (${row.term})` : ""}: ${row.reason}` })

  return {
    program: { id: program.programId, name: program.programName, catalogYear: record.catalogYear },
    // A record with a plan's extra programs has "+plan" on its version.
    recordVersion: Number.parseInt(record.recordVersion, 10),
    generatedAt: now.toISOString(),
    credits: {
      earned: audit.credits.earned,
      inProgress: audit.credits.inProgress,
      required,
      remaining,
      counted: program.totals.completed.credits,
      countedInProgress: program.totals.inProgress.credits,
      // The engine counts each course once in totals; the floor guards a
      // record whose applied credits exceed its earned ones (ungraded rows).
      notCounted: Math.max(0, audit.credits.earned - program.totals.completed.credits),
      uf: {
        taken: uf.taken,
        now: uf.now,
        passed: record.attempts.filter((r) => r.source === "uf" && r.status === "completed" && r.grade && meetsMinimum(r.grade)).reduce((n, r) => n + r.credits, 0),
      },
    },
    currentTerm: termName(record.currentTerm),
    terms: termCredits(record),
    percentComplete: required === null ? null : required > 0 ? Math.min(100, Math.round((program.totals.completed.credits / required) * 100)) : 0,
    gpa: program.gpa.flatMap((g) => {
      const kind = GPA_KIND[g.kind]
      if (!kind) return []
      return [{ kind, value: g.status === "computed" ? g.value : null, ...(g.status === "unknown" && { note: g.reasons.map((r) => r.message).join(" ") }) }]
    }),
    requirements,
    sharedCourses: audit.sharedCourses
      .map((s) => ({ courseCode: s.courseId.toUpperCase(), requirementIds: s.countedIn.filter((c) => c.programId === program.programId).map((c) => c.requirementKey) }))
      .filter((s) => s.requirementIds.length > 1),
    unknowns,
    genEd: genEdProgress(record, leftOut),
    programs: audit.programs.map((p) => {
      const rows = own.filter((r) => r.programId === p.programId)
      return { id: p.programId, name: shortProgramName(p.programName), kind: p.programKind, requirementsDone: rows.filter((r) => r.status === "satisfied").length, requirementsTotal: rows.length }
    }),
    items: auditItems(audit, leftOut, tracking ? trackingPrograms(tracking) : []),
  }
}

/**
 * The engine's milestone states in the screen's four words, the way the
 * reviewed mock shows them: a due milestone that rests on current courses is
 * at risk; a pending one that isn't due yet, and an upcoming one, read as
 * upcoming (not due, not missed), never "not met" or "unknown".
 */
function milestoneStatus(m: MilestoneResult, currentSemester: number): TrackingStatus {
  if (m.status === "pending") return m.semester <= currentSemester ? "at_risk" : "upcoming"
  if (m.status === "upcoming") return "upcoming"
  return m.status
}

function milestoneReason(m: MilestoneResult) {
  const reasons = m.reasons.map((r) => r.message).join(" ")
  if (reasons) return reasons
  if (m.status === "met") return "Done."
  return m.missing.length ? `Still needed: ${m.missing.join("; ")}.` : ""
}

export function toTrackingView(tracking: StudentTracking, programId: string): TrackingResult {
  const program = tracking.programs.find((p) => p.programId === programId)
  if (!program) return { milestones: [], nextDeadline: null }
  const sources = program.sources.map(source)
  const milestones: TrackingMilestone[] = program.milestones.map((m, i) => ({
    id: `${m.semester}-${i}`,
    semester: m.semester,
    description: m.rawText,
    deadlineTerm: termName(m.dueTerm),
    status: milestoneStatus(m, program.currentSemester),
    reason: milestoneReason(m),
    sources,
  }))
  const next = program.nextDeadline?.milestones[0]
  return { milestones, nextDeadline: next === undefined ? null : milestones[next] }
}

/** Critical Tracking for every program that has it. */
export function trackingPrograms(tracking: StudentTracking): TrackingProgram[] {
  const { catalog } = getEngine()
  return tracking.programs.map((t) => ({ programId: t.programId, programName: shortProgramName(catalog.programs[t.programId]?.name ?? t.programId), ...toTrackingView(tracking, t.programId) }))
}
