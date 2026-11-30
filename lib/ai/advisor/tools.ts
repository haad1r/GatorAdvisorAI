import "server-only"
import { z } from "zod"
import { toDisplayCode } from "@/lib/engines"
import { studentRecord } from "@/lib/server/academic"
import { toDegreeAudit, toTrackingView } from "@/lib/server/audit-view"
import { courseEligibility } from "@/lib/server/eligibility"
import { getEngine } from "@/lib/server/engine"
import { buildPlan, planResponse } from "@/lib/server/plan"
import type { SourceReference } from "@/lib/api/types"
import { auditFacts, eligibilityFacts, planFacts, trackingFacts, type Draft } from "./facts"

/*
 * The allow-list. Every tool is read-only and runs for the signed-in student:
 * the id is passed in by the server, and no tool has an argument that could
 * name another student. Unknown tools and extra arguments are refused.
 */

const None = z.strictObject({})
const Course = z.strictObject({ courseCode: z.string().trim().regex(/^[A-Za-z]{3} ?\d{4}[A-Za-z]?$/) })

export type ToolCall =
  | { name: "get_degree_audit" | "get_critical_tracking" | "get_plan" }
  | { name: "check_course_eligibility"; courseCode: string }

export const MAX_TOOL_CALLS = 4

const NO_ARGS = { type: "object", properties: {} }
export const TOOL_DECLARATIONS = [
  { type: "function" as const, name: "get_degree_audit", description: "The signed-in student's degree audit: requirements met, in progress, not met or unknown, and credits.", parameters: NO_ARGS },
  { type: "function" as const, name: "get_critical_tracking", description: "The student's Critical Tracking milestones and next deadline.", parameters: NO_ARGS },
  { type: "function" as const, name: "get_plan", description: "The student's semester-by-semester draft plan. Read only: it changes nothing.", parameters: NO_ARGS },
  {
    type: "function" as const,
    name: "check_course_eligibility",
    description: "Whether the student can take one course next term, and why.",
    parameters: { type: "object", properties: { courseCode: { type: "string", description: "A UF course code, e.g. COP3530" } }, required: ["courseCode"] },
  },
]

/** The requested calls that are on the allow-list with valid arguments, without repeats. */
export function allowedCalls(calls: { name: string; args: unknown }[]): ToolCall[] {
  const out = new Map<string, ToolCall>()
  for (const { name, args } of calls) {
    if (name === "check_course_eligibility") {
      const parsed = Course.safeParse(args)
      if (!parsed.success) continue
      const courseCode = parsed.data.courseCode.replace(" ", "").toUpperCase()
      out.set(`${name}:${courseCode}`, { name, courseCode })
    } else if ((name === "get_degree_audit" || name === "get_critical_tracking" || name === "get_plan") && None.safeParse(args).success) {
      out.set(name, { name })
    }
  }
  return [...out.values()].slice(0, MAX_TOOL_CALLS)
}

/** Which engine results fit a question, without a model. Empty means the records can't answer it. */
export function routeQuestion(question: string): ToolCall[] {
  const calls: { name: string; args: unknown }[] = []
  // "for 2027" is a year, not a course.
  for (const [code] of question.matchAll(/\b(?!(?:for|the|and|due|are|has) )[a-z]{3} ?\d{4}[a-z]?\b/gi))
    calls.push({ name: "check_course_eligibility", args: { courseCode: code } })
  const add = (pattern: RegExp, name: string) => {
    if (pattern.test(question)) calls.push({ name, args: {} })
  }
  add(/\b(tracking|on track|milestones?|deadlines?)\b/i, "get_critical_tracking")
  add(/\b(plan|schedule|next (semester|term|fall|spring)|take next)\b/i, "get_plan")
  add(/\b(audit|requirements?|credits?|left|remaining|degree|gen ?ed|major|progress|graduat\w*)\b/i, "get_degree_audit")
  return allowedCalls(calls)
}

async function reason(response: Response) {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
  return body?.error?.message ?? "Your record couldn't be read."
}

const sourceView = (s: { label: string; url?: string | null; fetchedAt?: string | null }): SourceReference => ({
  label: s.label,
  url: s.url ?? "",
  fetchedAt: s.fetchedAt ?? "",
})

const WHAT = { get_degree_audit: "your degree audit", get_critical_tracking: "your Critical Tracking", get_plan: "your plan" }

/** Runs the calls against the real engines for this student only. A tool that can't answer yields an unknown fact. */
export async function runTools(userId: string, calls: ToolCall[]): Promise<{ facts: Draft[]; recordVersion: number | null }> {
  const facts: Draft[] = []
  let recordVersion: number | null = null
  const cannot = async (what: string, response: Response) => {
    facts.push({ status: "unknown", text: `Unknown: ${what} isn't available. ${await reason(response)}` })
  }

  for (const call of calls) {
    try {
      if (call.name === "check_course_eligibility") {
        const code = toDisplayCode(call.courseCode.toLowerCase())
        const result = await courseEligibility(userId, call.courseCode)
        if ("response" in result) await cannot(`eligibility for ${code}`, result.response)
        else {
          recordVersion = Number(result.recordVersion)
          facts.push(...eligibilityFacts(code, result.body, result.sources.map(sourceView)))
        }
        continue
      }
      const student = await studentRecord(userId)
      if ("response" in student) {
        await cannot(WHAT[call.name], student.response)
        continue
      }
      recordVersion = Number(student.record.recordVersion)
      const engine = getEngine()
      if (call.name === "get_degree_audit") {
        facts.push(...auditFacts(toDegreeAudit(engine.audit(student.record), student.record, student.leftOut, new Date())))
      } else if (call.name === "get_critical_tracking") {
        facts.push(...trackingFacts(toTrackingView(engine.tracking(student.record), student.record.programs[0].programId)))
      } else {
        const saved = await planResponse(userId)
        if ("response" in saved) await cannot(WHAT.get_plan, saved.response)
        else if (saved.data.plan) facts.push(...planFacts(saved.data.plan, true))
        else {
          const built = buildPlan(student.record, saved.data.defaults)
          if ("response" in built) await cannot("a draft plan", built.response)
          else facts.push(...planFacts(built.view, false))
        }
      }
    } catch {
      facts.push({ status: "unknown", text: "Unknown: part of your record couldn't be checked." })
    }
  }
  return { facts, recordVersion }
}
