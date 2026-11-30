import type {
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
import { emptyCoursework, validateCoursework } from "@/lib/coursework"
import {
  courseworkFixture,
  eligibilityFixture,
  examFixture,
  examWeekStart,
  freshnessFixture,
  importPreviewFixture,
  profileFixture,
  programsFixture,
  surveyFixture,
  termFor,
  weeklyMeetingsFixture,
} from "./fixtures"
import { auditFixture, trackingFixture } from "./audit-fixtures"
import { advisorQuotesFixture } from "./advisor-fixtures"
import { recommendationsFixture } from "./recommendation-fixtures"
import { minorsFixture, mockMoveOptions, mockPlan, mockWhatIf, planDefaults, planTermOptions } from "./plan-fixtures"
import { validatePlanRequest } from "@/lib/plan"
import { getCourse, searchCourses, sectionInstructors } from "./courses"
import { mockCheck, mockCreate, mockDelete, mockList, mockMakePrimary, mockSave, seedSchedules } from "./schedules"

type Store = {
  profile: Profile
  coursework: Coursework
  survey: SurveySubmission | null
  plan: { version: number; request: PlanRequest } | null
  dismissed: Set<string>
  conversations: (Conversation & { messages: ChatMessage[] })[]
  /** Seeded on first use (the fixture loads lazily). */
  schedules: SavedSchedule[] | null
}

let store: Store = freshStore()

function freshStore(): Store {
  return structuredClone({
    profile: profileFixture,
    coursework: courseworkFixture,
    survey: surveyFixture,
    plan: null,
    dismissed: new Set<string>(),
    conversations: [],
    schedules: null,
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

export const routes: Record<string, Handler> = {
  "GET /api/meta/freshness": () => ok(freshnessFixture),

  "GET /api/schedule": async (_body, query) => {
    const week = query.get("week") ?? ""
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "week must be a YYYY-MM-DD Monday." } }
    }
    const base = week === examWeekStart ? [...weeklyMeetingsFixture, examFixture] : weeklyMeetingsFixture
    // Fill in the real Fall 2026 instructors for each section (see fixtures.ts).
    const meetings = await Promise.all(
      base.map(async (m) => ({ ...m, instructors: await sectionInstructors(m.courseCode.toLowerCase(), "2268", m.section) }))
    )
    return ok({ term: termFor(week), weekStart: week, meetings })
  },

  "GET /api/schedules": async (_body, query) => mockList(await schedules(), query.get("term")),
  "POST /api/schedules": async (body) => mockCreate(await schedules(), body as ScheduleCreate),
  "PUT /api/schedules/:id": async (body, query) => mockSave(await schedules(), query.get("id") ?? "", body as ScheduleSave),
  "DELETE /api/schedules/:id": async (_body, query) => mockDelete(await schedules(), query.get("id") ?? ""),
  "POST /api/schedules/:id/primary": async (_body, query) => mockMakePrimary(await schedules(), query.get("id") ?? ""),
  "POST /api/schedules/:id/check": async (_body, query) => mockCheck(await schedules(), query.get("id") ?? ""),

  "GET /api/courses": (_body, query) => searchCourses(query),
  "GET /api/courses/:id": (_body, query) => getCourse(query.get("id") ?? ""),
  "GET /api/courses/:id/eligibility": (_body, query) => ok(eligibilityFixture(query.get("id") ?? "")),

  /* Fixed results: they don't recompute when profile or courses change. */
  "GET /api/audit": () => ok({ ...auditFixture, recordVersion: store.coursework.version }),
  "GET /api/tracking": () => ok(trackingFixture),

  "GET /api/profile": () => ok(store.profile),

  "GET /api/programs": (_body, query) => ok(query.get("kind") === "minor" ? minorsFixture : programsFixture),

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
      plan: null,
      dismissed: new Set(),
      conversations: [],
      schedules: [],
    }
    return ok(null)
  },

  "GET /api/coursework": () => ok(store.coursework),

  "GET /api/recommendations": () => ok(recommendationsFixture(store.dismissed)),
  "POST /api/recommendations/events": (body) => {
    for (const e of (body as RecommendationEventBatch).events) {
      if (e.event === "not_interested") store.dismissed.add(e.courseCode)
      else if (e.event === "liked" || e.event === "added_to_plan") store.dismissed.delete(e.courseCode)
    }
    return ok(null)
  },
  "GET /api/recommendations/dismissed": () => ok({ courseCodes: [...store.dismissed].sort() }),

  "GET /api/conversations": () => ok(store.conversations.map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }))),
  "POST /api/conversations": (body) => {
    const now = new Date().toISOString()
    const conversation = { id: `conversation-${store.conversations.length + 1}`, title: (body as { title?: string }).title ?? "", createdAt: now, updatedAt: now }
    store.conversations.unshift({ ...conversation, messages: [] })
    return ok(conversation)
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

  "GET /api/plan": () =>
    ok({
      saved: store.plan ? { version: store.plan.version, savedAt: "2026-11-29T12:00:00Z", request: store.plan.request, stale: false } : null,
      plan: store.plan ? mockPlan(store.plan.request) : null,
      defaults: planDefaults,
      termOptions: planTermOptions,
    }),

  "POST /api/plan/generate": (body) => {
    const errors = validatePlanRequest(body as PlanRequest)
    return hasErrors(errors) ? invalid(errors) : ok(mockPlan(body as PlanRequest))
  },

  "POST /api/plan/add": (body) => {
    const { courseCode, term } = body as { courseCode: string; term: string }
    const base = store.plan?.request ?? planDefaults
    const request = { ...base, locks: [...base.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term }] }
    const errors = validatePlanRequest(request)
    if (hasErrors(errors)) return fail({ code: "VALIDATION_ERROR", message: errors.locks?.[0] ?? "That can't be added to your plan.", fieldErrors: errors })
    store.plan = { version: (store.plan?.version ?? 0) + 1, request }
    return routes["GET /api/plan"](undefined, new URLSearchParams())
  },

  "PUT /api/plan": (body) => {
    const { version, ...request } = body as PlanRequest & { version: number }
    if (version !== (store.plan?.version ?? 0)) return fail({ code: "STALE_WRITE", message: "Your plan was changed somewhere else." })
    const errors = validatePlanRequest(request)
    if (hasErrors(errors)) return invalid(errors)
    store.plan = { version: version + 1, request: structuredClone(request) }
    return routes["GET /api/plan"](undefined, new URLSearchParams())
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
