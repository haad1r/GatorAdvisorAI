import type {
  ClassDetail,
  ClassDetailList,
  ClassDetailSave,
  CourseColorSave,
  CourseColors,
  GradeSave,
  TeacherSuggestions,
  AdvisorReply,
  ApiRequest,
  ApiResult,
  ChatMessage,
  Conversation,
  LikedCourse,
  RecommendationEventBatch,
  RecommendationList,
  Coursework,
  CourseDetail,
  CourseEligibility,
  CourseFilters,
  CourseSearchResult,
  AuditDismissals,
  AuditDismissalSave,
  DegreeAudit,
  DataFreshness,
  ImportDocument,
  ImportPreview,
  PlanMoveChoices,
  PlanEstimate,
  PlanRequest,
  PlanResponse,
  PlanView,
  WhatIfRequest,
  WhatIfView,
  TermSchedule,
  Profile,
  ProgramList,
  SavedSchedule,
  ScheduleCheck,
  ScheduleCreate,
  ScheduleList,
  ScheduleSave,
  SurveySubmission,
  TrackingResult,
  Transport,
} from "./types"

function toQuery(params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v))
  const text = q.toString()
  return text ? `?${text}` : ""
}

export function createApiClient(transport: Transport) {
  const call = <T>(request: ApiRequest) =>
    transport(request) as Promise<ApiResult<T>>

  return {
    getProfile: () => call<Profile>({ method: "GET", path: "/api/profile" }),
    saveProfile: (profile: Profile) =>
      call<Profile>({ method: "PUT", path: "/api/profile", body: profile }),

    getLatestSurvey: () =>
      call<SurveySubmission | null>({ method: "GET", path: "/api/survey" }),
    submitSurvey: (submission: SurveySubmission) =>
      call<SurveySubmission>({ method: "POST", path: "/api/survey", body: submission }),

    getCoursework: () => call<Coursework>({ method: "GET", path: "/api/coursework" }),
    saveCoursework: (coursework: Coursework) =>
      call<Coursework>({ method: "PUT", path: "/api/coursework", body: coursework }),

    /** Reads a PDF and returns what it found. Saves nothing. */
    parseImport: (file: File, document: ImportDocument) => {
      const body = new FormData()
      body.set("file", file)
      body.set("document", document)
      return call<ImportPreview>({ method: "POST", path: "/api/import/parse", body })
    },

    /** #8 answer 1. Provisional shape. */
    getAudit: () => call<DegreeAudit>({ method: "GET", path: "/api/audit" }),
    getAuditDismissals: () => call<AuditDismissals>({ method: "GET", path: "/api/audit/dismissals" }),
    setAuditDismissal: (body: AuditDismissalSave) => call<AuditDismissals>({ method: "PUT", path: "/api/audit/dismissals", body }),
    /** #8 answer 4. Provisional shape. */
    getTracking: () => call<TrackingResult>({ method: "GET", path: "/api/tracking" }),

    /** The main plan, or one of the student's plans by id. */
    getPlan: (id?: string) => call<PlanResponse>({ method: "GET", path: id ? `/api/plan?id=${encodeURIComponent(id)}` : "/api/plan" }),
    /** A plan for these choices, without saving it. */
    generatePlan: (request: PlanRequest) => call<PlanView>({ method: "POST", path: "/api/plan/generate", body: request }),
    /** Saves the choices; `version` is the saved plan's (0 for the first save). */
    savePlan: (version: number, request: PlanRequest, id?: string) =>
      call<PlanResponse>({ method: "PUT", path: "/api/plan", body: { version, ...request, ...(id && { id }) } }),
    /** A new plan, copied from the main one (or `copyFrom`), optionally adding a program on top of the major. */
    createPlan: (body: { name?: string; copyFrom?: string; addProgram?: string; request?: PlanRequest }) => call<PlanResponse>({ method: "POST", path: "/api/plans", body }),
    /** Credits each program adds on top of the ones before it, for the New plan page. */
    estimatePlan: (programIds: string[]) => call<PlanEstimate>({ method: "POST", path: "/api/plan/estimate", body: { programIds } }),
    /** Rename a plan, or make it the main one. */
    updatePlan: (id: string, body: { name?: string; primary?: true }) =>
      call<PlanResponse>({ method: "PATCH", path: `/api/plans/${encodeURIComponent(id)}`, body }),
    deletePlan: (id: string) => call<PlanResponse>({ method: "DELETE", path: `/api/plans/${encodeURIComponent(id)}` }),
    /** Adds a course to the saved plan in that term, only if the planner can place it there. */
    addToPlan: (courseCode: string, term: string) => call<PlanResponse>({ method: "POST", path: "/api/plan/add", body: { courseCode, term } }),
    /** Where a planned course could go: each term, and each class it could trade places with, with what each breaks. Saves nothing. */
    planMoveOptions: (request: PlanRequest, courseCode: string) =>
      call<PlanMoveChoices>({ method: "POST", path: "/api/plan/move", body: { ...request, courseCode } }),
    whatIf: (request: WhatIfRequest) => call<WhatIfView>({ method: "POST", path: "/api/what-if", body: request }),

    getRecommendations: () => call<RecommendationList>({ method: "GET", path: "/api/recommendations" }),
    recordRecommendationEvents: (batch: RecommendationEventBatch) =>
      call<null>({ method: "POST", path: "/api/recommendations/events", body: batch }),
    getDismissedCourses: () => call<{ courseCodes: string[] }>({ method: "GET", path: "/api/recommendations/dismissed" }),
    getLikedCourses: () => call<{ courses: LikedCourse[] }>({ method: "GET", path: "/api/recommendations/liked" }),

    getConversations: () => call<Conversation[]>({ method: "GET", path: "/api/conversations" }),
    startConversation: (title?: string) => call<Conversation>({ method: "POST", path: "/api/conversations", body: { title } }),
    renameConversation: (conversationId: string, title: string) =>
      call<Conversation>({ method: "PATCH", path: `/api/conversations/${encodeURIComponent(conversationId)}`, body: { title } }),
    deleteConversation: (conversationId: string) => call<null>({ method: "DELETE", path: `/api/conversations/${encodeURIComponent(conversationId)}` }),
    getMessages: (conversationId: string) =>
      call<ChatMessage[]>({ method: "GET", path: `/api/conversations/${encodeURIComponent(conversationId)}/messages` }),
    sendMessage: (conversationId: string, content: string) =>
      call<ChatMessage>({ method: "POST", path: `/api/conversations/${encodeURIComponent(conversationId)}/messages`, body: { content } }),

    /** Saves the question and the advisor's answer to it (#10). */
    askAdvisor: (conversationId: string, content: string) =>
      call<AdvisorReply>({ method: "POST", path: `/api/conversations/${encodeURIComponent(conversationId)}/reply`, body: { content } }),

    /** #21 /courses. Provisional shape (ours). */
    getCourses: (filters: CourseFilters = {}) =>
      call<CourseSearchResult>({ method: "GET", path: `/api/courses${toQuery(filters)}` }),
    getCourse: (id: string) => call<CourseDetail>({ method: "GET", path: `/api/courses/${encodeURIComponent(id)}` }),
    getEligibility: (id: string) =>
      call<CourseEligibility>({ method: "GET", path: `/api/courses/${encodeURIComponent(id)}/eligibility` }),

    getDataFreshness: () => call<DataFreshness>({ method: "GET", path: "/api/meta/freshness" }),

    /** The majors and catalog years a profile can use. */
    getPrograms: (kind: "major" | "minor" | "certificate" = "major") =>
      call<ProgramList>({ method: "GET", path: kind === "major" ? "/api/programs" : `/api/programs?kind=${kind}` }),

    /**
     * Deletes the account and every private record. Only resolves ok once
     * everything is gone; a partial failure comes back as an error.
     */
    deleteAccount: () => call<null>({ method: "DELETE", path: "/api/account" }),

    /** The primary schedule of one semester ("2271"); the current one when no code is given. */
    getSchedule: (term?: string) => call<TermSchedule>({ method: "GET", path: `/api/schedule${toQuery({ term })}` }),

    /** Saved schedules for a term ("2271"); without one, the latest open term. */
    getSchedules: (term?: string) => call<ScheduleList>({ method: "GET", path: `/api/schedules${toQuery({ term })}` }),
    createSchedule: (create: ScheduleCreate) => call<SavedSchedule>({ method: "POST", path: "/api/schedules", body: create }),
    /** Replaces the whole schedule; a stale `version` comes back as STALE_WRITE. */
    saveSchedule: (id: string, save: ScheduleSave) =>
      call<SavedSchedule>({ method: "PUT", path: `/api/schedules/${encodeURIComponent(id)}`, body: save }),
    deleteSchedule: (id: string) => call<ScheduleList>({ method: "DELETE", path: `/api/schedules/${encodeURIComponent(id)}` }),
    /** The schedule engine's registration check of the saved version. Saves nothing. */
    checkSchedule: (id: string) => call<ScheduleCheck>({ method: "POST", path: `/api/schedules/${encodeURIComponent(id)}/check` }),
    /** What the student entered about planned classes, for one term or all. */
    getClassDetails: (term?: string) => call<ClassDetailList>({ method: "GET", path: `/api/class-details${toQuery({ term })}` }),
    saveClassDetail: (detail: ClassDetailSave) => call<ClassDetail>({ method: "PUT", path: "/api/class-details", body: detail }),
    getCourseColors: () => call<CourseColors>({ method: "GET", path: "/api/course-colors" }),
    saveCourseColor: (save: CourseColorSave) => call<CourseColors>({ method: "PUT", path: "/api/course-colors", body: save }),
    saveGrade: (save: GradeSave) => call<GradeSave>({ method: "PUT", path: "/api/coursework/grade", body: save }),
    getTeacherSuggestions: (term: string, courseCode: string) =>
      call<TeacherSuggestions>({ method: "GET", path: `/api/class-details/teachers${toQuery({ term, courseCode })}` }),
    clearClassDetail: (term: string, courseCode: string) =>
      call<ClassDetailList>({ method: "DELETE", path: `/api/class-details${toQuery({ term, courseCode })}` }),
    makePrimarySchedule: (id: string) =>
      call<ScheduleList>({ method: "POST", path: `/api/schedules/${encodeURIComponent(id)}/primary` }),
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
