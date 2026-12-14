import type {
  BreakdownMilestone,
  BreakdownRequirement,
  PlanBreakdown,
  PlanCheckItem,
  PlanEstimate,
  PlanCourse,
  PlanMoveOption,
  PlanSwapOption,
  PlanRequest,
  PlanTerm,
  PlanView,
  ProgramList,
  ProgramOutlook,
  WhatIfRequest,
  WhatIfView,
} from "@/lib/api/types"
import { regularTerms, termIndex, ufCredits } from "@/lib/plan"
import { programsFixture } from "./fixtures"
import { trackingFixture } from "./audit-fixtures"

/*
 * A small planner for the mock student, so /plan behaves like the real one
 * signed out: even fall and spring loads up to the cap, summers near 6 credits,
 * prerequisites in order, pins, swaps and the fit check. The courses are
 * made up from the CS catalog; nothing here is a real student's plan.
 */

export const planTermOptions = regularTerms("Spring 2027", 12)
export const planDefaults: PlanRequest = { targetTerm: "Spring 2029", targetMode: "earliest", creditCap: 15, summer: false, locks: [], prefer: [], removed: [] }

type Season = "Spring" | "Summer" | "Fall"
type MockCourse = {
  code: string
  title: string
  credits: number
  pre?: string[]
  seasons?: Season[]
  deadline?: string
  fills: string
  why?: PlanCourse["why"]
  coreq?: string
  /** Another course that can fill the same requirement. */
  choice?: string
}

const ALL: Season[] = ["Spring", "Summer", "Fall"]
const REGULAR: Season[] = ["Spring", "Fall"]

const CORE: MockCourse[] = [
  { code: "COT3100", title: "Applications of Discrete Structures", credits: 3, seasons: ALL, deadline: "Fall 2027", fills: "Critical Tracking", why: "tracking" },
  { code: "MAS3114", title: "Computational Linear Algebra", credits: 3, seasons: ALL, fills: "Foundational math" },
  { code: "PHY2049", title: "Physics with Calculus 2", credits: 3, seasons: ALL, fills: "Foundational science", coreq: "PHY2049L" },
  { code: "PHY2049L", title: "Laboratory for Physics with Calculus 2", credits: 1, seasons: ALL, fills: "Foundational science", why: "corequisite" },
  { code: "COP3530", title: "Data Structures and Algorithm", credits: 3, pre: ["COP3503C", "COT3100"], seasons: REGULAR, deadline: "Spring 2028", fills: "Critical Tracking", why: "tracking" },
  { code: "CDA3101", title: "Introduction to Computer Organization", credits: 3, pre: ["COP3503C"], seasons: REGULAR, fills: "Computing core" },
  { code: "EEL3701C", title: "Digital Logic and Computer Systems", credits: 4, seasons: REGULAR, fills: "Computing core" },
  { code: "ENC3246", title: "Professional Communication for Engineers", credits: 3, seasons: ALL, fills: "Writing requirement", choice: "writing" },
  { code: "PHI3681", title: "Ethics, Data, and Technology", credits: 3, seasons: ALL, fills: "Humanities" },
  { code: "CEN3031", title: "Introduction to Software Engineering", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Computing core" },
  { code: "COP4600", title: "Operating Systems", credits: 3, pre: ["COP3530", "CDA3101"], seasons: REGULAR, fills: "Computing core" },
  { code: "COP4020", title: "Programming Language Concepts", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Computing core" },
  { code: "CIS4301", title: "Information and Database Systems 1", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Computing core" },
  { code: "CNT4007", title: "Computer Network Fundamentals", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Computing core" },
  { code: "COP4533", title: "Algorithm Abstraction and Design", credits: 3, pre: ["COP3530", "COT3100"], seasons: REGULAR, fills: "Computing core" },
  { code: "CAP4630", title: "Artificial Intelligence", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Technical electives", choice: "tech" },
  { code: "EGN4951", title: "Integrated Product and Process Design 2", credits: 3, pre: ["CEN3031"], seasons: ["Spring"], fills: "Senior design" },
]

/** Options for a requirement with a choice, by group. The first listed is the default pick. */
const CHOICES: Record<string, MockCourse[]> = {
  writing: [
    CORE.find((c) => c.code === "ENC3246")!,
    { code: "ENC2210", title: "Technical Writing", credits: 3, seasons: ALL, fills: "Writing requirement", choice: "writing" },
    { code: "SPC2608", title: "Introduction to Public Speaking", credits: 3, seasons: ALL, fills: "Writing requirement", choice: "writing" },
  ],
  tech: [
    CORE.find((c) => c.code === "CAP4630")!,
    { code: "CAP4770", title: "Introduction to Data Science", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Technical electives", choice: "tech" },
    { code: "CEN4721", title: "Human-Computer Interaction", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Technical electives", choice: "tech" },
    { code: "CIS4930", title: "Special Topics in CISE", credits: 3, pre: ["COP3530"], seasons: REGULAR, fills: "Technical electives", choice: "tech" },
  ],
}

/** Hours the catalog describes in words, spread over the lightest terms like the real planner. */
const HOURS = { label: "Interdisciplinary electives (described in the catalog's words)", credits: 9, group: "ugeng-cps_bscs/interdisciplinary-electives" }

/** A minor's courses, for the fit check: Mathematics adds these on top of the CS plan. */
const MINOR_COURSES: MockCourse[] = [
  { code: "MAS4105", title: "Linear Algebra 1", credits: 4, pre: ["MAS3114"], seasons: REGULAR, fills: "Mathematics minor" },
  { code: "MAA4211", title: "Advanced Calculus 1", credits: 4, seasons: REGULAR, fills: "Mathematics minor" },
  { code: "MAP2302", title: "Elementary Differential Equations", credits: 3, seasons: ALL, fills: "Mathematics minor" },
]

export const minorsFixture: ProgramList = {
  catalogYears: ["2026-2027"],
  programs: [
    { id: "uglas-mat_umn", name: "Mathematics", degree: null, college: "Liberal Arts and Sciences", online: false, status: "published" },
    { id: "uglas-sta_umn", name: "Statistics", degree: null, college: "Liberal Arts and Sciences", online: false, status: "published" },
    { id: "ugbus-bus_umn", name: "Business Administration", degree: null, college: "Business", online: false, status: "published" },
  ],
}

/** The mock student is registered for one course next term; it stays there. */
const REGISTERED = [{ courseCode: "COT3100", term: "Spring 2027" }]

/** Matches courseworkFixture: Fall 2025 and Spring 2026 taken, Fall 2026 under way, AP credit before. */
const HISTORY: PlanView["history"] = [
  {
    term: "Fall 2025", status: "done", credits: 11, code: "2258", published: false,
    courses: [
      { courseCode: "COP3502C", title: "Programming Fundamentals 1", credits: 4, grade: "A", transfer: false, details: null },
      { courseCode: "MAC2311", title: "Analytic Geometry and Calculus 1", credits: 4, grade: "B+", transfer: false, details: null },
      { courseCode: "ENC1101", title: "Expository and Argumentative Writing", credits: 3, grade: "A-", transfer: false, details: null },
    ],
  },
  {
    term: "Spring 2026", status: "done", credits: 11, code: "2261", published: false,
    courses: [
      { courseCode: "COP3503C", title: "Programming Fundamentals 2", credits: 4, grade: "B", transfer: false, details: null },
      { courseCode: "MAC2312", title: "Analytic Geometry and Calculus 2", credits: 4, grade: "S", transfer: false, details: null },
      { courseCode: "CHM2045", title: "General Chemistry 1", credits: 3, grade: "B-", transfer: false, details: null },
    ],
  },
  {
    term: "Fall 2026", status: "now", credits: 13, code: "2268", published: true,
    courses: [
      { courseCode: "PHY2048", title: "Physics with Calculus 1", credits: 3, grade: null, transfer: false, details: null },
      { courseCode: "PHY2048L", title: "Laboratory for Physics with Calculus 1", credits: 1, grade: null, transfer: false, details: null },
      { courseCode: "ECO2013", title: "Principles of Macroeconomics", credits: 3, grade: null, transfer: false, details: null },
      { courseCode: "PHI1680", title: "Ethics, Data, and Technology", credits: 3, grade: null, transfer: false, details: null },
      { courseCode: "HUM2305", title: "What Is the Good Life", credits: 3, grade: null, transfer: false, details: null },
    ],
  },
]

const SUMMER_STEPS = [6, 9, 12]
const LIGHT_SUMMER = 6
const label = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`
const seasonOf = (term: string) => term.split(" ")[0] as Season
const sum = (xs: { credits: number }[]) => xs.reduce((n, x) => n + x.credits, 0)

function termsTo(target: string, summer: boolean, summerTerms?: string[]) {
  const out: string[] = []
  for (const t of regularTerms("Spring 2027", 24)) {
    if (termIndex(t) > termIndex(target)) break
    const summerTerm = `Summer ${t.split(" ")[1]}`
    if (summer && t.startsWith("Fall") && (!summerTerms || summerTerms.includes(summerTerm))) out.push(summerTerm)
    out.push(t)
  }
  return out
}

function coursesFor(request: PlanRequest, extra: MockCourse[]) {
  const prefer = request.prefer ?? []
  const removed = new Set(request.removed ?? [])
  const picked = CORE.map((c) => {
    if (!c.choice) return c
    const options = CHOICES[c.choice]
    return options.find((o) => prefer.includes(o.code)) ?? options[0] ?? c
  }).filter((c) => !removed.has(c.code))
  const known = new Map([...picked, ...Object.values(CHOICES).flat(), ...extra].map((c) => [c.code, c]))
  // A pin on a course outside this list (added from Recommendations or the Add dialog) is its own course.
  const added = request.locks
    .filter((l) => !picked.some((c) => c.code === l.courseCode) && !extra.some((c) => c.code === l.courseCode))
    .map((l): MockCourse => known.get(l.courseCode) ?? { code: l.courseCode, title: "Added by you", credits: 3, seasons: ALL, fills: "" })
  return [...picked, ...extra, ...added.filter((c) => !removed.has(c.code))]
}

const DEFINED = new Map([...CORE, ...Object.values(CHOICES).flat()].map((c) => [c.code, c]))

/** Planned courses that need a removed one first, directly or through another, mapped to it. */
function blockedBy(removed: string[], code: string, seen = new Set<string>()): string[] {
  if (seen.has(code)) return []
  seen.add(code)
  return [...new Set((DEFINED.get(code)?.pre ?? []).flatMap((p) => (removed.includes(p) ? [p] : blockedBy(removed, p, seen))))]
}

type Attempt = {
  terms: PlanTerm[]
  unplaced: MockCourse[]
  hoursLeft: number
  conflicts: { code: string; message: string; term?: string }[]
  missed: MockCourse[]
}

/** A minor's courses fill the interdisciplinary hours, as the CS catalog allows. */
const sharedFor = (extra: MockCourse[]) => Math.min(HOURS.credits, extra.reduce((n, c) => n + c.credits, 0))

function attempt(request: PlanRequest, target: string, fallSpring: number, summerCap: number, extra: MockCourse[]): Attempt {
  const courses = coursesFor(request, extra)
  // Held classes stay where they are, like the server: placed first, but shown as the planner's.
  const taken = new Set([...request.locks.map((l) => l.courseCode), ...(request.removed ?? [])])
  const hold = (request.hold ?? []).filter((h) => !taken.has(h.courseCode))
  const pins = new Map([...REGISTERED, ...hold, ...request.locks].map((l) => [l.courseCode, l.term]))
  const termList = termsTo(target, request.summer, request.summerTerms)
  const capOf = (t: string) => Math.max(sum(courses.filter((c) => pins.get(c.code) === t)), seasonOf(t) === "Summer" ? summerCap : fallSpring)
  const placed = new Map<string, string>()
  const credits = new Map(termList.map((t) => [t, 0]))
  for (const c of courses) {
    const t = pins.get(c.code)
    if (!t || !termList.includes(t)) continue
    placed.set(c.code, t)
    credits.set(t, credits.get(t)! + c.credits)
  }
  const before = (code: string, t: string) => placed.has(code) && termIndex(placed.get(code)!) < termIndex(t)
  const ready = (c: MockCourse, t: string) => (c.pre ?? []).every((p) => before(p, t) || !courses.some((x) => x.code === p))
  for (const t of termList) {
    for (const c of courses) {
      if (placed.has(c.code) || !(c.seasons ?? ALL).includes(seasonOf(t)) || !ready(c, t)) continue
      // A lab goes in with its lecture, never on its own.
      if (courses.some((x) => x.coreq === c.code && !placed.has(x.code))) continue
      const partner = c.coreq ? courses.find((x) => x.code === c.coreq && !placed.has(x.code)) : undefined
      const need = c.credits + (partner?.credits ?? 0)
      if (credits.get(t)! + need > capOf(t)) continue
      placed.set(c.code, t)
      if (partner) placed.set(partner.code, t)
      credits.set(t, credits.get(t)! + need)
    }
  }
  const chosenFor = new Map(request.locks.filter((l) => l.forHours === HOURS.group).map((l) => [l.courseCode, l.forHours!]))
  const chosenCredits = courses.filter((c) => chosenFor.has(c.code)).reduce((n, c) => n + c.credits, 0)
  let hoursLeft = Math.max(0, HOURS.credits - sharedFor(extra) - chosenCredits)
  const hoursIn = new Map<string, number>()
  while (hoursLeft > 0) {
    const piece = Math.min(3, hoursLeft)
    const open = termList.filter((t) => capOf(t) - credits.get(t)! >= piece)
    if (!open.length) break
    const t = open.reduce((a, b) => (capOf(b) - credits.get(b)! > capOf(a) - credits.get(a)! ? b : a))
    hoursIn.set(t, (hoursIn.get(t) ?? 0) + piece)
    credits.set(t, credits.get(t)! + piece)
    hoursLeft -= piece
  }

  const conflicts = request.locks.flatMap((l) => {
    const c = courses.find((x) => x.code === l.courseCode)
    if (!c) return []
    if (!termList.includes(l.term)) return [{ code: c.code, message: `${label(c.code)} is pinned to ${l.term}, outside this plan's terms.` }]
    // Prerequisites outside this list are already taken (COP 3503C).
    const missing = (c.pre ?? []).filter((p) => courses.some((x) => x.code === p) && !before(p, l.term))
    if (missing.length) return [{ code: c.code, term: l.term, message: `${label(c.code)} is pinned to ${l.term}, but its requisites won't be met then: Prerequisite not met: ${missing.map(label).join("; ")}.` }]
    if (!(c.seasons ?? ALL).includes(seasonOf(l.term))) return [{ code: c.code, message: `${label(c.code)} is pinned to ${l.term}, but isn't in that term's published schedule.`, term: l.term }]
    return []
  })
  const missed = courses.filter((c) => c.deadline && (!placed.has(c.code) || termIndex(placed.get(c.code)!) > termIndex(c.deadline)))

  const unlocks = (code: string) => {
    const seen = new Set<string>()
    const walk = (x: string) => {
      for (const d of courses)
        if ((d.pre ?? []).includes(x) && placed.has(d.code) && !seen.has(d.code)) {
          seen.add(d.code)
          walk(d.code)
        }
    }
    walk(code)
    return seen.size
  }
  const terms: PlanTerm[] = termList.map((t) => {
    const here = courses.filter((c) => placed.get(c.code) === t)
    const list: PlanCourse[] = here.map((c) => {
      const registered = REGISTERED.some((r) => r.courseCode === c.code && r.term === t)
      const pinned = request.locks.some((l) => l.courseCode === c.code && l.term === t) && !registered
      const options = c.choice ? CHOICES[c.choice].filter((o) => o.code !== c.code && !placed.has(o.code)).map((o) => ({ courseCode: o.code, title: o.title })) : []
      return {
        courseCode: c.code,
        label: label(c.code),
        title: c.title,
        credits: c.credits,
        why: pinned ? "locked" : (c.why ?? "requirement"),
        fills: c.fills ? [c.fills] : [],
        locked: pinned,
        offering: termIndex(t) <= termIndex("Spring 2027") ? "confirmed" : "historical",
        deadline: c.deadline ?? null,
        notes: [],
        unlocks: unlocks(c.code),
        options,
        takeWith: c.coreq && placed.get(c.coreq) === t ? [c.coreq] : courses.filter((x) => x.coreq === c.code && placed.get(x.code) === t).map((x) => x.code),
        removable: true,
        blockedBy: blockedBy(request.removed ?? [], c.code),
        requirement: chosenFor.has(c.code) ? "Interdisciplinary electives" : c.fills || (pinned ? "Your pick" : null),
        registered,
        hoursFor: chosenFor.get(c.code) ?? null,
        details: null,
      }
    })
    const hours = hoursIn.get(t)
    if (hours)
      list.push({
        courseCode: null, label: HOURS.label, title: null, credits: hours, why: "placeholder", fills: ["Interdisciplinary electives"], locked: false,
        offering: "confirmed", deadline: null, notes: ["The catalog describes these in words; pick courses with your advisor."], unlocks: 0, options: [], takeWith: [], removable: false,
        blockedBy: [], requirement: "Interdisciplinary electives", registered: false, hoursFor: HOURS.group, details: null,
      })
    // Spring 2027 is the term with a published schedule, where class details can be entered.
    return { term: t, credits: sum(list), creditCap: capOf(t), summer: seasonOf(t) === "Summer", courses: list, code: t === "Spring 2027" ? "2271" : null }
  })
  return { terms, unplaced: courses.filter((c) => !placed.has(c.code)), hoursLeft, conflicts, missed }
}

const fits = (a: Attempt) => !a.unplaced.length && !a.hoursLeft && !a.conflicts.length && !a.missed.length

function earliest(request: PlanRequest, extra: MockCourse[]) {
  return planTermOptions.find((t) => fits(attempt(request, t, request.creditCap, request.summer ? LIGHT_SUMMER : 0, extra))) ?? null
}

function balanced(request: PlanRequest, target: string, steps: number[], extra: MockCourse[]): Attempt | null {
  const front = attempt(request, target, request.creditCap, steps[steps.length - 1], extra)
  if (!fits(front)) return null
  const regular = front.terms.filter((t) => !t.summer).length
  const summers = front.terms.length - regular
  const total = sum(front.terms)
  for (const s of steps)
    for (let c = Math.max(Math.min(12, request.creditCap), Math.ceil((total - s * summers) / regular)); c <= request.creditCap; c++) {
      const a = attempt(request, target, c, s, extra)
      if (fits(a)) return a
    }
  return front
}

type MockRequirement = { id: string; name: string; needed: number; fills: string[]; done?: string[]; now?: string[]; note?: string }

/** The mock CS degree by requirement; done and in-progress courses match HISTORY. */
const CS_REQUIREMENTS: MockRequirement[] = [
  { id: "programming", name: "Programming", needed: 8, fills: [], done: ["COP3502C", "COP3503C"] },
  { id: "foundational-math", name: "Foundational math", needed: 11, fills: ["Foundational math"], done: ["MAC2311", "MAC2312"] },
  { id: "foundational-science", name: "Foundational science", needed: 11, fills: ["Foundational science"], done: ["CHM2045"], now: ["PHY2048", "PHY2048L"] },
  { id: "computing-core", name: "Computing core", needed: 31, fills: ["Critical Tracking", "Computing core"] },
  { id: "technical-electives", name: "Technical electives", needed: 3, fills: ["Technical electives"] },
  { id: "writing", name: "Writing requirement", needed: 3, fills: ["Writing requirement"] },
  { id: "senior-design", name: "Senior design", needed: 3, fills: ["Senior design"] },
  { id: "interdisciplinary-electives", name: "Interdisciplinary electives", needed: 9, fills: ["Interdisciplinary electives"], note: "The catalog describes these in words: courses toward a minor, or a concentration outside CISE your advisor approves." },
]
const GEN_ED: MockRequirement[] = [
  { id: "gened-composition", name: "Composition", needed: 6, fills: ["Writing requirement"], done: ["ENC1101"] },
  { id: "gened-humanities", name: "Humanities", needed: 9, fills: ["Humanities"], now: ["PHI1680", "HUM2305"] },
  { id: "gened-social", name: "Social and behavioral sciences", needed: 9, fills: [], now: ["ECO2013"] },
  { id: "gened-natural_science", name: "Natural sciences", needed: 6, fills: [], done: ["CHM2045"], now: ["PHY2048"] },
  { id: "gened-mathematics", name: "Mathematics", needed: 6, fills: [], done: ["MAC2311", "MAC2312"] },
]
const MINOR: MockRequirement = { id: "uglas-mat_umn/minor-courses", name: "Minor courses", needed: 11, fills: ["Mathematics minor"] }

function mockBreakdown(request: PlanRequest, a: Attempt, extra: MockCourse[]): PlanBreakdown {
  const taken = new Map(HISTORY.flatMap((t) => t.courses.map((c) => [c.courseCode, { ...c, term: t.term }] as const)))
  const removed = request.removed ?? []
  const row = (r: MockRequirement): BreakdownRequirement => {
    const planned = a.terms.flatMap((t) => t.courses.filter((c) => c.fills.some((f) => r.fills.includes(f))).map((c) => ({ courseCode: c.courseCode, label: c.courseCode ? label(c.courseCode) : c.label, credits: c.credits, state: "planned" as const, term: t.term })))
    const held = (codes: string[] = [], state: "done" | "now") => codes.map((code) => ({ courseCode: code, label: label(code), credits: taken.get(code)?.credits ?? 3, state, term: taken.get(code)?.term ?? null }))
    const courses = [...held(r.done, "done"), ...held(r.now, "now"), ...planned]
    const total = (state: string) => courses.filter((c) => c.state === state).reduce((n, c) => n + c.credits, 0)
    const [done, inProgress, plannedCredits] = [total("done"), total("now"), total("planned")]
    const short = Math.max(0, r.needed - done - inProgress - plannedCredits)
    return {
      id: r.id, name: r.name, needed: { credits: r.needed, courses: null }, done, inProgress, planned: plannedCredits,
      status: done >= r.needed ? "done" : short === 0 ? "covered" : "short", short: done >= r.needed ? 0 : short, note: r.note ?? null, courses,
      removed: removed.filter((code) => r.fills.includes(DEFINED.get(code)?.fills ?? "")),
    }
  }
  const credits = (rows: BreakdownRequirement[], needed: number) => ({
    needed, done: sum(rows.map((r) => ({ credits: r.done }))), inProgress: sum(rows.map((r) => ({ credits: r.inProgress }))), planned: sum(rows.map((r) => ({ credits: r.planned }))),
  })
  const cs = CS_REQUIREMENTS.map(row)
  const minor = extra.length ? [row(MINOR)] : []
  const deadlines = a.terms.flatMap((t) => t.courses.filter((c) => c.courseCode && c.deadline).map((c) => ({ courseCode: c.courseCode!, term: t.term, deadline: c.deadline! })))
  const milestones: BreakdownMilestone[] = trackingFixture.milestones.map((m) => ({
    id: m.id, semester: m.semester, dueTerm: m.deadlineTerm, description: m.description, status: m.status, reason: m.reason,
    plannedIn: deadlines.filter((d) => d.deadline === m.deadlineTerm).map((d) => ({ courseCode: d.courseCode, term: d.term, late: termIndex(d.term) > termIndex(m.deadlineTerm) })),
  }))
  const placed = new Set([...cs, ...minor].flatMap((r) => r.removed))
  return {
    programs: [
      { id: "ugeng-cps_bscs", name: "Computer Science", kind: "major", credits: credits(cs, 79), areas: [{ kind: "major", requirements: cs }] },
      ...(extra.length ? [{ id: "uglas-mat_umn", name: "Mathematics", kind: "minor" as const, credits: credits(minor, 11), areas: [{ kind: "major" as const, requirements: minor }] }] : []),
    ],
    genEd: GEN_ED.map(row),
    tracking: [{ programId: "ugeng-cps_bscs", programName: "Computer Science", milestones, nextDeadline: trackingFixture.nextDeadline?.id ?? null }],
    removedElsewhere: removed.filter((code) => !placed.has(code)),
  }
}

function view(request: PlanRequest, a: Attempt, target: string, soonest: string | null, extra: MockCourse[], suggestions: PlanView["suggestions"]): PlanView {
  const checks: PlanCheckItem[] = [
    ...a.conflicts.map((c): PlanCheckItem => ({ code: "locked_conflict", severity: "error", message: c.message, term: c.term ?? null, courseCodes: [c.code] })),
    ...a.missed.map((c): PlanCheckItem => ({ code: "deadline_unreachable", severity: "error", message: `${label(c.code)} is needed by ${c.deadline} for Critical Tracking, and the plan can't fit it in time.`, term: null, courseCodes: [c.code] })),
    ...a.unplaced.map((c): PlanCheckItem => ({ code: "credit_cap", severity: "error", message: `${label(c.code)} has no room left under the credit caps by ${target}.`, term: null, courseCodes: [c.code] })),
    ...(a.hoursLeft ? [{ code: "credit_cap", severity: "error" as const, message: `No room left for ${a.hoursLeft} credits of "${HOURS.label}" by ${target}.`, term: null, courseCodes: [] }] : []),
    { code: "prerequisite_chain", severity: "warning", message: "CIS 4301 in Fall 2028: Whether the prerequisite's minimum grade is met can't be checked from the catalog.", term: "Fall 2028", courseCodes: ["CIS4301"] },
    { code: "placeholder", severity: "info", message: `${HOURS.credits - sharedFor(extra) - a.hoursLeft} credits: ${HOURS.label}`, term: null, courseCodes: [] },
    { code: "in_progress_pending", severity: "info", message: "Every current and planned course is assumed passed, with the grade later courses require.", term: null, courseCodes: [] },
    { code: "offering_unconfirmed", severity: "info", message: "Courses in terms whose schedules aren't published are planned from past semesters, not confirmed.", term: null, courseCodes: [] },
    { code: "program_rules_not_captured", severity: "info", message: "The plan covers the listed requirements only: a degree's minimum total credits, free electives and residency rules aren't planned.", term: null, courseCodes: [] },
  ]
  const feasible = fits(a)
  const blockers = checks.filter((c) => c.severity === "error").map((c) => c.message)
  return {
    status: feasible ? "feasible" : "infeasible",
    program: { id: "ugeng-cps_bscs", name: extra.length ? "Computer Science + Mathematics" : "Computer Science" },
    targetTerm: target,
    terms: a.terms,
    blockers,
    unplaced: a.unplaced.map((c) => ({ label: label(c.code), reasons: ["No term has room under the credit limit."] })),
    assumptions: checks.filter((c) => c.severity === "info" && c.code !== "placeholder").map((c) => c.message),
    issues: checks.filter((c) => c.severity === "warning").map((c) => ({ severity: "warning", message: c.message, term: c.term })),
    notIncluded: [
      "Free electives: you may need more courses to reach your program's total credits.",
      "UF residency and upper-division credit minimums.",
      "Class times, seats, holds and permissions. A course in the plan isn't a registration guarantee.",
    ],
    credits: { planned: sum(a.terms), earned: 31, inProgress: 13, uf: ufCredits(HISTORY, sum(a.terms)) },
    targetMode: request.targetMode ?? "chosen",
    load: request.creditCap,
    earliestTerm: soonest,
    suggestions,
    room: a.terms.filter((t) => !t.summer).reduce((n, t) => n + Math.max(0, request.creditCap - t.credits), 0),
    checks,
    history: HISTORY,
    adds: (request.programs ?? []).map((id) => ({ id, name: minorsFixture.programs.find((p) => p.id === id)?.name ?? programsFixture.programs.find((p) => p.id === id)?.name ?? id, kind: minorsFixture.programs.some((p) => p.id === id) ? "minor" as const : "major" as const })),
    earlier: { credits: 9, courses: 2 },
    shared: extra.length ? { credits: sharedFor(extra), requirement: "Interdisciplinary electives", needsApproval: false } : null,
    breakdown: mockBreakdown(request, a, extra),
    programs: (request.programIds ?? ["ugeng-cps_bscs", ...(request.programs ?? [])]).map((id) => ({
      id,
      name: programName(id),
      kind: minorsFixture.programs.some((p) => p.id === id) ? ("minor" as const) : ("major" as const),
      declared: id === "ugeng-cps_bscs",
    })),
  }
}

function planWith(request: PlanRequest, extra: MockCourse[] = []): PlanView {
  const mode = request.targetMode ?? "chosen"
  const soonest = earliest(request, extra)
  const goal = mode === "earliest" && soonest ? soonest : request.targetTerm
  const steps = !request.summer ? [0] : mode === "earliest" && soonest ? [LIGHT_SUMMER] : SUMMER_STEPS
  const best = balanced(request, goal, steps, extra)
  if (best && fits(best)) return view(request, best, goal, soonest, extra, null)
  const heaviest = steps[steps.length - 1]
  const loadFor = Array.from({ length: 18 - request.creditCap }, (_, i) => request.creditCap + 1 + i).find((load) =>
    fits(attempt({ ...request, creditCap: load }, goal, load, heaviest, extra))
  )
  const summer = !request.summer && fits(attempt({ ...request, summer: true }, goal, request.creditCap, 12, extra))
  return view(request, attempt(request, goal, request.creditCap, heaviest, extra), goal, soonest, extra, {
    earliestTerm: soonest,
    loadForTarget: loadFor ?? null,
    summer,
  })
}

const programName = (id: string) => minorsFixture.programs.find((p) => p.id === id)?.name ?? programsFixture.programs.find((p) => p.id === id)?.name ?? id

/** What each program adds on top of the ones before it: its own share, less a few credits shared with what came first. */
export function mockEstimate(programIds: string[]): PlanEstimate {
  const own = (id: string) => (id === "ugeng-cps_bscs" ? 76 : minorsFixture.programs.some((p) => p.id === id) ? 12 : 34)
  const programs = programIds.map((id, i) => ({
    id,
    name: programName(id),
    kind: minorsFixture.programs.some((p) => p.id === id) ? ("minor" as const) : ("major" as const),
    adds: own(id) - (i ? 3 : 0),
    blockers: 0,
  }))
  return { programs, total: programs.reduce((n, p) => n + (p.adds ?? 0), 0) }
}

export function mockPlan(request: PlanRequest): PlanView {
  return planWith(request)
}

/** What a mock plan breaks with courses in these terms: one string per problem, so before and after can be compared. */
function mockProblems(where: Map<string, string>, credits: Map<string, number>, cap: number, known: Map<string, MockCourse>) {
  const out = new Map<string, { course?: string; text: string }>()
  for (const [code, term] of where) {
    const c = known.get(code)
    if (!c) continue
    for (const p of c.pre ?? []) {
      const at = where.get(p)
      if (at && termIndex(at) >= termIndex(term)) out.set(`pre|${code}|${p}`, { course: code, text: label(p) })
    }
    if (c.coreq && where.get(c.coreq) && where.get(c.coreq) !== term) out.set(`coreq|${code}`, { text: `${label(c.coreq)} has to be taken with ${label(code)}.` })
    if (c.deadline && termIndex(term) > termIndex(c.deadline)) out.set(`late|${code}`, { text: `Critical Tracking needs ${label(code)} done by ${c.deadline}.` })
    if (!(c.seasons ?? ALL).includes(seasonOf(term))) out.set(`season|${code}|${term}`, { text: `${label(code)} isn't in ${term}'s schedule.` })
  }
  for (const [term, n] of credits) if (n > cap) out.set(`cap|${term}|${n}`, { text: `${n} credits there, over your ${cap}-credit limit.` })
  return out
}

export function mockMoveOptions(request: PlanRequest, courseCode: string): { options: PlanMoveOption[]; swaps: PlanSwapOption[] } {
  const now = mockPlan(request)
  const known = new Map([...CORE, ...Object.values(CHOICES).flat()].map((c) => [c.code, c]))
  const where = new Map(now.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode ? [[c.courseCode, t.term] as const] : []))))
  const creditsOf = (code: string) => known.get(code)?.credits ?? 3
  const from = where.get(courseCode)!
  const partners = (code: string, term: string) =>
    [...where].filter(([c, t]) => t === term && c !== code && (known.get(code)?.coreq === c || known.get(c)?.coreq === code)).map(([c]) => c)
  const mine = [courseCode, ...partners(courseCode, from)]
  const credits = new Map(now.terms.map((t) => [t.term, t.credits]))
  const had = mockProblems(where, credits, request.creditCap, known)

  const issuesOf = (to: Map<string, string>, movers: string[]) => {
    const after = new Map(where)
    const load = new Map(credits)
    for (const [c, t] of to) {
      load.set(after.get(c)!, load.get(after.get(c)!)! - creditsOf(c))
      load.set(t, (load.get(t) ?? 0) + creditsOf(c))
      after.set(c, t)
    }
    const fresh = [...mockProblems(after, load, request.creditCap, known)].filter(([k]) => !had.has(k)).map(([, v]) => v)
    const own = new Map<string, string[]>()
    const later = new Set<string>()
    const rest: string[] = []
    for (const p of fresh) {
      if (p.course && movers.includes(p.course)) own.set(p.course, [...(own.get(p.course) ?? []), p.text])
      else if (p.course) later.add(p.course)
      else rest.push(p.text)
    }
    return [
      ...[...own].map(([c, needs]) => `${movers.length === 1 ? "Its" : `${label(c)}'s`} prerequisites won't be done by then: ${needs.join(", ")}.`),
      ...rest,
      ...(later.size ? [`${later.size} later ${later.size === 1 ? "course needs" : "courses need"} ${movers.length === 1 ? "it" : "them"} first and would move later.`] : []),
    ]
  }
  const locksOf = (to: Map<string, string>) => [...to].map(([c, term]) => ({ courseCode: c, term }))

  const options = now.terms.map(({ term }): PlanMoveOption => {
    if (term === from) return { term, current: true, ok: true, reason: null, graduation: now.targetTerm, delayed: 0, issues: [], locks: [] }
    const keeps = partners(courseCode, term)
    const to = new Map([...mine, ...keeps].map((c) => [c, term]))
    const issues = issuesOf(to, [courseCode])
    return { term, current: false, ok: !issues.length, reason: issues[0] ?? null, graduation: null, delayed: 0, issues, locks: locksOf(to), ...(keeps.length && { keeps }) }
  })
  const swaps = [...where].flatMap(([code, term]): PlanSwapOption[] => {
    if (term === from || mine.includes(code)) return []
    const to = new Map([...mine.map((c) => [c, term] as const), ...[code, ...partners(code, term)].map((c) => [c, from] as const)])
    const issues = issuesOf(to, [courseCode, code])
    return [{ courseCode: code, term, ok: !issues.length, issues, locks: locksOf(to) }]
  })
  return { options, swaps }
}

const outlook = (programId: string, name: string, remainingCredits: number | null): ProgramOutlook => ({
  programId, name, status: remainingCredits === null ? "unknown" : "not_met", completedCredits: 31, inProgressCredits: 13, remainingCredits,
  requirements: { met: 4, inProgress: 2, notMet: 7, unknown: 2 },
})

export function mockWhatIf(request: WhatIfRequest): WhatIfView {
  const mode = request.mode ?? "switch"
  const minor = minorsFixture.programs.find((p) => p.id === request.programId)
  const name = minor?.name ?? programsFixture.programs.find((p) => p.id === request.programId)?.name ?? request.programId
  const base = { ...request, locks: [] }
  const current = mockPlan(base)
  const extra = mode === "add" ? MINOR_COURSES : []
  const scenario = mode === "add" ? planWith({ ...base, targetMode: "chosen", targetTerm: current.targetTerm }, extra) : { ...current, program: { id: request.programId, name } }
  const codes = (p: PlanView) => new Set(p.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode ? [c.courseCode] : []))))
  const before = codes(current)
  const after = codes(scenario)
  return {
    mode,
    baseline: [outlook("ugeng-cps_bscs", "Computer Science", 76)],
    scenario: mode === "add" ? [outlook("ugeng-cps_bscs", "Computer Science", 76), outlook(request.programId, name, 11)] : [outlook(request.programId, name, null)],
    currentPlan: current,
    scenarioPlan: scenario,
    coursesAdded: mode === "add" ? [...after].filter((c) => !before.has(c)).map(label).sort() : ["PSY 2012", "STA 2023"],
    coursesDropped: mode === "add" ? [] : ["COP 4600"],
    caveats: ["Credits still needed are unknown where a requirement doesn't state them."],
    fit: {
      programName: name,
      kind: minor ? "minor" : "major",
      extraCredits: mode === "add" ? MINOR_COURSES.reduce((n, c) => n + c.credits, 0) - sharedFor(MINOR_COURSES) : -3,
      room: current.room,
      fits: scenario.status === "feasible",
      by: current.targetTerm,
      suggestions: scenario.suggestions,
    },
  }
}
