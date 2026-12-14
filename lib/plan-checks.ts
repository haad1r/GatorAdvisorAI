import type { PlanCheckItem } from "@/lib/api/types"

/*
 * The planner's checks, grouped by what they mean for the student. Each group
 * says once, in plain words, what its items have in common, so the items can
 * stay short. Codes come from the engine (lib/engines/schemas/common.ts).
 */

export type CheckGroupId = "missed" | "fit" | "pins" | "prereqs" | "advisor" | "other" | "how"

export type CheckGroup = {
  id: CheckGroupId
  title: string
  meaning: string
  /** Problems open by default; background stays closed. */
  open: boolean
  tone: "problem" | "note"
  items: PlanCheckItem[]
}

const DEFS: Omit<CheckGroup, "items">[] = [
  {
    id: "missed",
    title: "Critical Tracking you've already missed",
    meaning: "UF reviews students who miss a tracking milestone. Your plan works around it, but talk to your advisor about it soon.",
    open: true,
    tone: "problem",
  },
  {
    id: "fit",
    title: "What doesn't fit",
    meaning: "These don't fit by your graduation term with your current choices. A later term, more credits a term or summer classes can make room.",
    open: true,
    tone: "problem",
  },
  {
    id: "pins",
    title: "Courses you placed that can't stay there",
    meaning: "Move these to another term, or let the planner place them.",
    open: true,
    tone: "problem",
  },
  {
    id: "prereqs",
    title: "Prerequisites to double-check",
    meaning: "The catalog words these in a way we can't fully check. Look at the course page or ask your advisor before you register.",
    open: false,
    tone: "note",
  },
  {
    id: "advisor",
    title: "Courses you'll pick with your advisor",
    meaning: "Your degree describes these in words instead of listing courses. The plan keeps room for them.",
    open: false,
    tone: "note",
  },
  { id: "other", title: "Other things to check", meaning: "Worth a look before you register.", open: false, tone: "note" },
  {
    id: "how",
    title: "How this plan was made",
    meaning: "What the planner assumes, and what no plan here covers.",
    open: false,
    tone: "note",
  },
]

const FIT = new Set(["credit_cap", "requirements_remaining", "deadline_unreachable", "not_offered", "unknown_course", "term_out_of_range", "duplicate_course"])
const PREREQS = new Set(["prerequisite_chain", "requisite_unparsed", "requisite_unverifiable", "requisite_not_met", "missing_input", "missing_grade"])

function groupOf(item: PlanCheckItem): CheckGroupId {
  if (item.code === "tracking_missed") return "missed"
  if (item.code === "placeholder" || item.code === "placeholder_filled") return "advisor"
  if (item.severity === "info") return "how"
  if (item.code === "locked_conflict") return "pins"
  if (item.severity === "error" && FIT.has(item.code)) return "fit"
  if (PREREQS.has(item.code)) return "prereqs"
  return item.severity === "error" ? "fit" : "other"
}

/** Groups with at least one item, in reading order. "How this plan was made" also lists what isn't covered. */
export function groupChecks(checks: PlanCheckItem[], notIncluded: string[]): CheckGroup[] {
  const how = notIncluded.map((message): PlanCheckItem => ({ code: "not_included", severity: "info", message: `Not covered: ${message}`, term: null, courseCodes: [] }))
  return DEFS.map((d) => ({ ...d, items: [...checks, ...how].filter((c) => (c.code === "not_included" ? "how" : groupOf(c)) === d.id) })).filter((g) => g.items.length > 0)
}

/** Errors tied to one term, for the warning mark on that term. Softer notes stay in "Things to know". */
export function termProblems(checks: PlanCheckItem[], term: string) {
  return checks.filter((c) => c.term === term && c.severity === "error")
}

/** What's wrong with one course in its term, without the "COP 3530 in Spring 2027:" the card already shows. */
export function courseProblems(problems: PlanCheckItem[], courseCode: string) {
  return problems.filter((p) => p.courseCodes.includes(courseCode)).map((p) => p.message.replace(/^[A-Z]{3} ?\d{4}[A-Z]? in [A-Za-z]+ \d{4}: /, ""))
}
