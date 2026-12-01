import "server-only"
import { createHash } from "node:crypto"
import { z } from "zod"
import { CONTRACT_VERSION, ENGINE_VERSION } from "@/lib/engines/schemas/common"
import { getEngine } from "@/lib/server/engine"
import { loadRecordInput } from "@/lib/server/record"
import { db } from "@/lib/server/db"
import { latestSurvey } from "@/lib/server/survey"
import { dismissedCourses } from "@/lib/server/recommendation-events"
import type { AdvisorEvidence } from "@/lib/api/types"

const PlanHead = z.object({ id: z.string(), version: z.number().int().nonnegative(), updated_at: z.string(), is_primary: z.boolean().optional() })

/** Read through the existing authorized backend, including undeclared students. */
export async function readEvidence(userId: string, includePlan: boolean, extra: { recommendations?: boolean; schedules?: boolean } = {}): Promise<AdvisorEvidence> {
  const loaded = await loadRecordInput(userId)
  if ("response" in loaded) throw new Error("Academic evidence unavailable")
  const { profile, record } = loaded.input
  const recordVersion = record?.version ?? 0
  if (!Number.isSafeInteger(recordVersion) || recordVersion < 0) throw new Error("Academic version unavailable")
  let planVersion: string | null = null
  let recommendationVersion: string | null = null
  let scheduleVersion: string | null = null
  const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
  if (extra.recommendations) {
    const survey = await latestSurvey(userId)
    const dismissed = await dismissedCourses(userId)
    if ("error" in survey || "error" in dismissed) throw new Error("Recommendation evidence unavailable")
    recommendationVersion = hash({ survey: survey.survey, dismissed: [...dismissed.courseCodes].sort() })
  }
  if (extra.schedules) {
    const schedules = await db().from("schedules").select("id, version, updated_at, is_primary, term").eq("user_id", userId).order("id")
    if (schedules.error || !Array.isArray(schedules.data)) throw new Error("Schedule evidence unavailable")
    scheduleVersion = hash(schedules.data)
  }
  if (includePlan) {
    const defaults = await db().from("profiles").select("expected_graduation").eq("user_id", userId).maybeSingle()
    if (defaults.error || !defaults.data) throw new Error("Plan defaults unavailable")
    const plan = await db().from("plans").select("id, version, updated_at, is_primary").eq("user_id", userId).order("created_at", { ascending: true })
    if (plan.error || !Array.isArray(plan.data)) throw new Error("Plan evidence unavailable")
    const planInputs = {
      plans: plan.data.map((row) => PlanHead.parse(row)),
      expectedGraduation: defaults.data.expected_graduation ?? null,
    }
    planVersion = createHash("sha256").update(JSON.stringify(planInputs)).digest("hex")
  }
  return {
    recordVersion,
    programId: profile.program_id,
    catalogYear: profile.catalog_year,
    entryTerm: profile.entry_term,
    dataVersion: getEngine().catalog.dataVersion,
    contractVersion: CONTRACT_VERSION,
    engineVersion: ENGINE_VERSION,
    planVersion,
    recommendationVersion,
    scheduleVersion,
  }
}

export const sameEvidence = (a: AdvisorEvidence, b: AdvisorEvidence) =>
  a.recordVersion === b.recordVersion && a.programId === b.programId && a.catalogYear === b.catalogYear
  && a.entryTerm === b.entryTerm && a.dataVersion === b.dataVersion && a.contractVersion === b.contractVersion
  && a.engineVersion === b.engineVersion && a.planVersion === b.planVersion
  && a.recommendationVersion === b.recommendationVersion && a.scheduleVersion === b.scheduleVersion
