import type { Recommendation, RecommendationList } from "@/lib/api/types"

/* Made-up results for the UI on mocks. The real list comes from GET /api/recommendations. */

const base = {
  eligibility: "eligible",
  evidence: { requisites: [], notes: [] },
  offering: { status: "confirmed", message: "In the published Spring 2027 Schedule of Courses." },
  slot: { fillsRequirement: "no", fillsMajorSlot: "no", requirements: [] },
  reasons: [],
  score: 0,
  adjustedScore: 0,
  capture: { level: "advanced", tags: [], features: { interest_overlap: 0, fills_requirement: 0, level_match: 0 } },
} satisfies Partial<Recommendation>

const RESULTS: Recommendation[] = [
  {
    ...base,
    rank: 1,
    courseCode: "COP3530",
    title: "Data Structures and Algorithm",
    credits: { min: 3, max: 3 },
    eligibility: "conditional",
    evidence: { requisites: ["Prerequisite: COP 3503C and COT 3100 with minimum grades of C."], notes: ["COP 3503C is in progress."] },
    slot: { fillsRequirement: "yes", fillsMajorSlot: "yes", requirements: [{ programName: "Computer Science", name: "Core courses", major: true, status: "open" }] },
    reasons: ["Counts toward a requirement", "Counts toward your major"],
    score: 1,
    adjustedScore: 1,
  },
  {
    ...base,
    rank: 2,
    courseCode: "STA3032",
    title: "Engineering Statistics",
    credits: { min: 3, max: 3 },
    evidence: { requisites: ["Prerequisite: MAC 2312."], notes: [] },
    offering: { status: "historical", message: "The Spring 2027 schedule isn't published yet; offered in past spring terms. Not confirmed." },
    slot: { fillsRequirement: "unknown", fillsMajorSlot: "no", requirements: [{ programName: "Computer Science", name: "Statistics elective", major: false, status: "undecided" }] },
  },
  { ...base, rank: 3, courseCode: "MUL2010", title: "Experiencing Music", credits: { min: 3, max: 3 } },
]

export function recommendationsFixture(dismissed: Set<string>): RecommendationList {
  const results = RESULTS.filter((r) => !dismissed.has(r.courseCode))
  return {
    requestId: crypto.randomUUID(),
    targetTerm: "Spring 2027",
    results,
    versions: { scoring: "scoring_v11", survey: null, interestList: null, tags: null, arranged: null, vectors: null, engine: "mock", contract: "mock", data: "mock", catalogYear: "2026-2027", record: "1" },
    survey: "none",
    interestMatching: false,
    lowerInterestIgnored: false,
    capture: { survey: {}, candidates: RESULTS.length, featureVersion: "features_v1" },
    requirementProgress: true,
    excluded: { dismissed: RESULTS.length - results.length, needsCheck: 2 },
    caveats: [],
  }
}
