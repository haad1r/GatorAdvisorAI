import "server-only"
import { db } from "@/lib/server/db"
import { COURSE_CODE } from "@/lib/coursework"
import type { FieldErrors } from "@/lib/forms"
import type { RecommendationEventBatch, RecommendationEventName } from "@/lib/api/types"

/* Impressions and feedback for #11. Storage only: ranking belongs to the recommendation service. */

export const EVENTS: RecommendationEventName[] = ["shown", "liked", "disliked", "not_interested", "added_to_plan"]
export const MAX_EVENTS = 100
// Room for a "shown" snapshot with every interest picked (tested).
const MAX_CONTEXT_BYTES = 2000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const label = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 60

export function validateEventBatch(b: Partial<RecommendationEventBatch> | null | undefined): FieldErrors {
  const errors: FieldErrors = {}
  const add = (key: string, msg: string) => (errors[key] ??= []).push(msg)
  if (typeof b?.requestId !== "string" || !UUID.test(b.requestId)) add("requestId", "Send a UUID, reused when you retry.")
  if (!label(b?.scoringVersion)) add("scoringVersion", "Send the scoring version that produced the list.")
  for (const key of ["surveyVersion", "interestListVersion"] as const)
    if (b?.[key] !== undefined && b[key] !== null && !label(b[key])) add(key, "Must be a short string.")
  if (!Array.isArray(b?.events) || b.events.length === 0 || b.events.length > MAX_EVENTS) {
    add("events", `Send between 1 and ${MAX_EVENTS} events.`)
    return errors
  }
  const seen = new Set<string>()
  b.events.forEach((e, i) => {
    const k = (f: string) => `events.${i}.${f}`
    if (!e || !COURSE_CODE.test(e.courseCode)) add(k("courseCode"), "Use a course code like COP3530.")
    if (!e || !EVENTS.includes(e.event)) add(k("event"), `Use one of ${EVENTS.join(", ")}.`)
    if (e?.position !== undefined && e.position !== null && (!Number.isInteger(e.position) || e.position < 1)) add(k("position"), "Positions start at 1.")
    if (e?.context !== undefined && (typeof e.context !== "object" || e.context === null || Array.isArray(e.context) || JSON.stringify(e.context).length > MAX_CONTEXT_BYTES))
      add(k("context"), "Context must be a small object.")
    const key = `${e?.courseCode}|${e?.event}`
    if (seen.has(key)) add(k("event"), "This course and event are already in the request.")
    seen.add(key)
  })
  return errors
}

/** Saves a batch. Sending the same requestId again adds nothing. */
export async function saveEvents(userId: string, batch: RecommendationEventBatch) {
  const record = await db().from("coursework_records").select("version").eq("user_id", userId).maybeSingle()
  if (record.error) return record
  return db()
    .from("recommendation_events")
    .upsert(
      batch.events.map((e) => ({
        user_id: userId,
        course_code: e.courseCode,
        event: e.event,
        scoring_version: batch.scoringVersion,
        record_version: (record.data as { version: number } | null)?.version ?? 0,
        request_id: batch.requestId,
        position: e.position ?? null,
        survey_version: batch.surveyVersion ?? null,
        interest_list_version: batch.interestListVersion ?? null,
        context: e.context ?? {},
      })),
      { onConflict: "user_id,request_id,course_code,event", ignoreDuplicates: true }
    )
}

/**
 * Courses to leave out of recommendations: the latest word on them is "not
 * interested". A later like or add-to-plan brings a course back.
 */
export async function dismissedCourses(userId: string): Promise<{ courseCodes: string[] } | { error: { code?: string } }> {
  const { data, error } = await db()
    .from("recommendation_events")
    .select("course_code, event")
    .eq("user_id", userId)
    .in("event", ["not_interested", "liked", "added_to_plan"])
    .order("created_at", { ascending: false })
    .limit(1000)
  if (error) return { error }
  const latest = new Map<string, string>()
  for (const row of (data ?? []) as { course_code: string; event: string }[]) if (!latest.has(row.course_code)) latest.set(row.course_code, row.event)
  return { courseCodes: [...latest].filter(([, event]) => event === "not_interested").map(([code]) => code).sort() }
}
