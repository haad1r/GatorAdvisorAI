import type {
  AuditDismissalSave,
  CourseColorSave,
  ClassDetail,
  ClassDetailSave,
  GradeSave,
  PlanView,
  AdvisorMeta,
  ApiError,
  ApiResult,
  ChatMessage,
  Conversation,
  RecommendationEventBatch,
  Coursework,
  PlanRequest,
  Profile,
  SavedSchedule,
  ScheduleCreate,
  ScheduleSave,
  SurveySubmission,
  WhatIfRequest,
} from "@/lib/api/types"
import { hasErrors, type FieldErrors } from "@/lib/forms"
import { emptyProfile, PLACEHOLDER_CATALOG_YEARS, PLACEHOLDER_MAJOR_OPTIONS } from "@/lib/onboarding"
import { validateSurvey } from "@/lib/survey"
import { profileErrors } from "@/lib/programs"
import { gradeError, emptyCoursework, validateCoursework } from "@/lib/coursework"
import {
  courseworkFixture,
  eligibilityFixture,
  freshnessFixture,
  importPreviewFixture,
  profileFixture,
  programsFixture,
  surveyFixture,
} from "./fixtures"
import { auditFixture, trackingFixture } from "./audit-fixtures"
import { advisorQuotesFixture } from "./advisor-fixtures"
import { recommendationsFixture } from "./recommendation-fixtures"
import { minorsFixture, mockEstimate, mockMoveOptions, mockPlan, mockWhatIf, planDefaults, planTermOptions } from "./plan-fixtures"
import { validatePlanRequest } from "@/lib/plan"
import { getCourse, searchCourses, teacherSuggestions } from "./courses"
import { mockCheck, mockCreate, mockDelete, mockList, mockMakePrimary, mockSave, mockTermSchedule, seedSchedules } from "./schedules"
import { classesFromSchedule, clearClass, listClasses, saveClass, type ClassStore } from "./class-details"
import { withColors, type CourseColor } from "@/lib/course-colors"

type MockPlan = { id: string; name: string; primary: boolean; version: number; request: PlanRequest }

type Store = {
  profile: Profile
  coursework: Coursework
  survey: SurveySubmission | null
  plans: MockPlan[]
  dismissed: Set<string>
  liked: Set<string>
  conversations: (Conversation & { messages: ChatMessage[] })[]
  /** Seeded on first use (the fixture loads lazily). */
  schedules: SavedSchedule[] | null
  /** What's been entered about planned classes. */
  classes: ClassStore
  /** Grades picked for this term's classes, keyed "Fall 2026|PHY2048". */
  grades: Map<string, string | null>
  /** Course colours by course code. */
  colors: Record<string, CourseColor>
  /** Audit warnings the student dismissed. */
  auditDismissed: Set<string>
}

let store: Store = freshStore()

function freshStore(): Store {
  return structuredClone({
    profile: profileFixture,
    coursework: courseworkFixture,
    survey: surveyFixture,
    plans: [],
    dismissed: new Set<string>(),
    liked: new Set<string>(),
    conversations: [],
    schedules: null,
    classes: new Map<string, ClassDetail>(),
    grades: new Map<string, string | null>(),
    colors: {} as Record<string, CourseColor>,
    auditDismissed: new Set<string>(),
  })
}

async function schedules() {
  store.schedules ??= await seedSchedules()
  return store.schedules
}

export function resetMockStore() {
  store = freshStore()
}

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data: structuredClone(data) }
}

function fail(error: ApiError): ApiResult<never> {
  return { ok: false, error }
}

function invalid(fieldErrors: FieldErrors): ApiResult<never> {
  return fail({
    code: "VALIDATION_ERROR",
    message: "Some fields need fixing.",
    fieldErrors,
  })
}



/** Path params (":id") arrive in query. Handlers may be async (e.g. lazy-loaded fixtures). */
type Handler = (body: unknown, query: URLSearchParams) => ApiResult<unknown> | Promise<ApiResult<unknown>>

const mainPlan = () => store.plans.find((p) => p.primary) ?? store.plans.at(-1)
let planCounter = 0
const mockPlanId = () => `00000000-0000-4000-8000-${String(++planCounter).padStart(12, "0")}`

/** As the real plan response: each planned class in a term with a schedule carries what was entered about it. */
function withClasses(view: PlanView): PlanView {
  for (const t of view.terms) if (t.code) for (const c of t.courses) c.details = store.classes.get(`${t.code}|${c.courseCode}`) ?? null
  for (const t of view.history)
    for (const c of t.courses) {
      c.details = store.classes.get(`${t.code}|${c.courseCode}`) ?? null
      const picked = store.grades.get(`${t.term}|${c.courseCode}`)
      if (picked !== undefined) c.grade = picked
    }
  return view
}

function mockPlanResponse(id: string | null) {
  const plan = (id && store.plans.find((p) => p.id === id)) || mainPlan()
  return {
    plans: store.plans.map((p) => {
      const view = mockPlan(p.request)
      return { id: p.id, name: p.name, primary: p.primary, adds: view.adds.map((a) => a.name), credits: view.credits.uf.total }
    }),
    saved: plan ? { id: plan.id, name: plan.name, version: plan.version, savedAt: "2026-11-29T12:00:00Z", request: plan.request, stale: false } : null,
    plan: plan ? withClasses(mockPlan(plan.request)) : null,
    defaults: planDefaults,
    termOptions: planTermOptions,
    firstTerm: planTermOptions[0],
  }
}

/** Saves into a plan, or makes the first one; a version mismatch is a stale write. */
function savePlanMock(id: string | undefined, version: number, request: PlanRequest): { id: string } | { error: { code: "STALE_WRITE"; message: string } } {
  const plan = id ? store.plans.find((p) => p.id === id) : undefined
  if ((plan?.version ?? 0) !== version) return { error: { code: "STALE_WRITE", message: "Your plan was changed somewhere else." } }
  if (plan) {
    plan.version = version + 1
    plan.request = structuredClone(request)
    return { id: plan.id }
  }
  const created: MockPlan = { id: mockPlanId(), name: "My plan", primary: store.plans.length === 0, version: 1, request: structuredClone(request) }
  store.plans.push(created)
  return { id: created.id }
}

export const routes: Record<string, Handler> = {
  "GET /api/meta/freshness": () => ok(freshnessFixture),

  "GET /api/schedule": async (_body, query) => {
    const r = mockTermSchedule(await schedules(), query.get("term"))
    return r.ok ? { ok: true, data: { ...r.data, meetings: withColors(r.data.meetings, store.colors) } } : r
  },
  "GET /api/course-colors": () => ok({ colors: store.colors }),
  "PUT /api/course-colors": (body) => {
    const { courseCode, color } = body as CourseColorSave
    if (color) store.colors[courseCode] = color
    else delete store.colors[courseCode]
    return ok({ colors: store.colors })
  },

  "GET /api/schedules": async (_body, query) => mockList(await schedules(), query.get("term")),
  "POST /api/schedules": async (body) => mockCreate(await schedules(), body as ScheduleCreate),
  "PUT /api/schedules/:id": async (body, query) => {
    const saved = await mockSave(await schedules(), query.get("id") ?? "", body as ScheduleSave)
    if (saved.ok) classesFromSchedule(store.classes, saved.data)
    return saved
  },
  "GET /api/class-details": (_body, query) => ok({ details: listClasses(store.classes, query.get("term")) }),
  "PUT /api/class-details": (body) => saveClass(store.classes, body as ClassDetailSave),
  "GET /api/class-details/teachers": (_body, query) => teacherSuggestions(query.get("term") ?? "", query.get("courseCode") ?? ""),
  "PUT /api/coursework/grade": (body) => {
    const save = body as GradeSave
    const error = gradeError(save)
    if (error) return invalid({ grade: [error] })
    const taken = mockPlan(planDefaults).history.find((t) => t.term === save.term)
    if (!taken) return invalid({ grade: ["That term hasn't started."] })
    if (!taken.courses.some((c) => c.courseCode === save.courseCode && !c.transfer))
      return fail({ code: "NOT_FOUND", message: "That class isn't on your record for this term." })
    store.grades.set(`${save.term}|${save.courseCode}`, save.grade)
    store.coursework = { ...store.coursework, version: store.coursework.version + 1 }
    return ok(save)
  },
  "DELETE /api/class-details": (_body, query) => ok({ details: clearClass(store.classes, query.get("term") ?? "", query.get("courseCode") ?? "") }),
  "DELETE /api/schedules/:id": async (_body, query) => mockDelete(await schedules(), query.get("id") ?? ""),
  "POST /api/schedules/:id/primary": async (_body, query) => mockMakePrimary(await schedules(), query.get("id") ?? ""),
  "POST /api/schedules/:id/check": async (_body, query) => mockCheck(await schedules(), query.get("id") ?? ""),

  "GET /api/courses": (_body, query) => searchCourses(query),
  "GET /api/courses/:id": (_body, query) => getCourse(query.get("id") ?? ""),
  "GET /api/courses/:id/eligibility": (_body, query) => ok(eligibilityFixture(query.get("id") ?? "")),

  /* Fixed results: they don't recompute when profile or courses change. */
  "GET /api/audit": () => ok({ ...auditFixture, recordVersion: store.coursework.version }),
  "GET /api/tracking": () => ok(trackingFixture),
  "GET /api/audit/dismissals": () => ok({ keys: [...store.auditDismissed] }),
  "PUT /api/audit/dismissals": (body) => {
    const { key, dismissed } = body as AuditDismissalSave
    if (dismissed) store.auditDismissed.add(key)
    else store.auditDismissed.delete(key)
    return ok({ keys: [...store.auditDismissed] })
  },

  "GET /api/profile": () => ok(store.profile),

  "GET /api/programs": (_body, query) =>
    ok(query.get("kind") === "minor" ? minorsFixture : query.get("kind") === "certificate" ? { catalogYears: programsFixture.catalogYears, programs: [] } : programsFixture),

  "PUT /api/profile": (body) => {
    const profile = body as Profile
    const errors = profileErrors(profile, programsFixture)
    // Until onboarding uses /api/programs (Zain, task 3), the mock also takes its placeholder values; the real route doesn't.
    if (PLACEHOLDER_MAJOR_OPTIONS.some((o) => o.value === profile.major)) delete errors.major
    if (PLACEHOLDER_CATALOG_YEARS.some((o) => o.value === profile.catalogYear)) delete errors.catalogYear
    if (hasErrors(errors)) return invalid(errors)
    store.profile = structuredClone(profile)
    return ok(store.profile)
  },

  "GET /api/survey": () => ok(store.survey),

  "POST /api/survey": (body) => {
    // Same check the real endpoint will run (lib/survey.ts).
    const errors = validateSurvey(body)
    if (hasErrors(errors)) return invalid(errors)
    store.survey = structuredClone(body as SurveySubmission)
    return ok(store.survey)
  },

  "DELETE /api/account": () => {
    store = {
      profile: structuredClone(emptyProfile),
      coursework: { ...emptyCoursework(), version: store.coursework.version + 1 },
      survey: null,
      plans: [],
      dismissed: new Set(),
      liked: new Set(),
      conversations: [],
      schedules: [],
      classes: new Map(),
      grades: new Map(),
      colors: {},
      auditDismissed: new Set(),
    }
    return ok(null)
  },

  "GET /api/coursework": () => ok(store.coursework),

  "GET /api/recommendations": () => ok(recommendationsFixture(store.dismissed)),
  "POST /api/recommendations/events": (body) => {
    for (const e of (body as RecommendationEventBatch).events) {
      if (e.event === "not_interested") store.dismissed.add(e.courseCode)
      else if (e.event === "liked" || e.event === "added_to_plan") store.dismissed.delete(e.courseCode)
      if (e.event === "liked") store.liked.add(e.courseCode)
      else if (e.event === "disliked" || e.event === "not_interested") store.liked.delete(e.courseCode)
    }
    return ok(null)
  },
  "GET /api/recommendations/dismissed": () => ok({ courseCodes: [...store.dismissed].sort() }),
  "GET /api/recommendations/liked": () => {
    const all = recommendationsFixture(new Set()).results
    return ok({
      courses: [...store.liked].sort().map((courseCode) => {
        const r = all.find((x) => x.courseCode === courseCode)
        return { courseCode, title: r?.title ?? null, credits: r?.credits ?? null }
      }),
    })
  },

  "GET /api/conversations": () => ok(store.conversations.map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }))),
  "POST /api/conversations": (body) => {
    const now = new Date().toISOString()
    const conversation = { id: `conversation-${store.conversations.length + 1}`, title: (body as { title?: string }).title ?? "", createdAt: now, updatedAt: now }
    store.conversations.unshift({ ...conversation, messages: [] })
    return ok(conversation)
  },
  "PATCH /api/conversations/:id": (body, query) => {
    const found = store.conversations.find((c) => c.id === query.get("id"))
    if (!found) return fail({ code: "NOT_FOUND", message: "That conversation doesn't exist." })
    const title = (body as { title?: string }).title?.trim() ?? ""
    if (!title) return invalid({ title: ["Give it a name."] })
    if (title.length > 120) return invalid({ title: ["Keep it under 120 characters."] })
    found.title = title
    return ok({ id: found.id, title: found.title, createdAt: found.createdAt, updatedAt: found.updatedAt })
  },
  "DELETE /api/conversations/:id": (_body, query) => {
    const before = store.conversations.length
    store.conversations = store.conversations.filter((c) => c.id !== query.get("id"))
    return store.conversations.length < before ? ok(null) : fail({ code: "NOT_FOUND", message: "That conversation doesn't exist." })
  },
  "GET /api/conversations/:id/messages": (_body, query) => {
    const found = store.conversations.find((c) => c.id === query.get("id"))
    return found ? ok(found.messages) : fail({ code: "NOT_FOUND", message: "That conversation doesn't exist." })
  },
  "POST /api/conversations/:id/messages": (body, query) => {
    const found = store.conversations.find((c) => c.id === query.get("id"))
    if (!found) return fail({ code: "NOT_FOUND", message: "That conversation doesn't exist." })
    const content = (body as { content?: string }).content?.trim() ?? ""
    if (!content) return invalid({ content: ["Write a message."] })
    const message = { id: `message-${found.messages.length + 1}`, role: "user" as const, content, sources: null, createdAt: new Date().toISOString() }
    found.messages.push(message)
    return ok(message)
  },

  /* No AI in the mocks: a standing or probation question gets sample quotes (#57), another policy question "unknown", anything else the mock tracking text. */
  "POST /api/conversations/:id/reply": (body, query) => {
    const found = store.conversations.find((c) => c.id === query.get("id"))
    if (!found) return fail({ code: "NOT_FOUND", message: "That conversation doesn't exist." })
    const content = (body as { content?: string }).content?.trim() ?? ""
    if (!content) return invalid({ content: ["Write a message."] })
    const quoted = /probation|academic standing/i.test(content)
    const unknown = !quoted && /policy|petition|appeal|drop/i.test(content)
    const next = trackingFixture.nextDeadline
    const createdAt = new Date().toISOString()
    const meta: AdvisorMeta = quoted
      ? { version: 1, kind: "ai", notice: null, sources: [], recordVersion: null, quotes: advisorQuotesFixture }
      : {
          version: 1,
          kind: unknown ? "unknown" : "engine",
          notice: unknown ? null : "no_key",
          sources: unknown ? [] : (next?.sources ?? []),
          recordVersion: unknown ? null : store.coursework.version,
        }
    const question: ChatMessage = { id: `message-${found.messages.length + 1}`, role: "user", content, sources: null, createdAt }
    const answer: ChatMessage = {
      id: `message-${found.messages.length + 2}`,
      role: "assistant",
      content: quoted
        ? "These passages from the UF catalog may help (sample data)."
        : unknown
          ? "I can't answer that from your records."
          : `Next Critical Tracking deadline (sample data): ${next?.description ?? "none"}.`,
      sources: meta,
      createdAt,
    }
    found.messages.push(question, answer)
    return ok({ question, answer })
  },

  "GET /api/plan": (_body, query) => {
    const id = query.get("id")
    // As the real API: a plan id that's gone is not found, never silently the main plan.
    if (id && !store.plans.some((p) => p.id === id)) return fail({ code: "NOT_FOUND", message: "That plan doesn't exist anymore." })
    return ok(mockPlanResponse(id))
  },
  "POST /api/plan/estimate": (body) => {
    const ids = (body as { programIds?: string[] } | null)?.programIds ?? []
    if (!ids.length || ids.length > 6) return invalid({ programIds: ["Choose 1 to 6 programs."] })
    return ok(mockEstimate(ids))
  },

  "POST /api/plan/generate": (body) => {
    const errors = validatePlanRequest(body as PlanRequest)
    return hasErrors(errors) ? invalid(errors) : ok(mockPlan(body as PlanRequest))
  },

  "POST /api/plan/add": (body) => {
    const { courseCode, term } = body as { courseCode: string; term: string }
    const main = mainPlan()
    const base = main?.request ?? planDefaults
    const request = { ...base, locks: [...base.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term }] }
    const errors = validatePlanRequest(request)
    if (hasErrors(errors)) return fail({ code: "VALIDATION_ERROR", message: errors.locks?.[0] ?? "That can't be added to your plan.", fieldErrors: errors })
    const saved = savePlanMock(main?.id, main?.version ?? 0, request)
    return "error" in saved ? fail(saved.error) : ok(mockPlanResponse(saved.id))
  },

  "PUT /api/plan": (body) => {
    const { version, id, ...request } = body as PlanRequest & { version: number; id?: string }
    const errors = validatePlanRequest(request)
    if (hasErrors(errors)) return invalid(errors)
    const saved = savePlanMock(id ?? mainPlan()?.id, version, request)
    return "error" in saved ? fail(saved.error) : ok(mockPlanResponse(saved.id))
  },

  "POST /api/plans": (body) => {
    const { name, copyFrom, addProgram, request } = (body ?? {}) as { name?: string; copyFrom?: string; addProgram?: string; request?: PlanRequest }
    if (store.plans.length >= 5) return fail({ code: "VALIDATION_ERROR", message: "You can keep up to 5 plans. Delete one first." })
    if (request) {
      const errors = validatePlanRequest(request)
      if (hasErrors(errors)) return invalid(errors)
      const plan: MockPlan = { id: mockPlanId(), name: name?.trim() || "New plan", primary: store.plans.length === 0, version: 1, request: structuredClone(request) }
      store.plans.push(plan)
      return ok(mockPlanResponse(plan.id))
    }
    const source = store.plans.find((p) => p.id === copyFrom) ?? mainPlan()
    const base = source?.request ?? planDefaults
    const programs = [...new Set([...(base.programs ?? []), ...(addProgram ? [addProgram] : [])])]
    const added = addProgram ? (minorsFixture.programs.find((p) => p.id === addProgram) ?? programsFixture.programs.find((p) => p.id === addProgram))?.name : null
    const plan: MockPlan = {
      id: mockPlanId(),
      name: name?.trim() || (added ? `Computer Science + ${added}` : "New plan"),
      primary: store.plans.length === 0,
      version: 1,
      request: structuredClone({ ...base, programs }),
    }
    store.plans.push(plan)
    return ok(mockPlanResponse(plan.id))
  },

  "PATCH /api/plans/:id": (body, query) => {
    const plan = store.plans.find((p) => p.id === query.get("id"))
    if (!plan) return fail({ code: "NOT_FOUND", message: "That plan doesn't exist anymore." })
    const { name, primary } = (body ?? {}) as { name?: string; primary?: boolean }
    if (name !== undefined) plan.name = name.trim().slice(0, 60) || "My plan"
    if (primary) for (const p of store.plans) p.primary = p.id === plan.id
    return ok(mockPlanResponse(plan.id))
  },

  "DELETE /api/plans/:id": (_body, query) => {
    const plan = store.plans.find((p) => p.id === query.get("id"))
    if (!plan) return fail({ code: "NOT_FOUND", message: "That plan doesn't exist anymore." })
    if (store.plans.length === 1) return fail({ code: "VALIDATION_ERROR", message: "This is your only plan, so it can't be deleted." })
    store.plans = store.plans.filter((p) => p.id !== plan.id)
    if (plan.primary) store.plans[0].primary = true
    return ok(mockPlanResponse(null))
  },

  "POST /api/plan/move": (body) => {
    const { courseCode, ...request } = body as PlanRequest & { courseCode: string }
    const errors = validatePlanRequest(request)
    return hasErrors(errors) ? invalid(errors) : ok(mockMoveOptions(request, courseCode))
  },

  "POST /api/what-if": (body) => ok(mockWhatIf(body as WhatIfRequest)),

  "POST /api/import/parse": (body) => {
    const file = body instanceof FormData ? body.get("file") : null
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf")) return invalid({ file: ["That file isn't a PDF."] })
    const kind = (body as FormData).get("document") === "transcript" ? "transcript" : "degree_audit"
    return ok(importPreviewFixture(kind))
  },

  "PUT /api/coursework": (body) => {
    const next = body as Coursework
    if (next.version !== store.coursework.version) {
      return fail({
        code: "STALE_WRITE",
        message: "Your courses were changed somewhere else. Reload to see the latest before saving.",
      })
    }
    const errors = validateCoursework(next)
    if (hasErrors(errors)) return invalid(errors)
    store.coursework = { ...structuredClone(next), version: next.version + 1 }
    return ok(store.coursework)
  },
}
