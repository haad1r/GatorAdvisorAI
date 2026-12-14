import { createHash } from "node:crypto"
import { toDisplayCode } from "@/lib/engines"
import type { Reason } from "@/lib/engines/schemas/common"
import type { StudentAudit } from "@/lib/engines/schemas/student"
import type { LeftOut } from "@/lib/server/academic-record"
import { shortProgramName } from "@/lib/programs-label"
import type { AuditItem, TrackingProgram } from "@/lib/api/types"

/*
 * The audit's loose ends as a short list: what the student can fix (with where
 * to go), and warnings they can only read and dismiss. The engine's sentence is
 * kept as the detail; the title is what's shown.
 */

const FIX_COURSES = "/import#import-courses"
const FIX_FACTS = "/import#import-facts"

/* Reasons that only restate a requirement's progress, which its row already shows. */
const UNKNOWNS = new Set(["rule_not_modeled", "program_needs_review", "requisite_unverifiable", "requisite_unparsed", "missing_input"])

const clip = (text: string, max = 60) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`)

type Draft = Omit<AuditItem, "key" | "title"> & { title: string; identity: string }

const key = (d: Draft) =>
  `${d.kind}:${d.programId ?? ""}:${(d.requirementId ?? "").slice(0, 100)}:${createHash("sha1").update(d.identity).digest("hex").slice(0, 10)}`

function fromReason(reason: Reason, program: { id: string; name: string }, requirementId: string | null, requirement: string): Draft | null {
  const message = reason.message
  const course = reason.courseIds?.length ? reason.courseIds.map((c) => toDisplayCode(c)).join(", ") : null
  const at = { programId: program.id, requirementId, detail: message, identity: message }

  if (reason.code === "missing_input") {
    const waiver = /whether the student has (.+), which would waive/.exec(message)?.[1]
    if (waiver) {
      const title = waiver.includes("Florida AA") ? "Do you have a Florida AA degree?" : "Have you met the foreign language requirement?"
      // One answer settles every requirement it waives.
      return { kind: "fix", title, programId: null, requirementId: null, detail: message, identity: title, action: { label: "Answer it", href: FIX_FACTS } }
    }
  }
  if (reason.code === "missing_grade") return { ...at, kind: "fix", title: course ? `${course} has no grade` : `${requirement}: a grade is missing`, action: { label: "Add the grade", href: FIX_COURSES } }
  if (reason.code === "unknown_course") return { ...at, kind: "fix", title: course ? `${course} isn't in UF's catalog` : `${requirement}: an unknown course`, action: { label: "Fix the course", href: FIX_COURSES } }
  if (UNKNOWNS.has(reason.code)) return { ...at, kind: "warning", title: `Ask your advisor: ${requirement}`, action: null, stays: true }
  return null
}

function caveatTitle(reason: Reason, program: string) {
  if (reason.code === "program_rules_not_captured") return "UF-credit and upper-division minimums aren't checked"
  if (reason.code === "grade_minimums_not_checked") return "Minimum course grades aren't checked"
  if (reason.message.startsWith("Gen Ed International")) return "Writing and International Gen Ed aren't checked"
  if (reason.message.includes("gen ed waiver")) return "Only the AA part of the Gen Ed waiver is checked"
  return `Ask your advisor about ${program}`
}

function fromLeftOut(row: LeftOut): Draft | null {
  const code = toDisplayCode(row.courseCode)
  const at = { programId: null, requirementId: null, detail: `${code}${row.term ? ` (${row.term})` : ""}: ${row.reason}`, identity: `${code} ${row.term} ${row.reason}` }
  if (row.reason.startsWith("Still marked in progress")) return { ...at, kind: "fix", title: `${code} still shows in progress`, action: { label: "Add the final grade", href: FIX_COURSES } }
  if (row.reason.startsWith("Dated ")) return { ...at, kind: "fix", title: `${code}: check its term`, action: { label: "Fix the term", href: FIX_COURSES } }
  if (row.reason.startsWith("Withdrawn")) return { ...at, kind: "warning", title: `${code} withdrawn: no credit`, action: null }
  // A later registration is normal and counts by itself.
  return null
}

export function auditItems(audit: StudentAudit, leftOut: LeftOut[], tracking: TrackingProgram[]): AuditItem[] {
  const names = new Map(audit.programs.map((p) => [p.programId, shortProgramName(p.programName)]))
  const drafts: Draft[] = []

  for (const u of audit.unknowns) {
    const program = { id: u.programId, name: names.get(u.programId) ?? u.programId }
    for (const reason of u.reasons) {
      const draft = fromReason(reason, program, u.requirementKey, u.name.replace(/\s*\(derived from model plan\)/i, ""))
      if (draft) drafts.push(draft)
    }
  }
  for (const p of audit.programs) {
    const name = names.get(p.programId)!
    for (const c of p.caveats) drafts.push({ kind: "warning", title: caveatTitle(c, name), detail: c.message, programId: p.programId, requirementId: null, identity: c.message, action: null })
    const unknown =
      p.totals.required.credits === null
        ? { title: `Total credits for ${name} unknown`, detail: "The total credits this program needs couldn't be worked out from the catalog." }
        : p.totals.remaining.credits === null
          ? { title: `Credits left for ${name} unknown`, detail: "The credits still to take couldn't be worked out: a requirement doesn't state its credits." }
          : null
    if (unknown) drafts.push({ kind: "warning", ...unknown, programId: p.programId, requirementId: null, identity: unknown.detail, action: null })
  }
  for (const row of leftOut) {
    const draft = fromLeftOut(row)
    if (draft) drafts.push(draft)
  }
  for (const t of tracking) {
    for (const m of t.milestones) {
      if (m.status !== "not_met" && m.status !== "at_risk" && m.status !== "unknown") continue
      const at = { programId: t.programId, requirementId: m.id, detail: `${m.description} (due ${m.deadlineTerm}). ${m.reason}`, identity: `${m.deadlineTerm} ${m.description}` }
      drafts.push(
        m.status === "not_met"
          ? { ...at, kind: "fix", title: `Critical Tracking: ${m.description}`, action: { label: "See your plan", href: "/plan?view=breakdown" } }
          : m.status === "at_risk"
            ? { ...at, kind: "warning", title: `Due ${m.deadlineTerm}: ${m.description}`, action: null }
            : { ...at, kind: "warning", title: `Couldn't check: ${m.description}`, action: null, stays: true }
      )
    }
  }

  // The same sentence from two programs is one item.
  const seen = new Map<string, Draft>()
  for (const d of drafts) {
    const same = `${d.kind}|${d.identity}`
    const first = seen.get(same)
    if (!first) seen.set(same, d)
    else if (first.programId !== d.programId) seen.set(same, { ...first, programId: null, requirementId: null })
  }

  const order = audit.programs.map((p) => p.programId)
  const rank = (d: Draft) => (d.kind === "fix" ? 0 : 1000) + (d.programId ? order.indexOf(d.programId) + 1 : 0)
  return [...seen.values()]
    .sort((a, b) => rank(a) - rank(b))
    .map(({ identity, ...d }) => ({ ...d, title: clip(d.title), key: key({ ...d, identity }) }))
}
