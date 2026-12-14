import "server-only"
import type { Catalog } from "@/lib/engines/schemas/catalog"
import { compareTerms, type Term } from "@/lib/engines/schemas/common"
import type { AcademicRecord } from "@/lib/engines/schemas/record"
import { following } from "@/lib/server/plan-balance"
import { codeOfTerm } from "@/lib/terms"
import type { PlanHistoryTerm, PlanView } from "@/lib/api/types"

export function termName(t: Term) {
  return `${t.season.charAt(0).toUpperCase()}${t.season.slice(1)} ${t.year}`
}

/**
 * Terms from the first UF term through the current one, as the record has
 * them, and the credit from before (transfer, dual enrollment, exams), so the
 * plan reads from the student's first semester to graduation.
 */
export function ufTimeline(record: AcademicRecord, catalog: Catalog, early: Record<string, string> = {}): { history: PlanHistoryTerm[]; earlier: PlanView["earlier"] } {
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
