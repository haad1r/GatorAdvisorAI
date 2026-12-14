/*
 * The API's request and response shapes, version 1. docs/api-contracts.md
 * explains each endpoint with examples; change them together.
 */

import type { FieldErrors } from "@/lib/forms"
import type { OnboardingProfile } from "@/lib/onboarding"
import type { CourseColor } from "@/lib/course-colors"

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError }

export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "STALE_WRITE"
  | "QUOTA_EXCEEDED"
  | "SERVER"
  | "NETWORK"

export type ApiError = {
  code: ApiErrorCode
  message: string
  fieldErrors?: FieldErrors
  retryAfterSeconds?: number
}

export type Profile = OnboardingProfile

/** A major from the catalog. `id` is what `Profile.major` stores ("ugeng-cps_bscs"); "undeclared" is the one non-catalog value. */
export type ProgramOption = {
  id: string
  name: string
  /** As the catalog prints it: "BSCS", "BA". */
  degree: string | null
  /** null when the college's name isn't confirmed. */
  college: string | null
  /** A UF Online version of a program that also runs on campus. */
  online: boolean
  /** needs_review: the catalog data couldn't be verified, so audits for it come back unknown. */
  status: "published" | "needs_review"
}

export type ProgramList = {
  /** The catalog years there is data for. */
  catalogYears: string[]
  /** Majors only, sorted by name. */
  programs: ProgramOption[]
}

export type SurveyQuestionId =
  | "interests"
  | "lower_interest_topics"
  | "major_scope"
  | "course_level"
  | "requirement_progress"
  | "exploration_mode"

export type SurveyAnswerStatus = "answered" | "skipped" | "hidden"

export type SurveyAnswer = {
  questionId: SurveyQuestionId
  status: SurveyAnswerStatus
  /** null when skipped or hidden, never an empty answer. */
  value: string[] | string | null
}

export type SurveySubmission = {
  surveyVersion: "survey_v1"
  interestListVersion: "interests_v1"
  submittedAt: string
  answers: SurveyAnswer[]
}

/** Whether the student has checked an imported row. Rows they type in are confirmed. */
export type ReviewStatus = "confirmed" | "needs-review"

/** How a row got into the app. */
export type EnteredVia = "import" | "manual"

/** Where the course was taken. */
export type CourseworkSource = "uf" | "transfer" | "dual_enrollment"

/** One attempt at a course; a repeat is another row (UF counts both grades). Matches `public.coursework`. */
export type CourseworkRow = {
  id: string
  /** "COP3502C": uppercase, no space. For a transfer course, UF's equivalent. */
  courseCode: string
  /** null while in progress, or for a transfer grade UF doesn't show. */
  grade: string | null
  credits: number
  /** "Fall 2025". Required for UF courses. */
  term: string | null
  source: CourseworkSource
  /** Required unless source is "uf". */
  institution: string | null
  status: "completed" | "in_progress"
  reviewStatus: ReviewStatus
  enteredVia: EnteredVia
  /** The import's wording, e.g. how the sending school listed a transfer course. */
  originalLabel: string | null
  /** Why an import flagged this row, e.g. "The document doesn't name the school." Import previews and unsaved edits only; never saved. */
  reviewNotes?: string[]
}

/** AP, IB, AICE, CLEP...: the credit UF granted. `awardId` names a catalog.exam_awards row. */
export type ExamCreditRow = {
  id: string
  awardId: string
  score: number
  courseCodes: string[]
  credits: number
  reviewStatus: ReviewStatus
  enteredVia: EnteredVia
  originalLabel: string | null
}

/** Hours with no UF course equivalent, e.g. "CGS L000 - Transfer CGS Course". They count toward total credits only. */
export type ElectiveCreditRow = {
  id: string
  label: string
  credits: number
  source: "transfer" | "dual_enrollment" | "exam"
  institution: string | null
  reviewStatus: ReviewStatus
  enteredVia: EnteredVia
}

/** null = unknown, never "no". */
export type CourseworkFacts = { hasFloridaAA: boolean | null; languageProficiency: boolean | null }

export type Coursework = {
  /** 0 until the first save. Saving with an old version returns STALE_WRITE. */
  version: number
  rows: CourseworkRow[]
  examCredits: ExamCreditRow[]
  electiveCredits: ElectiveCreditRow[]
  facts: CourseworkFacts
}

export type ImportDocument = "degree_audit" | "transcript"

/** What an uploaded PDF contains, for the student to check. Nothing is saved until they save it. */
export type ImportPreview = {
  document: ImportDocument
  rows: CourseworkRow[]
  electiveCredits: ElectiveCreditRow[]
  /** Only what the document states; a missing fact stays unknown. */
  facts: Partial<CourseworkFacts>
  /** What the student should check, and what this document can't include. */
  warnings: string[]
}

/* Plan and What-if (#21 /plan): the engine's planner results, ready to show. */

export type PlanRequest = {
  /** Last planned term, "Spring 2029". With targetMode "earliest" it's only the fallback when nothing fits. */
  targetTerm: string
  /** earliest: graduate as soon as the load allows. chosen: graduate in targetTerm, with lighter terms when there's time. Default chosen. */
  targetMode?: "earliest" | "chosen"
  /** Most credits per fall or spring term, 6-18. Loads are spread evenly up to it; summers stay near 6, never over 12. */
  creditCap: number
  summer: boolean
  /**
   * Courses the student pinned to a term. They survive regeneration.
   * forHours: the requirement whose "to choose" credits this course fills ("ugeng-cps_bscs/interdisciplinary-electives").
   */
  locks: { courseCode: string; term: string; forHours?: string }[]
  /** Courses to pick first where a requirement offers a choice (a swap). */
  prefer?: string[]
  /** Courses the student took out of the plan. Nothing replaces them: their requirement shows the gap. */
  removed?: string[]
  /** Programs this plan adds on top of the declared major (a second major or a minor), by id. At most 3. */
  programs?: string[]
  /** This plan's own programs, primary first, in place of the declared major plus `programs`. At most 6. */
  programIds?: string[]
  /** The summers to plan ("Summer 2027"). Without it, `summer` means every summer. */
  summerTerms?: string[]
  /**
   * The rest of the plan as it is, kept in place while the student moves, swaps,
   * adds or removes a class. Leave it out to plan again from scratch (settings, Fix plan).
   */
  hold?: { courseCode: string; term: string }[]
}

/**
 * Credits each chosen program adds on top of the ones before it; when all are known they add up to `total`.
 * `adds` is null (and so is `total`) when the planner couldn't place every course even with years to spare:
 * the number would be a floor, not an estimate, so it stays unknown. `blockers` counts problems the planner
 * reported at that step (for example a Critical Tracking milestone already missed); with any, treat `adds` as approximate.
 */
export type PlanEstimate = {
  programs: { id: string; name: string; kind: "major" | "minor" | "certificate"; adds: number | null; blockers: number }[]
  total: number | null
}

/** One of the student's plans, for the tabs. */
export type PlanTab = {
  id: string
  name: string
  /** The plan the dashboard and "Add to plan" use. */
  primary: boolean
  /** Names of the programs it adds on top of the major. */
  adds: string[]
  /** The plan's degree total when it was last saved; null for plans saved before totals were kept. */
  credits: number | null
}

/** One thing to check about a plan, with the engine's reason code so the page can group it. */
export type PlanCheckItem = {
  code: string
  severity: "error" | "warning" | "info"
  message: string
  term: string | null
  courseCodes: string[]
}

export type PlanWhy = "requirement" | "prerequisite" | "corequisite" | "tracking" | "locked" | "placeholder"

/** confirmed: in that term's published schedule. historical: offered in that season before. */
export type PlanOffering = "confirmed" | "historical" | "unconfirmed"

export type PlanCourse = {
  /** null for hours reserved for a requirement the catalog describes in words. */
  courseCode: string | null
  label: string
  title: string | null
  credits: number
  why: PlanWhy
  /** The requirements it fills. */
  fills: string[]
  locked: boolean
  offering: PlanOffering
  /** The Critical Tracking term it must be done by. */
  deadline: string | null
  notes: string[]
  /** Later courses in this plan that need it first, directly or through others. */
  unlocks: number
  /** Other courses that can fill the same requirement, for a swap. Empty when it's the only one. */
  options: { courseCode: string; title: string | null }[]
  /** Corequisites planned in the same term. */
  takeWith: string[]
  /** Any course can be taken out of the plan; for one the student is registered for, the plan changes, not the registration. */
  removable: boolean
  /** Courses the student removed that this one needs first, directly or through another planned course. */
  blockedBy: string[]
  /** What it counts toward, short: "Major Electives", "Computing Core", "Prerequisite". */
  requirement: string | null
  /** Already registered for this term. The plan can still move, swap or remove it; the registration itself changes in ONE.UF. */
  registered: boolean
  /** For credits to choose: the requirement they belong to, for "Choose a course". For a chosen course: the requirement it fills. */
  hoursFor: string | null
  /** What the student entered about this class, in a term with a published schedule; null when nothing yet. */
  details: ClassDetail | null
}

/** A term already taken or under way, from the student's record. */
export type PlanHistoryTerm = {
  term: string
  status: "done" | "now"
  credits: number
  /** The schedule data's term code ("2268"), for class details. */
  code: string
  /** Its sections are in the schedule data, so a section can be picked. */
  published: boolean
  courses: {
    courseCode: string
    title: string | null
    credits: number
    grade: string | null
    transfer: boolean
    /** What the student entered about the class; null when nothing yet. */
    details: ClassDetail | null
  }[]
}

/** One requirement's credits: done, being taken now, planned, and any gap left. */
export type BreakdownRequirement = {
  id: string
  name: string
  needed: { credits: number | null; courses: number | null }
  done: number
  inProgress: number
  planned: number
  /** covered: what's done, in progress and planned adds up to what's needed. short: it doesn't. */
  status: "done" | "covered" | "short" | "unknown"
  /** Credits nothing covers yet; null when the requirement's credits aren't known. */
  short: number | null
  /** Why it's done or unknown, in the engine's words ("Met by your Florida AA"). */
  note: string | null
  courses: { courseCode: string | null; label: string; credits: number; state: "done" | "now" | "planned"; term: string | null }[]
  /** Courses the student removed that filled it, for "Put back". */
  removed: string[]
}

export type BreakdownMilestone = {
  id: string
  semester: number
  dueTerm: string
  description: string
  status: TrackingStatus
  reason: string
  /** Planned courses due by this milestone; late: planned after it's due. */
  plannedIn: { courseCode: string; term: string; late: boolean }[]
}

/** The plan by requirement: each program's areas, Gen Ed once, and Critical Tracking as a map. */
export type PlanBreakdown = {
  programs: {
    id: string
    name: string
    kind: "major" | "minor" | "certificate"
    credits: { needed: number | null; done: number; inProgress: number; planned: number }
    areas: { kind: "major" | "college"; requirements: BreakdownRequirement[] }[]
  }[]
  /** UF Gen Ed, merged across the plan's programs (each lists its own share). */
  genEd: BreakdownRequirement[]
  tracking: { programId: string; programName: string; milestones: BreakdownMilestone[]; nextDeadline: string | null }[]
  /** Removed courses that filled no requirement (a prerequisite), for "Put back". */
  removedElsewhere: string[]
}

export type PlanTerm = {
  term: string
  credits: number
  creditCap: number
  summer: boolean
  courses: PlanCourse[]
  /** The schedule data's term code ("2271") when its sections are published, so class details can be entered. */
  code: string | null
}

export type PlanView = {
  /** infeasible: no plan meets every requirement under these choices; see blockers. */
  status: "feasible" | "infeasible"
  program: { id: string; name: string }
  targetTerm: string
  terms: PlanTerm[]
  blockers: string[]
  /** Courses or requirements no term could take, with why. */
  unplaced: { label: string; reasons: string[] }[]
  /** What the plan assumes but nobody has confirmed. */
  assumptions: string[]
  /** Errors mean the plan can't work as written; warnings rest on something unconfirmed. */
  issues: { severity: "error" | "warning"; message: string; term: string | null }[]
  /** What no plan here covers, so it never looks more complete than it is. */
  notIncluded: string[]
  /** uf: classes taken at UF, this term and planned; exam and transfer credit aren't in it. */
  credits: { planned: number; earned: number; inProgress: number; uf: { taken: number; now: number; planned: number; total: number } }
  targetMode: "earliest" | "chosen"
  /** Most credits per fall or spring term the plan was built with. */
  load: number
  /** Earliest graduation at this load; null when no term in the next eight years works. */
  earliestTerm: string | null
  /** Ways to make an infeasible plan fit; null when it fits. */
  suggestions: { earliestTerm: string | null; loadForTarget: number | null; summer: boolean } | null
  /** Credits still free in fall and spring terms at this load, for electives or a minor. */
  room: number
  /** Everything worth checking, with codes, for grouping. Includes the blockers, issues and assumptions above. */
  checks: PlanCheckItem[]
  /**
   * Credits of hours the major describes in words (CS's interdisciplinary
   * electives) that a minor's or second major's own courses fill instead, so
   * they aren't planned twice. needsApproval: only with an advisor's OK (a
   * second major used as the "concentration" route).
   */
  shared: { credits: number; requirement: string; needsApproval: boolean } | null
  /** Terms from the student's first UF term through the current one, oldest first. */
  history: PlanHistoryTerm[]
  /** Transfer, dual enrollment and exam credit, whatever term UF lists it under. Past terms count UF courses only. */
  earlier: { credits: number; courses: number } | null
  /** Programs this plan adds on top of the major. */
  adds: { id: string; name: string; kind: "major" | "minor" | "certificate" }[]
  /** Every program this plan covers, primary first; declared: the student's own major. */
  programs: { id: string; name: string; kind: "major" | "minor" | "certificate"; declared: boolean }[]
  breakdown: PlanBreakdown
}

/** One place a course could move to, and what that would change. */
export type PlanMoveOption = {
  term: string
  /** Where it is now. */
  current: boolean
  ok: boolean
  /** Why it can't go there. */
  reason: string | null
  /** Graduation with the course there: the current term's only; null for others, which the save works out. */
  graduation: string | null
  /** Other courses that would move to a later term (0: worked out by the save). */
  delayed: number
  /** Courses already in that term that are taken with this one (a lab and its class): pin them there with the move, so they stay. */
  keeps?: string[]
  /** What the move would break, as the plan stands (prerequisites, credit cap, offerings, Critical Tracking). The term can still be chosen. */
  issues: string[]
  /** What to pin for this move: the course, and anything taken with it (a lab), in this term. */
  locks: { courseCode: string; term: string }[]
}

/** Everywhere one planned class could go, for move mode. */
export type PlanMoveChoices = { options: PlanMoveOption[]; swaps: PlanSwapOption[] }

/** Trading places with another planned class, for move mode. */
export type PlanSwapOption = {
  courseCode: string
  /** Where the other class is now. */
  term: string
  /** Nothing new breaks: shown as a suggested spot. */
  ok: boolean
  issues: string[]
  /** What to pin: each class (and anything taken with it) in the other's term. */
  locks: { courseCode: string; term: string }[]
}

export type PlanResponse = {
  /** Every plan the student has, oldest first. Empty until the first one is saved. */
  plans: PlanTab[]
  /** The student's saved choices, or null when nothing is saved. */
  saved: {
    id: string
    name: string
    version: number
    savedAt: string
    request: PlanRequest
    /** Courses or the record changed since it was saved, so check it again. */
    stale: boolean
  } | null
  /** The plan for the saved choices; null when nothing is saved. */
  plan: PlanView | null
  /** Where to start when nothing is saved. */
  defaults: PlanRequest
  /** Fall and spring terms that can still be planned, soonest first. */
  termOptions: string[]
  /** The first term a plan can hold, summer included: the summers offered start here. */
  firstTerm: string
}

export type ProgramOutlook = {
  programId: string
  name: string
  status: AuditStatus
  completedCredits: number
  inProgressCredits: number
  /** null when it can't be worked out. */
  remainingCredits: number | null
  requirements: { met: number; inProgress: number; notMet: number; unknown: number }
}

/** add: take another program on top (a minor, a second major). switch: replace the major. Default switch. */
export type WhatIfMode = "add" | "switch"

export type WhatIfRequest = Omit<PlanRequest, "locks"> & { programId: string; mode?: WhatIfMode }

/** Another program on a copy of the record, planned with the same choices. Nothing is saved. */
export type WhatIfView = {
  mode: WhatIfMode
  baseline: ProgramOutlook[]
  scenario: ProgramOutlook[]
  currentPlan: PlanView
  scenarioPlan: PlanView
  coursesAdded: string[]
  coursesDropped: string[]
  caveats: string[]
  /** Whether it fits the current plan's graduation term at the same load. */
  fit: {
    programName: string
    kind: "major" | "minor" | "certificate"
    /** Credits it adds to the plan (negative when a switch needs fewer). */
    extraCredits: number
    /** Free credits in the current plan at this load. */
    room: number
    fits: boolean
    /** The current plan's graduation term. */
    by: string
    /** Ways to make it fit when it doesn't. */
    suggestions: { earliestTerm: string | null; loadForTarget: number | null; summer: boolean } | null
  }
}

/** "Can I take this?" for the signed-in student, decided only by the engine. */
export type CourseEligibility = {
  /** pending: yes, if the current courses are passed. unknown is never "yes". */
  status: "eligible" | "pending" | "not_eligible" | "unknown"
  /** The term it was checked for, "Spring 2027". */
  term: string
  reasons: string[]
  /** What the record says about earlier attempts, or null if never attempted. */
  taken: "passed" | "in_progress" | "no_grade" | "not_passed" | null
  /** Whether it's offered that term, in the engine's words. */
  offering: string
}

/* Storage for the recommendation service (#11) and the advisor (#10). */

export type RecommendationEventName = "shown" | "liked" | "disliked" | "not_interested" | "added_to_plan"

export type RecommendationExperiment = { id: string; cohort: "model" | "holdback" }

export type RecommendationEventBatch = {
  /** Signed provenance of the original displayed list, retained on feedback/retry. */
  provenance?: string
  modelVersion?: string | null
  modelFallback?: string | null
  experiment?: RecommendationExperiment | null
  /** A UUID chosen by the caller. Resending the same one adds nothing. */
  requestId: string
  scoringVersion: string
  surveyVersion?: string | null
  interestListVersion?: string | null
  events: {
    /** "COP3530" */
    courseCode: string
    event: RecommendationEventName
    /** Where it appeared in the list shown, from 1. */
    position?: number | null
    /** Small caller-defined details. No personal information. */
    context?: Record<string, unknown>
  }[]
}

/** The engine's three-way answer. "unknown" is never "no". */
export type RequirementFlag = "yes" | "no" | "unknown"

export type Recommendation = {
  /** The ranker's inputs for this course, apart from the requirement flags in `slot`. */
  capture: {
    level: "intro" | "advanced"
    tags: { interest: string; source: "subject_default" | "description_reviewed" }[]
    features: { interest_overlap: number; fills_requirement: number; level_match: number }
    /** Only when the list used embedding similarity; null: this course was matched by its tags. */
    similarity?: { interest: string; value: number } | null
  }
  /** Position in the ranked list, from 1. */
  rank: number
  /** "COP3530" */
  courseCode: string
  title: string
  /** null when the catalog doesn't state them. */
  credits: { min: number; max: number } | null
  /** conditional: only if current courses are passed. Unknown eligibility is never listed. */
  eligibility: "eligible" | "conditional"
  evidence: {
    /** The catalog's own requisite text; empty when it lists none. */
    requisites: string[]
    /** What the engine's answer rests on. */
    notes: string[]
  }
  offering: { status: "confirmed" | "historical"; message: string }
  slot: {
    fillsRequirement: RequirementFlag
    fillsMajorSlot: RequirementFlag
    /** The open or undecided requirements that list the course. */
    requirements: { programName: string; name: string; major: boolean; status: "open" | "undecided" }[]
  }
  /** Scorer reasons, or checked course facts when reasonSource is course_facts. */
  reasons: string[]
  /** Missing for baseline/older responses. Course facts never explain the model rank. */
  reasonSource?: "model" | "course_facts"
  score: number
  adjustedScore: number
  /** Weighted contributions before normalization; not probabilities or a sum equal to score. */
  components?: Record<string, number>
  /** Exact diversity deduction applied by the scorer. Optional for older consumers/fixtures. */
  diversityPenalty?: number
}

export type RecommendationList = {
  /** Opaque server-signed list receipt; never a model instruction. */
  provenance?: string
  /** Reuse as the requestId of this list's "shown" events, so retries add nothing. */
  requestId: string
  /** The term eligibility was checked for, "Spring 2027". */
  targetTerm: string
  results: Recommendation[]
  versions: {
    /** Actually served learned artifact, distinct from embedding vectors. */
    model?: string | null
    experiment?: RecommendationExperiment | null
    modelFallback?: string | null
    scoring: string
    /** null when no survey answers were used. */
    survey: string | null
    interestList: string | null
    /** The course tag set used; null if none was. */
    tags: string | null
    /** The list of individually arranged courses ranked after regular ones; null if none was used. */
    arranged: string | null
    /** The embedding artifact used to match interests (model-made, unreviewed); null: subject tags only. */
    vectors: string | null
    engine: string
    contract: string
    data: string
    catalogYear: string
    record: string
  }
  /** none: nothing saved. unreadable: saved answers didn't pass validation and were ignored. */
  survey: "used" | "none" | "unreadable"
  /** true: the student picked interests; matched by subject-level tags, or by a model when versions.vectors is set. */
  interestMatching: boolean
  /** true: the student marked topics of less interest, which no reviewed tag can act on yet. */
  lowerInterestIgnored: boolean
  /** What the ranker was given; echoed into "shown" events for offline evaluation. */
  capture: {
    /** The answers actually used, keyed by survey_v1 question id; empty without a survey. */
    survey: Record<string, string | string[] | undefined>
    /** How many courses were ranked, including those not returned. */
    candidates: number
    featureVersion: string
  }
  /** false: no declared major, so requirement progress doesn't affect the order. */
  requirementProgress: boolean
  /** Courses left out: marked not interested, or eligibility or offering couldn't be confirmed. */
  excluded: { dismissed: number; needsCheck: number }
  /** What the requirement flags don't account for. */
  caveats: string[]
}

/** A course the student liked on a recommendation list. */
export type LikedCourse = { courseCode: string; title: string | null; credits: { min: number; max: number } | null }

export type Conversation = { id: string; title: string; createdAt: string; updatedAt: string }

export type ChatRole = "user" | "assistant" | "tool"

export type ChatMessage = { id: string; role: ChatRole; content: string; sources: unknown; createdAt: string }

/* The advisor (#10). An assistant message's `sources` holds AdvisorMeta, written only by the server. */

export type AdvisorStatus = AuditStatus | "at_risk" | "upcoming" | "eligible" | "pending" | "not_eligible" | "info"

/** One thing the academic engine said. `text` carries no name, email, grade or GPA value. */
export type AdvisorFact = { id: string; status: AdvisorStatus; text: string; sources: SourceReference[] }

/** A passage from a UF catalog page, word for word, with where and when it was read. */
export type AdvisorQuote = SourceReference & {
  text: string
  /** The catalog year the page text belongs to; absent or empty when the source didn't say. */
  catalogYear?: string
  /**
   * Set by the server by comparing catalogYear with the student's profile: same year, a different one, or
   * not comparable (either side unknown). Absent on messages saved before this field existed.
   */
  yearCheck?: "same" | "differs" | "unknown"
}

/** Why the AI didn't answer and the engine did. */
export type AdvisorNotice = "no_key" | "quota" | "usage_check" | "timeout" | "provider_quota" | "provider_error" | "validation" | "stale"

/** Inputs checked before/after generating an answer. No provider prompt or student identity. */
export type AdvisorEvidence = {
  recordVersion: number
  programId: string
  catalogYear: string
  entryTerm: string
  dataVersion: string
  contractVersion: string
  engineVersion: string
  planVersion: string | null
  recommendationVersion: string | null
  scheduleVersion: string | null
}

export type AdvisorMeta = {
  version: 1
  /** ai: service/engine facts the AI picked and ordered. engine: facts without the AI. unknown: no answer. Never model-written prose. */
  kind: "ai" | "engine" | "unknown"
  notice: AdvisorNotice | null
  sources: SourceReference[]
  /** Catalog passages the AI picked by id; absent when none. Found by similarity search, so one may not apply. */
  quotes?: AdvisorQuote[]
  /** The coursework version the answer was based on, or null when no record was read. */
  recordVersion: number | null
  /** Optional on older stored messages. */
  evidence?: AdvisorEvidence
}

export type AdvisorReply = { question: ChatMessage; answer: ChatMessage }

export type Weekday = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN"

export type MeetingKind = "lecture" | "lab" | "discussion" | "exam"

/**
 * RateMyProfessors summary numbers for one professor. null when RMP has no
 * value. Comes from tools/rmp (a weekly import); never review text.
 */
export type ProfessorRating = {
  /** RMP's professor id: ratemyprofessors.com/professor/<rmpId>. */
  rmpId: number
  /** 1-5. */
  quality: number | null
  /** 1-5. */
  difficulty: number | null
  /** 0-100. */
  wouldTakeAgainPercent: number | null
  numRatings: number
}

export type Instructor = {
  name: string
  /** null when no RMP profile could be matched with confidence. */
  rating: ProfessorRating | null
}

/** One weekly class meeting for the schedule calendar (exams extend it with a date). */
export type ScheduleMeeting = {
  id: string
  courseCode: string
  title: string
  section: string
  classNumber?: string | null
  kind: MeetingKind
  /**
   * Local America/New_York wall-clock time ("HH:MM", 24h). null when the
   * meeting is TBA or asynchronous: it is listed, never given an invented time.
   */
  time: { day: Weekday; start: string; end: string } | null
  /** null when TBA or online. */
  location: string | null
  online: boolean
  /** Empty when UF hasn't named one yet ("Staff"). Same for every meeting of a section. */
  instructors: Instructor[]
  /** The colour the student picked for the course; unset keeps the kind's colour. Exams stay orange. */
  color?: CourseColor | null
}

/** A one-off exam. `time.day` is the date's weekday. */
export type ScheduleExam = ScheduleMeeting & {
  /** "YYYY-MM-DD"; null if it was saved without one. */
  date: string | null
}

/** The primary schedule of one semester: the classes that repeat each week, and the dated exams. */
export type TermSchedule = {
  /** UF term code ("2271"). */
  termCode: string
  term: string
  /** Semesters to switch between, oldest first: the current one, open ones, and any the student has a schedule in. */
  terms: ScheduleTerm[]
  /** Weekly meetings, and classes with none (time null). Exams are never in here. */
  meetings: ScheduleMeeting[]
  /** Oldest first, undated last. */
  exams: ScheduleExam[]
}

/*
 * Schedule builder: the student's saved schedules for a term. Meeting times
 * are what the student entered (UF's public data has none). Nothing here
 * checks for time conflicts or registration problems.
 */

export type ScheduleTerm = { code: string; name: string }

/** One meeting as the student entered it. All times "HH:MM", 24h, Gainesville time. */
export type MeetingEntry = {
  kind: MeetingKind
  /** Weekly meetings only; null with no times means TBA or asynchronous. Always null for an exam (its date says the day). */
  day: Weekday | null
  start: string | null
  end: string | null
  /** Exams only, "YYYY-MM-DD". */
  examDate: string | null
  location: string | null
  online: boolean
}

/** A time the student keeps free, e.g. work or practice. */
export type BlockedTime = { label: string; day: Weekday; start: string; end: string }

export type SavedSection = {
  classNumber: string
  /** "COP3502C" */
  courseCode: string
  section: string
  title: string
  /** From the schedule data; null when the section doesn't say. */
  credits: { min: number; max: number } | null
  delivery: Delivery | null
  instructors: Instructor[]
  meetings: MeetingEntry[]
}

/**
 * What the student entered about a class they're planning: the section they
 * picked and its meeting times. Kept by term and course, not by schedule.
 * Section, credits, delivery and instructors come from the published schedule.
 */
export type ClassDetail = {
  /** "2271" */
  term: string
  /** "COP3503C" */
  courseCode: string
  /** null until a section is picked. */
  classNumber: string | null
  section: string | null
  credits: { min: number; max: number } | null
  delivery: Delivery | null
  instructors: Instructor[]
  meetings: MeetingEntry[]
  /** The teacher as the student typed it, for a term whose sections aren't in the schedule data. */
  instructor?: string | null
}

/**
 * PUT /api/class-details: replaces what's saved for that term and course. Open
 * terms and terms already under way or over; `instructor` only where no section is picked.
 */
export type ClassDetailSave = { term: string; courseCode: string; classNumber: string | null; meetings: MeetingEntry[]; instructor?: string | null }

/** PUT /api/coursework/grade: the grade for a class this term, which counts once picked. null takes it back. */
export type GradeSave = { term: string; courseCode: string; grade: string | null }

/** GET /api/class-details/teachers: who UF listed for a course, suggested while typing a teacher. */
export type TeacherSuggestions = { term: string; courseCode: string; inTerm: Instructor[]; otherTerms: Instructor[] }

export type ClassDetailList = { details: ClassDetail[] }

/** GET/PUT /api/course-colors: the colour picked for each course, by course code. Unlisted courses keep the defaults. */
export type CourseColors = { colors: Record<string, CourseColor> }
export type CourseColorSave = { courseCode: string; color: CourseColor | null }

/** GET/PUT /api/audit/dismissals: the keys of the audit warnings the student dismissed. */
export type AuditDismissals = { keys: string[] }
export type AuditDismissalSave = { key: string; dismissed: boolean }

export type SavedSchedule = {
  id: string
  /** "2271" */
  term: string
  name: string
  /** The one the Schedule page shows. Exactly one per term once the student has any. */
  isPrimary: boolean
  version: number
  /** ISO timestamp. */
  updatedAt: string
  /** Sum of the sections' credits. */
  credits: { min: number; max: number }
  sections: SavedSection[]
  blocks: BlockedTime[]
}

export type ScheduleList = {
  term: ScheduleTerm
  /** Terms the schedule data covers that are still open, oldest first. */
  terms: ScheduleTerm[]
  schedules: SavedSchedule[]
}

/** PUT /api/schedules/:id. Replaces the whole schedule; `version` is the one loaded. */
export type ScheduleSave = {
  version: number
  name: string
  sections: { classNumber: string; meetings: MeetingEntry[] }[]
  blocks: BlockedTime[]
}

/**
 * The schedule engine's registration check of a SAVED schedule
 * (lib/engines/schedule, Haadi). fail: something breaks a rule. unknown: no
 * error, but something couldn't be decided. pass: nothing found in what was
 * checked; `caveats` lists what never is (seats, holds...).
 */
export type ScheduleCheck = {
  scheduleId: string
  /** The saved version this check is of. */
  version: number
  status: "pass" | "unknown" | "fail"
  /** Overlaps only, blocked times included. Never no_conflict while a time is unknown. */
  timeStatus: "no_conflict" | "unknown" | "conflict"
  /** null when a course's hours aren't known. */
  credits: { min: number; max: number } | null
  courses: {
    courseCode: string
    classNumber: string | null
    section: string | null
    /** null: not evaluated. */
    eligibility: "eligible" | "pending" | "not_eligible" | "unknown" | null
    times: "known" | "asynchronous" | "unknown"
  }[]
  /** courseCodes and classNumbers name the classes an issue is about; both empty for schedule-wide ones. */
  issues: { severity: "error" | "unknown" | "warning"; code: string; message: string; courseCodes: string[]; classNumbers: string[] }[]
  /** What wasn't checked at all. Always shown with the result. */
  caveats: string[]
}

export type ScheduleCreate = { term: string; name: string; /** Copy another of the student's schedules in the same term. */ copyFrom?: string }

/*
 * Degree audit and Critical Tracking. PROVISIONAL: taken from the engine plan
 * in issue #8 ("The 5 answers", 1 and 4). Shaun's engine owns these shapes;
 * confirm or replace them when it publishes its own.
 */

/** #8: every answer is one of these. Missing data or rules give "unknown", never a guess. */
export type AuditStatus = "met" | "in_progress" | "not_met" | "unknown"

export type RequirementCategory = "major" | "gen_ed" | "minor"

/** Where a rule came from: catalog page and when it was read. */
export type SourceReference = {
  label: string
  url: string
  /** ISO timestamp. */
  fetchedAt: string
}

export type CountedCourse = {
  courseCode: string
  /** null while the course is in progress. */
  grade: string | null
  credits: number
  term: string
  /** How it counts, as the engine says: a UF course, transfer, dual enrollment, exam credit or a substitution. */
  source: "uf" | "transfer" | "dual_enrollment" | "exam" | "substitution"
  inProgress: boolean
}

export type RequirementResult = {
  id: string
  /** The program it belongs to; a Gen Ed row shared by programs names one of them. */
  programId: string
  category: RequirementCategory
  title: string
  status: AuditStatus
  /** null when the requirement isn't measured that way. */
  needed: { credits: number | null; courses: number | null }
  earned: { credits: number; courses: number }
  counted: CountedCourse[]
  /** What would finish it, as UF words it ("COT 3100", "One of ENC 3246, ENC 2210"). */
  stillToTake: string[]
  /** One short sentence. */
  reason: string
  sources: SourceReference[]
}

/** Only the UF cumulative GPA: the engine doesn't compute major or upper-division GPAs. */
export type GpaKind = "overall"

export type GpaResult = {
  kind: GpaKind
  /** null when there is nothing to average yet, or the rule is unknown. */
  value: number | null
  note?: string
}

/** UF General Education credit on the student's record, by the catalog's designation on each course. */
export type GenEdProgress = {
  areas: {
    area: "composition" | "humanities" | "mathematics" | "biological" | "physical" | "social" | "international"
    label: string
    /** Passed (or exam) credit with this designation. */
    credits: number
    /** Credit in progress or registered with it. */
    inProgress: number
    courses: string[]
  }[]
  /** Words toward UF's writing requirement, from courses that carry a word count. */
  writingWords: number
  /** A Florida AA meets UF's Gen Ed. */
  floridaAA: boolean
}

export type DegreeAudit = {
  program: { id: string; name: string; catalogYear: string }
  /** Coursework version the audit was run against. */
  recordVersion: number
  generatedAt: string
  credits: {
    /** Every passed credit on the record: UF, transfer, exam and elective credit. */
    earned: number
    /** Every credit being taken now. */
    inProgress: number
    /** What the program's requirements add up to. null when the catalog doesn't let the engine work it out. */
    required: number | null
    /** Still needed by open requirements once current courses pass. null when a requirement doesn't state its credits. */
    remaining: number | null
    /** Passed credits the audit applied to a requirement. `percentComplete` is counted / required. */
    counted: number
    /** In-progress credits applied to a requirement. */
    countedInProgress: number
    /** Earned credits no requirement here uses (extra transfer, exam or elective credit, free electives). 0 when none. */
    notCounted: number
    /** UF credits as the plan counts them: finished (taken) and this term (now). No AP, transfer or later terms.
     *  passed: finished classes with a passing grade on record, so none still waiting on one. */
    uf: { taken: number; now: number; passed: number }
  }
  /** UF's official current term. */
  currentTerm: string
  /**
   * UF credits per term from the record, oldest first, for the dashboard's term bars.
   * passed is null when a finished UF course there has no grade yet.
   */
  terms: { term: string; passed: number | null; inProgress: number }[]
  /** Counted credits as a share of required, 0-100. From the engine, not computed by the UI (#21). null when the required total is unknown. */
  percentComplete: number | null
  gpa: GpaResult[]
  requirements: RequirementResult[]
  /** Courses counting toward more than one requirement. */
  sharedCourses: { courseCode: string; requirementIds: string[] }[]
  /** Everything the engine couldn't decide. */
  unknowns: { requirementId: string | null; message: string }[]
  /** UF Gen Ed by area, which the program's own requirements only partly check. */
  genEd: GenEdProgress
  /** Every program audited (the main plan's), with its own requirements' progress; Gen Ed apart. */
  programs: AuditProgram[]
  /** What to fix, then warnings that can be dismissed. */
  items: AuditItem[]
}

export type AuditProgram = { id: string; name: string; kind: "major" | "minor" | "certificate"; requirementsDone: number; requirementsTotal: number }

export type AuditItem = {
  /** Stable across loads, so a dismissed warning stays dismissed. */
  key: string
  /** fix: goes away once done. warning: can only be dismissed. */
  kind: "fix" | "warning"
  title: string
  detail: string | null
  programId: string | null
  requirementId: string | null
  action: { label: string; href: string } | null
  /** A warning that can't be dismissed: the only to-do the student has for that unknown. */
  stays?: true
}

/** #8 answer 4. */
/** "upcoming": not due yet and not started, so neither met nor missed. */
export type TrackingStatus = "met" | "at_risk" | "not_met" | "upcoming" | "unknown"

export type TrackingMilestone = {
  id: string
  /** Semester number in the program's tracking plan (1 = first). */
  semester: number
  description: string
  /** The term this must be done by, for this student ("Spring 2027"). */
  deadlineTerm: string
  status: TrackingStatus
  reason: string
  sources: SourceReference[]
}

export type TrackingProgram = { programId: string; programName: string; milestones: TrackingMilestone[]; nextDeadline: TrackingMilestone | null }

export type TrackingResult = {
  milestones: TrackingMilestone[]
  /** The earliest milestone that isn't met yet, or null. */
  nextDeadline: TrackingMilestone | null
  /** Every program with tracking; the fields above are the first's. */
  programs?: TrackingProgram[]
}

/*
 * Course catalog (#21 /courses). PROVISIONAL, but ours: the catalog tables
 * are #6/#8 work we own (see docs/database.md), so these shapes don't wait on
 * another team. Eligibility is deliberately absent until Shaun's engine (#8)
 * provides it; screens must not work it out themselves.
 */

export type GenEdArea = "composition" | "humanities" | "social" | "biological" | "physical" | "mathematics" | "international"

export type Quest = "quest1" | "quest2" | "quest3"

/** UF SOC delivery codes. */
export type Delivery = "PC" | "HB" | "PD" | "AD"

export type CourseFilters = {
  /** Code or words in the name: "cop3530", "COP 3530", "calculus". */
  q?: string
  /** Department slug, e.g. "computer_and_information_science_and_engineering". */
  department?: string
  /** 1000, 2000, 3000 or 4000. */
  level?: number
  genEd?: GenEdArea | Quest
  /** Exact credit count. */
  credits?: number
  /** 1-based. A page past the end returns the last page, and the reply's `page` says which one. */
  page?: number
}

export type CourseSummary = {
  /** Catalog id: "cop3530". */
  id: string
  /** As UF prints it: "COP 3530". */
  code: string
  name: string
  /** null for a schedule-only course with no section in the open terms; show "Credits not listed", never 0. */
  credits: { min: number; max: number } | null
  genEd: GenEdArea[]
  quest: Quest | null
  department: { slug: string; name: string }
  level: number
  /** Offered in the upcoming term (CourseSearchResult.term). */
  offeredNextTerm: boolean
  /**
   * Highest RMP quality among the upcoming term's instructors with at least
   * 5 ratings. null when there's no such instructor.
   */
  bestRating: { quality: number; instructor: string } | null
}

export type CourseSearchResult = {
  results: CourseSummary[]
  total: number
  page: number
  pageSize: number
  /** The term "offered" and "bestRating" refer to. */
  term: { code: string; name: string }
  /** Every department that has courses, for the filter. */
  departments: { slug: string; name: string }[]
}

export type CourseSection = {
  section: string
  classNumber: string
  delivery: Delivery
}

/** Sections taught by the same instructor(s), sorted best-rated first. */
export type InstructorSections = {
  instructors: Instructor[]
  sections: CourseSection[]
}

export type CourseDetail = CourseSummary & {
  description: string
  requisites: { kind: "prereq" | "coreq"; status: "complete" | "partial" | "unparsed"; text: string }[]
  /** Seasons it has run in since Fall 2021: "fall", "spring", "summer". */
  seasons: string[]
  /** Upcoming term first. Empty sections means it isn't offered that term. */
  terms: { code: string; name: string; groups: InstructorSections[] }[]
  source: SourceReference
}

/** Shown in the app footer so students know how current the data is. */
export type DataFreshness = {
  catalogYear: string
  /** ISO timestamp of the last schedule (SOC) data refresh. */
  scheduleUpdatedAt: string
}

export type ApiRequest = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string
  body?: unknown
}

export type Transport = (request: ApiRequest) => Promise<ApiResult<unknown>>
