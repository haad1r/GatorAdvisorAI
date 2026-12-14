import type { AdvisorStatus, CourseEligibility, DegreeAudit, PlanView, SourceReference, TrackingResult } from "@/lib/api/types"

/*
 * The Fact Pack: what the engines said, as short sentences with one status
 * each. The model picks from these by id, and the student reads this text as it is.
 * Grades, GPA values, names and record ids are left out.
 */

/* `required`: the answer shows this fact even if the model doesn't pick it. */
export type Draft = { status: AdvisorStatus; text: string; sources?: SourceReference[]; required?: true }

/** Most facts one tool may add. */
const MAX_PER_TOOL = 60

const GRADE = "(?:A-|B\\+|B-|C\\+|C-|D\\+|D-|WF|NG|A|B|C|D|E|S|U|W|I)"
const GRADE_IN_PARENS = new RegExp(`\\s*\\(${GRADE}\\)`, "g")
const A_GRADE_OF = new RegExp(`\\ban? ${GRADE} grade\\b`, "g")

export function redactAcademic(text: string) {
  return text
    .replace(/UF GPA \d+(?:\.\d+)?/g, "UF GPA (value not shared)")
    .replace(GRADE_IN_PARENS, "")
    .replace(A_GRADE_OF, "a grade")
}

function cap(facts: Draft[]): Draft[] {
  const clean = facts.map((f) => ({ ...f, text: redactAcademic(f.text).replace(/\s+/g, " ").trim() }))
  if (clean.length <= MAX_PER_TOOL) return clean
  return [...clean.slice(0, MAX_PER_TOOL), { status: "info", text: "More items are not listed here. Open the matching page to see them." }]
}

const LABEL = { met: "Met", in_progress: "In progress", not_met: "Not met", at_risk: "At risk", upcoming: "Upcoming, not due yet", unknown: "Unknown" } as const
const PRIORITY = ["not_met", "not_eligible", "at_risk", "unknown", "pending", "in_progress", "upcoming", "met", "eligible"]
/** Problems before what's done. Statuses not listed (plain information) stay first. */
export const byPriority = <T extends { status: string }>(list: T[]) => [...list].sort((a, b) => PRIORITY.indexOf(a.status) - PRIORITY.indexOf(b.status))

export function auditFacts(audit: DegreeAudit): Draft[] {
  const { program, credits } = audit
  const facts: Draft[] = [
    {
      status: "info",
      text:
        `Degree audit for ${program.name}, catalog ${program.catalogYear}: ${credits.earned} credits earned, ${credits.inProgress} in progress` +
        (credits.required === null ? ", total credits required unknown" : `, ${credits.required} required by the program`) +
        (credits.remaining === null ? ", credits still to take unknown" : `, ${credits.remaining} still to take`) +
        ".",
    },
    // What the audit couldn't check beyond single requirements (those carry their own reason below).
    // They come first so the cap can never drop them.
    ...audit.unknowns.filter((u) => u.requirementId === null).slice(0, 10).map((u): Draft => ({ status: "unknown", text: `Unknown: ${u.message}` })),
  ]
  for (const r of byPriority(audit.requirements)) {
    const sources = r.sources
    const amount =
      r.needed.credits !== null
        ? ` Credits: ${r.earned.credits} of ${r.needed.credits}.`
        : r.needed.courses !== null
          ? ` Courses: ${r.earned.courses} of ${r.needed.courses}.`
          : ""
    facts.push({ status: r.status, text: `Requirement "${r.title}": ${LABEL[r.status]}.${amount} ${r.reason}`, sources })
    if (r.status === "met") continue
    const done = r.counted.filter((c) => !c.inProgress).map((c) => c.courseCode)
    const current = r.counted.filter((c) => c.inProgress).map((c) => c.courseCode)
    if (done.length) facts.push({ status: "met", text: `Completed courses counted toward "${r.title}": ${done.join(", ")}.`, sources })
    if (current.length) facts.push({ status: "in_progress", text: `Courses in progress counted toward "${r.title}": ${current.join(", ")}.`, sources })
    if (r.stillToTake.length)
      facts.push({ status: r.status === "unknown" ? "unknown" : "not_met", text: `Options still open for "${r.title}": ${r.stillToTake.join("; ")}.`, sources })
  }
  return cap(facts)
}

export function trackingFacts(tracking: TrackingResult): Draft[] {
  if (!tracking.milestones.length) return [{ status: "unknown", text: "Unknown: there are no Critical Tracking milestones for this major." }]
  const line = (m: TrackingResult["milestones"][number]) =>
    `semester ${m.semester}, due by ${m.deadlineTerm}: ${m.description}. Status: ${LABEL[m.status]}. ${m.reason}`
  const next = tracking.nextDeadline
  return cap([
    ...(next ? [{ status: next.status, text: `Next Critical Tracking deadline, ${line(next)}`, sources: next.sources }] : []),
    ...byPriority(tracking.milestones.filter((m) => m.id !== next?.id)).map((m): Draft => ({ status: m.status, text: `Critical Tracking, ${line(m)}`, sources: m.sources })),
  ])
}

const ELIGIBILITY = {
  eligible: "Eligible",
  pending: "Pending: possible only if your current courses are passed",
  not_eligible: "Not eligible",
  unknown: "Unknown: the engine can't decide",
}
const TAKEN = { passed: "passed", in_progress: "in progress", no_grade: "completed with no grade recorded", not_passed: "attempted but not passed" }

export function eligibilityFacts(code: string, e: CourseEligibility, sources: SourceReference[]): Draft[] {
  const taken = e.taken ? ` Your record shows ${code} as ${TAKEN[e.taken]}.` : ""
  return cap([{ status: e.status, text: `${code} for ${e.term}: ${ELIGIBILITY[e.status]}. ${e.reasons.join(" ")}${taken} ${e.offering}`, sources, required: true }])
}

export function planFacts(plan: PlanView, saved: boolean): Draft[] {
  const outcome = plan.status === "feasible" ? "the planner found a workable order" : "the planner could not fit every requirement"
  return cap([
    {
      status: "info",
      text: `${saved ? "Your saved plan choices" : "A draft plan with default choices"}, ${plan.program.name}, target ${plan.targetTerm}: ${outcome}. ${plan.credits.planned} credits planned. Nothing was saved or changed.`,
    },
    ...plan.blockers.slice(0, 5).map((b): Draft => ({ status: "not_met", text: `Plan blocker: ${b}` })),
    ...plan.terms
      .filter((t) => t.courses.length)
      .map((t): Draft => ({ status: "info", text: `Planned for ${t.term}, ${t.credits} credits: ${t.courses.map((c) => c.label).join(", ")}.` })),
    ...plan.unplaced.slice(0, 5).map((u): Draft => ({ status: "unknown", text: `Not placed in the plan: ${u.label}. ${u.reasons.join(" ")}` })),
    ...plan.issues.slice(0, 6).map((i): Draft => ({ status: "unknown", text: `Plan item to check: ${i.message}` })),
    ...plan.assumptions.slice(0, 4).map((a): Draft => ({ status: "info", text: `Plan assumption: ${a}` })),
    { status: "info", text: `The plan does not cover: ${plan.notIncluded.join(" ")}` },
  ])
}

const longDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" })
const spoken = (iso: string) => longDay.format(new Date(`${iso}T12:00:00Z`))

type Dated = { term: string; session: string; label: string; starts: string; ends: string | null }

/** UF's official dates for this term and the next, one fact each, upcoming ones marked. */
export function calendarFacts(
  { today, current, dates, missing = [] }: { today: string; current: string; dates: Dated[]; missing?: string[] },
  source: SourceReference
): Draft[] {
  if (!dates.length) return [{ status: "unknown", text: "Unknown: UF's dates for this term aren't on file. Check the UF catalog's dates and deadlines page." }]
  const sources = [source]
  return cap([
    { status: "info", text: `The current term is ${current}, by UF's academic calendar. These dates are a copy: check the UF catalog's dates and deadlines page before relying on one.`, sources },
    ...missing.map((term): Draft => ({ status: "unknown", text: `Unknown: UF's dates for ${term} aren't on file. Check the UF catalog's dates and deadlines page.` })),
    ...dates.map((d): Draft => {
      const when = d.ends ? `${spoken(d.starts)} to ${spoken(d.ends)}` : spoken(d.starts)
      const prefix = /^(Fall|Spring|Summer)(?: [ABC](?:\/[ABC])*)?: /.exec(d.label)
      const what = prefix ? `${d.term}${d.session ? ` ${d.session}` : ""}: ${d.label.slice(prefix[0].length)}` : `${d.label} (${d.term})`
      return { status: (d.ends ?? d.starts) >= today ? "upcoming" : "info", text: `${what}, ${when}.`, sources }
    }),
  ])
}
