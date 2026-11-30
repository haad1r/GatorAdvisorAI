/*
 * Synthetic data only. No real students, transcripts or grades.
 */

import type { CourseEligibility, Coursework, DataFreshness, ImportDocument, ImportPreview, Profile, ProgramList, ScheduleMeeting, SurveySubmission } from "@/lib/api/types"
import { NOT_LISTED, SCHOOL_NOTE } from "@/lib/coursework"

/*
 * One made-up student used by every page, so the numbers agree across the
 * site: a Computer Science (BSCS, Engineering) student on the 2026-2027 catalog who started
 * Fall 2025 and is in their third semester (Fall 2026). Course codes, titles,
 * credits and AP awards are real (data/catalog, data/exam_credit); the person
 * and grades are not. Keep these in sync with audit-fixtures.ts.
 *
 * Earned: 22 credits of classes + 9 of AP credit = 31, which is why they're a
 * sophomore (UF: 30-59 earned credits). In progress this term: 13 credits.
 */
/** A slice of the real majors (data/programs/programs.csv), including the two Computer Science programs and a UF Online twin. */
export const programsFixture: ProgramList = {
  catalogYears: ["2026-2027"],
  programs: [
    { id: "ugart-art_bfa", name: "Art", degree: "BFA", college: "The Arts", online: false, status: "published" },
    { id: "ugart-vas_ba", name: "Art", degree: "BA", college: "The Arts", online: false, status: "needs_review" },
    { id: "ugeng-cpe_bsco", name: "Computer Engineering", degree: "BSCO", college: "Engineering", online: false, status: "published" },
    { id: "ugeng-cps_bscs", name: "Computer Science", degree: "BSCS", college: "Engineering", online: false, status: "published" },
    { id: "uglas-csc_bs", name: "Computer Science", degree: "BS", college: "Liberal Arts and Sciences", online: false, status: "published" },
    { id: "uglas-csc_bs_ufo", name: "Computer Science", degree: "BS", college: "Liberal Arts and Sciences", online: true, status: "published" },
    { id: "ugeng-ele_bsee", name: "Electrical Engineering", degree: "BSEE", college: "Engineering", online: false, status: "published" },
    { id: "uglas-soc_ba", name: "Sociology", degree: "BA", college: "Liberal Arts and Sciences", online: false, status: "published" },
    { id: "uglas-soc_ba_ufo", name: "Sociology", degree: "BA", college: "Liberal Arts and Sciences", online: true, status: "published" },
  ],
}

export const profileFixture: Profile = {
  preferredName: "Test Student",
  classStanding: "sophomore",
  major: "ugeng-cps_bscs",
  catalogYear: "2026-2027",
  entryTerm: "Fall 2025",
  expectedGraduation: "Spring 2029",
}

const uf = (id: string, courseCode: string, grade: string, credits: number, term: string, reviewStatus: "confirmed" | "needs-review" = "confirmed", enteredVia: "import" | "manual" = "import") =>
  ({ id, courseCode, grade, credits, term, source: "uf", institution: null, status: "completed", reviewStatus, enteredVia, originalLabel: null }) as const

export const courseworkFixture: Coursework = {
  version: 1,
  rows: [
    uf("row-1", "COP3502C", "A", 4, "Fall 2025"),
    uf("row-2", "MAC2311", "B+", 4, "Fall 2025"),
    uf("row-3", "ENC1101", "A-", 3, "Fall 2025"),
    uf("row-7", "COP3503C", "B", 4, "Spring 2026", "needs-review"),
    uf("row-8", "MAC2312", "S", 4, "Spring 2026", "needs-review"),
    uf("row-9", "CHM2045", "B-", 3, "Spring 2026", "confirmed", "manual"),
  ],
  // AP Psychology (score 4) and AP US History (score 4), as data/exam_credit/awards.csv grants them.
  examCredits: [
    { id: "exam-1", awardId: "ap-psychology-3-5", score: 4, courseCodes: ["PSY2012"], credits: 3, reviewStatus: "confirmed", enteredVia: "import", originalLabel: "AP Psychology" },
    { id: "exam-2", awardId: "ap-united-states-history-4-5", score: 4, courseCodes: ["AMH2010", "AMH2020"], credits: 6, reviewStatus: "confirmed", enteredVia: "import", originalLabel: "AP United States History" },
  ],
  electiveCredits: [],
  facts: { hasFloridaAA: null, languageProficiency: null },
}

/** What any uploaded PDF "contains" in the mock: one course already listed and one new one. */
export function importPreviewFixture(document: ImportDocument): ImportPreview {
  return {
    document,
    rows: [
      { ...courseworkFixture.rows[0], id: "import-1", reviewStatus: "needs-review" },
      { ...uf("import-2", "STA3032", "A-", 3, "Summer 2026") },
      // A degree audit lists transfer credit without its school.
      ...(document === "degree_audit"
        ? (["ECO2013", "SPC2608"] as const).map((code, i) => ({
            ...uf(`import-${i + 3}`, code, "A", 3, "Fall 2023", "needs-review"),
            source: "transfer" as const,
            institution: NOT_LISTED,
            term: null,
            reviewNotes: [SCHOOL_NOTE],
          }))
        : []),
    ],
    electiveCredits: [
      { id: "import-elective-1", label: "CGS L000 - Transfer CGS Course", credits: 3, source: "transfer", institution: null, reviewStatus: "confirmed", enteredVia: "import" },
    ],
    facts: {},
    warnings: ["A transcript doesn't show AP, IB or other exam credit, or a Florida AA. The degree audit does."],
  }
}

/** Made up: COP 3530 can't be checked, everything else is open once this term is passed. */
export function eligibilityFixture(id: string): CourseEligibility {
  const unknown = id === "cop3530"
  return {
    status: unknown ? "unknown" : "pending",
    term: "Spring 2027",
    reasons: [unknown ? "Part of this course's prerequisite couldn't be read from the catalog." : "Counts if your current courses are passed."],
    taken: null,
    offering: "In the published Spring 2027 schedule.",
  }
}

export const surveyFixture: SurveySubmission | null = null

/* The newest catalog the app has data for (Shaun's scrape), not the student's own catalog year. */
export const freshnessFixture: DataFreshness = {
  catalogYear: "2026-2027",
  scheduleUpdatedAt: "2026-10-04T02:21:11Z",
}

/* UF terms by the month a week starts in: Jan-Apr Spring, May-Jul Summer, Aug-Dec Fall. */
export function termFor(weekStart: string) {
  const [year, month] = weekStart.split("-").map(Number)
  const season = month <= 4 ? "Spring" : month <= 7 ? "Summer" : "Fall"
  return `${season} ${year}`
}

/*
 * This term (Fall 2026): PHY 2048 + lab, COT 3100, ENC 2210 (online), PHI 1680
 * (13 credits). Section numbers are real Fall 2026 sections, so the mock API
 * fills in their real instructors and RMP ratings (lib/mocks/courses.ts) and
 * the schedule matches /courses. Meeting times and rooms are made up: UF's
 * public data has none, so students will likely enter them by hand.
 */

/** Fields every meeting of a section shares. */
type Base = Pick<ScheduleMeeting, "courseCode" | "title" | "section" | "online" | "instructors">

const PHY: Base = { courseCode: "PHY2048", title: "Physics with Calculus 1", section: "2468", online: false, instructors: [] }
const COT: Base = { courseCode: "COT3100", title: "Applications of Discrete Structures", section: "1096", online: false, instructors: [] }
const PHI: Base = { courseCode: "PHI1680", title: "AI, Philosophy, and Society", section: "1003", online: false, instructors: [] }

export const weeklyMeetingsFixture: ScheduleMeeting[] = [
  { ...PHY, id: "m1", kind: "lecture", time: { day: "MON", start: "09:35", end: "10:25" }, location: "NPB 1001" },
  { ...PHY, id: "m2", kind: "lecture", time: { day: "WED", start: "09:35", end: "10:25" }, location: "NPB 1001" },
  { ...PHY, id: "m3", kind: "lecture", time: { day: "FRI", start: "09:35", end: "10:25" }, location: "NPB 1001" },
  { ...PHY, id: "m4", kind: "discussion", time: { day: "THU", start: "08:30", end: "09:20" }, location: "NPB 1101" },
  { ...COT, id: "m5", kind: "lecture", time: { day: "MON", start: "10:40", end: "11:30" }, location: "CSE A101" },
  { ...COT, id: "m6", kind: "lecture", time: { day: "WED", start: "10:40", end: "11:30" }, location: "CSE A101" },
  { ...COT, id: "m7", kind: "lecture", time: { day: "FRI", start: "10:40", end: "11:30" }, location: "CSE A101" },
  { ...COT, id: "m8", kind: "discussion", time: { day: "TUE", start: "12:50", end: "13:40" }, location: "CSE E115" },
  { ...PHI, id: "m9", kind: "lecture", time: { day: "MON", start: "12:50", end: "13:40" }, location: "FLI 50" },
  { ...PHI, id: "m10", kind: "lecture", time: { day: "WED", start: "12:50", end: "13:40" }, location: "FLI 50" },
  { ...PHI, id: "m11", kind: "discussion", time: { day: "FRI", start: "12:50", end: "13:40" }, location: "FLO 100" },
  { id: "m12", courseCode: "PHY2048L", title: "Laboratory for PHY 2048", section: "2268", kind: "lab", time: { day: "WED", start: "15:00", end: "16:55" }, location: "NPB B110", online: false, instructors: [] },
  // Every Fall 2026 ENC 2210 section is fully online.
  { id: "m13", courseCode: "ENC2210", title: "Technical Writing", section: "4B48", kind: "lecture", time: null, location: null, online: true, instructors: [] },
]

/* An evening PHY 2048 exam, only in the week starting this Monday. */
export const examWeekStart = "2026-11-16"
export const examFixture: ScheduleMeeting = {
  ...PHY, id: "x1", kind: "exam", time: { day: "THU", start: "20:20", end: "22:10" }, location: "CAR 100",
}
