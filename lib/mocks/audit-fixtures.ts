/*
 * Synthetic audit and tracking for the mock student in fixtures.ts. Every
 * course, grade and credit here matches courseworkFixture (done) and
 * weeklyMeetingsFixture (in progress, Fall 2026). Requirement groups and
 * tracking milestones follow Shaun's scrape of the CS program page
 * (data/programs/requirements.csv, milestones.csv); the results were worked
 * out by hand, not by an engine. Deliberately includes unknowns, courses
 * counted twice, exam credit, and an at-risk deadline so every UI state shows.
 */

import type {
  CountedCourse,
  DegreeAudit,
  RequirementResult,
  SourceReference,
  TrackingMilestone,
  TrackingResult,
} from "@/lib/api/types"

const CATALOG: SourceReference = {
  label: "UF Catalog: Computer Science (B.S.)",
  url: "https://catalog.ufl.edu/UGRD/colleges-schools/UGLAS/CSC_BS/",
  fetchedAt: "2026-10-04T01:40:28Z",
}

const GEN_ED: SourceReference = {
  label: "UF Catalog: General Education",
  url: "https://catalog.ufl.edu/UGRD/academic-programs/general-education/",
  fetchedAt: "2026-10-04T01:40:28Z",
}

const EXAM_CREDIT: SourceReference = {
  label: "UF Catalog: Exam credit",
  url: "https://catalog.ufl.edu/UGRD/academic-advising/exam-credit/",
  fetchedAt: "2026-10-04T01:27:12Z",
}

const done = (courseCode: string, grade: string, credits: number, term: string): CountedCourse => ({
  courseCode,
  grade,
  credits,
  term,
  source: "uf",
  inProgress: false,
})

const exam = (courseCode: string): CountedCourse => ({
  courseCode,
  grade: null,
  credits: 3,
  term: "Fall 2025",
  source: "exam",
  inProgress: false,
})

const current = (courseCode: string, credits: number): CountedCourse => ({
  courseCode,
  grade: null,
  credits,
  term: "Fall 2026",
  source: "uf",
  inProgress: true,
})

const req = (r: Omit<RequirementResult, "sources" | "programId"> & { sources?: SourceReference[] }): RequirementResult => ({
  programId: "ugeng-cps_bscs",
  sources: [r.category === "gen_ed" ? GEN_ED : CATALOG],
  ...r,
})

const requirements: RequirementResult[] = [
  req({
    id: "required-foundational-coursework",
    category: "major",
    title: "Foundational writing",
    status: "in_progress",
    needed: { credits: 3, courses: 1 },
    earned: { credits: 0, courses: 0 },
    counted: [current("ENC2210", 3)],
    stillToTake: [],
    reason: "ENC 2210 is in progress this term.",
  }),
  req({
    id: "required-foundational-coursework-2",
    category: "major",
    title: "Foundational math",
    status: "unknown",
    needed: { credits: 15, courses: 4 },
    earned: { credits: 4, courses: 1 },
    counted: [done("MAC2311", "B+", 4, "Fall 2025")],
    stillToTake: ["MAC 2313", "MAS 4105 or MAS 3114"],
    reason: "MAC 2312 has an S grade. The catalog requires a C or better and doesn't say whether S counts.",
  }),
  req({
    id: "select-one",
    category: "major",
    title: "Physics 1 with lab",
    status: "in_progress",
    needed: { credits: 4, courses: 1 },
    earned: { credits: 0, courses: 0 },
    counted: [current("PHY2048", 3), current("PHY2048L", 1)],
    stillToTake: [],
    reason: "PHY 2048 and PHY 2048L are in progress this term.",
  }),
  req({
    id: "select-one-2",
    category: "major",
    title: "Physics 2 with lab",
    status: "not_met",
    needed: { credits: 4, courses: 1 },
    earned: { credits: 0, courses: 0 },
    counted: [],
    stillToTake: ["PHY 2049 and PHY 2049L, or PHY 2054 and PHY 2054L"],
    reason: "No second physics course on your record.",
  }),
  req({
    id: "required-foundational-coursework-3",
    category: "major",
    title: "Statistics",
    status: "not_met",
    needed: { credits: 3, courses: 1 },
    earned: { credits: 0, courses: 0 },
    counted: [],
    stillToTake: ["STA 3032"],
    reason: "STA 3032 not yet taken.",
  }),
  req({
    id: "required-computing-core-coursework",
    category: "major",
    title: "Computing core",
    status: "in_progress",
    needed: { credits: 14, courses: 4 },
    earned: { credits: 8, courses: 2 },
    counted: [done("COP3502C", "A", 4, "Fall 2025"), done("COP3503C", "B", 4, "Spring 2026"), current("COT3100", 3)],
    stillToTake: ["COP 3530"],
    reason: "COP 3502C and COP 3503C are done; COT 3100 is in progress.",
  }),
  req({
    id: "required-major-core-coursework",
    category: "major",
    title: "Major core",
    status: "not_met",
    needed: { credits: null, courses: 7 },
    earned: { credits: 0, courses: 0 },
    counted: [],
    stillToTake: ["CDA 3101", "CEN 3031", "CIS 4301", "CIS 4914 or EGN 4952", "COP 4020", "COP 4533", "COP 4600"],
    reason: "None of the 7 major core courses taken yet.",
  }),
  req({
    id: "required-major-electives",
    category: "major",
    title: "Major electives",
    status: "not_met",
    needed: { credits: 9, courses: null },
    earned: { credits: 0, courses: 0 },
    counted: [],
    stillToTake: ["9 credits from the approved list or any 4000-level CISE course"],
    reason: "No electives taken yet.",
  }),
  req({
    id: "gened-composition",
    category: "gen_ed",
    title: "Composition (C)",
    status: "met",
    needed: { credits: 3, courses: null },
    earned: { credits: 3, courses: 1 },
    counted: [done("ENC1101", "A-", 3, "Fall 2025")],
    stillToTake: [],
    reason: "ENC 1101 counts.",
  }),
  req({
    id: "gened-natural_science",
    category: "gen_ed",
    title: "Natural sciences (B/P)",
    status: "in_progress",
    needed: { credits: 9, courses: null },
    earned: { credits: 3, courses: 1 },
    counted: [done("CHM2045", "B-", 3, "Spring 2026"), current("PHY2048", 3), current("PHY2048L", 1)],
    stillToTake: ["2 more credits of B or P courses after this term"],
    reason: "CHM 2045 counts; PHY 2048 and its lab will count once finished.",
  }),
  req({
    id: "gened-humanities",
    category: "gen_ed",
    title: "Humanities (H)",
    status: "in_progress",
    needed: { credits: 9, courses: null },
    earned: { credits: 0, courses: 0 },
    counted: [current("PHI1680", 3)],
    stillToTake: ["6 more credits of H courses after this term"],
    reason: "PHI 1680 is in progress and counts as Humanities.",
  }),
  req({
    id: "gened-social",
    category: "gen_ed",
    title: "Social and behavioral sciences (S)",
    status: "met",
    needed: { credits: 9, courses: null },
    earned: { credits: 9, courses: 3 },
    counted: [exam("PSY2012"), exam("AMH2010"), exam("AMH2020")],
    stillToTake: [],
    reason: "AP Psychology and AP US History credit cover all 9 credits.",
    sources: [GEN_ED, EXAM_CREDIT],
  }),
  req({
    id: "gened-quest1",
    category: "gen_ed",
    title: "Quest 1",
    status: "in_progress",
    needed: { credits: 3, courses: 1 },
    earned: { credits: 0, courses: 0 },
    counted: [current("PHI1680", 3)],
    stillToTake: [],
    reason: "PHI 1680 is a Quest 1 course, in progress this term.",
  }),
  req({
    id: "gened-quest2",
    category: "gen_ed",
    title: "Quest 2",
    status: "not_met",
    needed: { credits: 3, courses: 1 },
    earned: { credits: 0, courses: 0 },
    counted: [],
    stillToTake: ["One Quest 2 course"],
    reason: "No Quest 2 course yet.",
  }),
  req({
    id: "clas-foreign-language",
    category: "gen_ed",
    title: "Foreign language (CLAS)",
    status: "unknown",
    needed: { credits: null, courses: null },
    earned: { credits: 0, courses: 0 },
    counted: [],
    stillToTake: ["Two years of one language in high school, or the second course of a language at UF"],
    reason: "High school language credit can meet this, and we don't have your high school record.",
    sources: [CATALOG],
  }),
]

/*
 * Credits: 22 from classes + 9 from AP = 31 earned; 13 in progress
 * (PHY 2048 3, PHY 2048L 1, COT 3100 3, ENC 2210 3, PHI 1680 3).
 * GPA counts letter grades only (not S or exam credit): 60.34 points over
 * 18 hours = 3.35.
 */
export const auditFixture: DegreeAudit = {
  program: { id: "ugeng-cps_bscs", name: "Computer Science", catalogYear: "2026-2027" },
  recordVersion: 1,
  generatedAt: "2026-11-17T14:00:00Z",
  credits: { earned: 34, inProgress: 13, required: 120, remaining: 76, counted: 31, countedInProgress: 13, notCounted: 3, uf: { taken: 22, now: 13, passed: 22 } },
  currentTerm: "Fall 2026",
  // Matches courseworkFixture: Fall 2025 and Spring 2026 passed; this term's courses aren't in the mock's list.
  terms: [
    { term: "Fall 2025", passed: 11, inProgress: 0 },
    { term: "Spring 2026", passed: 11, inProgress: 0 },
    { term: "Fall 2026", passed: 0, inProgress: 13 },
  ],
  percentComplete: 26,
  gpa: [
    { kind: "overall", value: 3.35 },
  ],
  requirements,
  sharedCourses: [
    { courseCode: "PHY2048", requirementIds: ["select-one", "gened-natural_science"] },
    { courseCode: "PHY2048L", requirementIds: ["select-one", "gened-natural_science"] },
    { courseCode: "PHI1680", requirementIds: ["gened-humanities", "gened-quest1"] },
  ],
  // Matches courseworkFixture: ENC 1101, MAC 2311/2312, CHM 2045, AP US History, and this term's PHY 2048 and PHI 1680.
  genEd: {
    areas: [
      { area: "composition", label: "Composition", credits: 3, inProgress: 0, courses: ["ENC 1101"] },
      { area: "humanities", label: "Humanities", credits: 0, inProgress: 3, courses: ["PHI 1680"] },
      { area: "mathematics", label: "Mathematics", credits: 8, inProgress: 0, courses: ["MAC 2311", "MAC 2312"] },
      { area: "biological", label: "Biological Sciences", credits: 0, inProgress: 0, courses: [] },
      { area: "physical", label: "Physical Sciences", credits: 3, inProgress: 3, courses: ["CHM 2045", "PHY 2048"] },
      { area: "social", label: "Social and Behavioral Sciences", credits: 6, inProgress: 0, courses: ["AMH 2010", "AMH 2020"] },
      { area: "international", label: "International", credits: 0, inProgress: 0, courses: [] },
    ],
    writingWords: 6000,
    floridaAA: false,
  },
  unknowns: [
    { requirementId: "required-foundational-coursework-2", message: "Whether an S grade in MAC 2312 meets the C-or-better rule." },
    { requirementId: "clas-foreign-language", message: "Whether high school language credit covers the foreign language requirement." },
  ],
  programs: [
    {
      id: "ugeng-cps_bscs",
      name: "Computer Science",
      kind: "major",
      requirementsDone: requirements.filter((r) => r.category !== "gen_ed" && r.status === "met").length,
      requirementsTotal: requirements.filter((r) => r.category !== "gen_ed").length,
    },
  ],
  items: [
    {
      key: "fix:::mock-language",
      kind: "fix",
      title: "Have you met the foreign language requirement?",
      detail: "The record doesn't say whether you have foreign-language proficiency, which would waive this requirement.",
      programId: null,
      requirementId: null,
      action: { label: "Answer it", href: "/import#import-facts" },
    },
    {
      key: "warning:ugeng-cps_bscs:required-foundational-coursework-2:mock-grade",
      kind: "warning",
      title: "Ask your advisor: does an S in MAC 2312 count?",
      detail: "Whether an S grade in MAC 2312 meets the C-or-better rule.",
      programId: "ugeng-cps_bscs",
      requirementId: "required-foundational-coursework-2",
      action: null,
    },
    {
      key: "warning:ugeng-cps_bscs::mock-grades",
      kind: "warning",
      title: "Minimum course grades aren't checked",
      detail: "Minimum grades for requirement courses are not in the program data yet, so passing grades are counted as they are.",
      programId: "ugeng-cps_bscs",
      requirementId: null,
      action: null,
    },
  ],
}

const milestone = (m: Omit<TrackingMilestone, "sources">): TrackingMilestone => ({ ...m, sources: [CATALOG] })

/* Semester 1 = Fall 2025 (the student's first term), counting fall and spring only. */
const milestones: TrackingMilestone[] = [
  milestone({ id: "ct-1", semester: 1, description: "Complete MAC 1147 or MAC 2311", deadlineTerm: "Fall 2025", status: "met", reason: "MAC 2311 completed Fall 2025 (B+)." }),
  milestone({ id: "ct-2", semester: 2, description: "Complete MAC 2311", deadlineTerm: "Spring 2026", status: "met", reason: "MAC 2311 completed Fall 2025 (B+)." }),
  milestone({ id: "ct-3", semester: 3, description: "Complete MAC 2312", deadlineTerm: "Fall 2026", status: "unknown", reason: "MAC 2312 has an S grade; tracking needs a C or better." }),
  milestone({ id: "ct-4", semester: 4, description: "Complete MAC 2313, and PHY 2048/2048L or PHY 2053/2053L", deadlineTerm: "Spring 2027", status: "at_risk", reason: "PHY 2048 and its lab are in progress, but MAC 2313 isn't on your record or this term's schedule, and it's due by the end of Spring 2027." }),
  milestone({ id: "ct-5", semester: 5, description: "Complete COP 3502C or COP 3504C, and PHY 2049/2049L or PHY 2054/2054L", deadlineTerm: "Fall 2027", status: "upcoming", reason: "COP 3502C is done; second physics isn't taken yet." }),
  milestone({ id: "ct-6", semester: 6, description: "Complete COP 3503C or COP 3504C, and COT 3100", deadlineTerm: "Spring 2028", status: "upcoming", reason: "COP 3503C is done; COT 3100 is in progress." }),
  milestone({ id: "ct-7", semester: 7, description: "Complete COP 3530", deadlineTerm: "Fall 2028", status: "upcoming", reason: "COP 3530 not yet taken." }),
  milestone({ id: "ct-8", semester: 8, description: "Complete COP 4600", deadlineTerm: "Spring 2029", status: "upcoming", reason: "COP 4600 not yet taken." }),
]

export const trackingFixture: TrackingResult = {
  milestones,
  /* The earliest milestone that isn't met: MAC 2312, this term, unknown. */
  nextDeadline: milestones[2],
  programs: [{ programId: "ugeng-cps_bscs", programName: "Computer Science", milestones, nextDeadline: milestones[2] }],
}
