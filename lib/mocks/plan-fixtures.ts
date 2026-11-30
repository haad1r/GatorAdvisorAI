import type { PlanCourse, PlanRequest, PlanView, ProgramOutlook, WhatIfRequest, WhatIfView } from "@/lib/api/types"
import { regularTerms, termIndex } from "@/lib/plan"
import { programsFixture } from "./fixtures"

/* A made-up plan for the mock student. It honours the choices (end term, cap, locks); it doesn't schedule for real. */

export const planTermOptions = regularTerms("Spring 2027", 12)
export const planDefaults: PlanRequest = { targetTerm: "Spring 2029", creditCap: 15, summer: false, locks: [] }

const course = (courseCode: string, title: string, over: Partial<PlanCourse> = {}): PlanCourse => ({
  courseCode, label: `${courseCode.slice(0, 3)} ${courseCode.slice(3)}`, title, credits: 3, why: "requirement",
  fills: ["Major Core"], locked: false, offering: "historical", deadline: null, notes: [], ...over,
})

const CATALOG = [
  course("COP3530", "Data Structures and Algorithm", { offering: "confirmed", why: "tracking", deadline: "Fall 2028" }),
  course("CDA3101", "Introduction to Computer Organization", { offering: "confirmed" }),
  course("CEN3031", "Introduction to Software Engineering"),
  course("COP4600", "Operating Systems", { why: "tracking", deadline: "Spring 2029" }),
  course("CIS4301", "Information and Database Systems", { offering: "unconfirmed", notes: ["Whether this course is offered then isn't confirmed."] }),
  course("COP4020", "Programming Language Concepts"),
]

export function mockPlan(request: PlanRequest): PlanView {
  const terms = planTermOptions.filter((t) => termIndex(t) <= termIndex(request.targetTerm))
  const perTerm = Math.floor(request.creditCap / 3)
  const locked = new Map(request.locks.map((l) => [l.courseCode, l.term]))
  const free = CATALOG.filter((c) => !locked.has(c.courseCode!))
  const out = terms.map((term) => {
    // A lock on a course outside this small catalog (e.g. added from Recommendations) is shown as a plain course.
    const extra = request.locks.filter((l) => l.term === term && !CATALOG.some((c) => c.courseCode === l.courseCode)).map((l) => course(l.courseCode, "Added from recommendations"))
    const pinned = [...CATALOG.filter((c) => locked.get(c.courseCode!) === term), ...extra].map((c) => ({ ...c, locked: true, why: "locked" as const }))
    const courses = [...pinned, ...free.splice(0, Math.max(0, Math.min(2, perTerm - pinned.length)))]
    return { term, credits: courses.length * 3, creditCap: request.creditCap, courses }
  })
  const feasible = free.length === 0
  return {
    status: feasible ? "feasible" : "infeasible",
    program: { id: "ugeng-cps_bscs", name: "Computer Science" },
    targetTerm: request.targetTerm,
    terms: out,
    blockers: feasible ? [] : [`${free.length} required courses have no room before ${request.targetTerm}.`],
    unplaced: free.map((c) => ({ label: c.label, reasons: ["No term has room under the credit limit."] })),
    assumptions: ["Every current and planned course is assumed passed."],
    issues: [{ severity: "warning", message: "Whether CIS 4301 is offered in that term isn't confirmed.", term: null }],
    notIncluded: ["Free electives: you may need more courses to reach your program's total credits.", "UF residency and upper-division credit minimums."],
    credits: { planned: out.reduce((n, t) => n + t.credits, 0), earned: 31, inProgress: 13 },
  }
}

const outlook = (programId: string, name: string, remainingCredits: number | null): ProgramOutlook => ({
  programId, name, status: remainingCredits === null ? "unknown" : "not_met", completedCredits: 31, inProgressCredits: 13, remainingCredits,
  requirements: { met: 4, inProgress: 2, notMet: 7, unknown: 2 },
})

export function mockWhatIf(request: WhatIfRequest): WhatIfView {
  const name = programsFixture.programs.find((p) => p.id === request.programId)?.name ?? request.programId
  const current = mockPlan({ ...request, locks: [] })
  return {
    baseline: [outlook("ugeng-cps_bscs", "Computer Science", 76)],
    scenario: [outlook(request.programId, name, null)],
    currentPlan: current,
    scenarioPlan: { ...current, program: { id: request.programId, name } },
    coursesAdded: ["PSY 2012", "STA 2023"],
    coursesDropped: ["COP 4600"],
    caveats: ["Credits still needed are unknown where a requirement doesn't state them."],
  }
}
