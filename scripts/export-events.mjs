/*
 * Exports recommendation events for offline evaluation (#11), with no names,
 * emails, account ids or free-form context. From `context` only two things
 * leave: the list a row belongs to, and for "shown" rows the snapshot of what
 * the ranker was given, rebuilt from closed vocabularies. That snapshot holds
 * the student's survey answers, so treat the file as student data.
 *
 * Each row also says which model served its list, its experiment cohort, and
 * whether the server verified the list's signed receipt (docs/ml/model-serving.md).
 * The receipt itself is never read or exported.
 *
 *   EXPORT_SALT=<a long secret> node --env-file=.env.local scripts/export-events.mjs > events.jsonl
 *
 * Student ids are replaced by a keyed hash: the same salt gives the same
 * pseudonym across exports; without the salt it can't be traced back. A
 * deleted account's events are already gone (they cascade with the profile),
 * so re-export instead of keeping old files.
 */
import { createHmac } from "node:crypto"
import { pathToFileURL } from "node:url"
import { createClient } from "@supabase/supabase-js"

const COLUMNS = "user_id, course_code, event, scoring_version, survey_version, interest_list_version, record_version, request_id, position, created_at, context, model_version, model_fallback, experiment_id, cohort, list_id, provenance_verified"
const PAGE = 1000

/* Change this when a field is added, removed or changes meaning: the runner and the
 * data-sufficiency gate decision (docs/ml/) both name it. */
export const EXPORT_SCHEMA_VERSION = "events_export_v2"

/* The closed vocabularies of survey_v1 and interests_v1 (a test keeps them in step). */
export const INTERESTS = [
  "programming_software", "ai_data", "engineering_design", "construction_planning", "math_physical_sciences",
  "life_sciences", "environment_agriculture", "animals_wildlife", "health_medicine", "sports_fitness",
  "business_management", "finance_accounting", "media_communication", "visual_arts_design", "performing_arts_music",
  "writing_literature", "languages_global", "history_culture_philosophy", "politics_law", "society_social_sciences",
  "psychology_behavior", "education_teaching",
]
const CHOICES = {
  major_scope: ["inside_major", "mix", "outside_major"],
  course_level: ["intro", "advanced", "no_preference"],
  requirement_progress: ["yes", "no_preference"],
  exploration_mode: ["exploring", "settled"],
}
/* lib/server/recommendation-model.ts MODEL_FALLBACKS (a test keeps them in step). Anything
 * else is exported as "unrecognized" rather than as free text. */
export const MODEL_FALLBACKS = [
  "provenance_unavailable", "unapproved", "artifact_unavailable", "schema", "identity", "timestamp", "expired",
  "incompatible", "features", "reasons", "invalid_json_value", "invalid_output", "timeout", "model_error",
]
const MODEL_VERSION = /^model_logistic_\d{8}_[0-9a-f]{12}$/
const EXPERIMENT_ID = /^[a-zA-Z0-9_-]{1,80}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ELIGIBILITY = { eligible: "eligible", conditional: "eligible_pending" }
const FLAGS = ["yes", "no", "unknown"]

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v)

function surveyAnswers(value) {
  if (!isObject(value)) return null
  const out = {}
  for (const [key, answer] of Object.entries(value)) {
    if (key === "interests" || key === "lower_interest_topics") {
      if (!Array.isArray(answer) || !answer.every((i) => INTERESTS.includes(i))) return null
      out[key] = [...answer]
    } else if (CHOICES[key]?.includes(answer)) out[key] = answer
    else return null
  }
  return out
}

/** The "shown" snapshot, or null when it is absent or anything in it is unexpected. */
function snapshot(context) {
  const s = context?.snapshot
  if (!isObject(s) || s.v !== "snapshot_v1") return null
  const survey = surveyAnswers(s.survey)
  const f = s.features
  const valid =
    survey &&
    Number.isInteger(s.candidates) && s.candidates >= 0 &&
    /^features_v\d+$/.test(s.featureVersion) &&
    /^tags_v\d+$/.test(context.tagVersion) &&
    Object.hasOwn(ELIGIBILITY, context.eligibility) &&
    ["intro", "advanced"].includes(s.level) &&
    FLAGS.includes(s.fillsRequirement) && FLAGS.includes(s.fillsMajorSlot) &&
    Array.isArray(s.tags) &&
    s.tags.every((t) => Array.isArray(t) && INTERESTS.includes(t[0]) && ["subject_default", "description_reviewed"].includes(t[1])) &&
    isObject(f) && Number.isFinite(f.interest_overlap) && f.interest_overlap >= 0 && f.interest_overlap <= 1 &&
    [0, 1].includes(f.fills_requirement) && [0, 1].includes(f.level_match)
  // Lists matched by a model also carry the artifact and each course's similarity.
  const model = ["features_v2", "features_v3"].includes(s.featureVersion)
  const sim = s.similarity
  const validModel =
    !model ||
    (/^vectors_v\d+\.[a-z0-9.-]+\.\d+\.[0-9a-f]{12}$/.test(context.vectorVersion) &&
      (sim === null || (Array.isArray(sim) && sim.length === 2 && INTERESTS.includes(sim[0]) && Number.isFinite(sim[1]) && sim[1] >= 0 && sim[1] <= 1)))
  if (!valid || !validModel) return null
  return {
    version: "snapshot_v1",
    feature_version: s.featureVersion,
    tag_version: context.tagVersion,
    survey,
    candidates: s.candidates,
    eligibility: ELIGIBILITY[context.eligibility],
    level: s.level,
    tags: s.tags.map(([interest, source]) => ({ interest, source })),
    fills_requirement: s.fillsRequirement,
    fills_major_slot: s.fillsMajorSlot,
    features: { interest_overlap: f.interest_overlap, fills_requirement: f.fills_requirement, level_match: f.level_match },
    ...(model ? { vector_version: context.vectorVersion, similarity: sim === null ? null : { interest: sim[0], value: sim[1] } } : {}),
  }
}

/** Who served the list, as the server recorded it. Values outside the closed formats
 * become "unrecognized", which training treats as not baseline-served. */
function provenance(row) {
  const known = (value, ok) => (value === null || value === undefined ? null : ok(value) ? value : "unrecognized")
  const experiment = known(row.experiment_id, (v) => EXPERIMENT_ID.test(v))
  return {
    model_version: known(row.model_version, (v) => MODEL_VERSION.test(v)),
    model_fallback: known(row.model_fallback, (v) => MODEL_FALLBACKS.includes(v)),
    experiment_id: experiment,
    cohort: experiment === null ? null : ["model", "holdback"].includes(row.cohort) ? row.cohort : "unrecognized",
    provenance_verified: row.provenance_verified === true,
  }
}

export function toExportRow(row, salt) {
  return {
    export_schema_version: EXPORT_SCHEMA_VERSION,
    student: createHmac("sha256", salt).update(row.user_id).digest("hex").slice(0, 24),
    course_code: row.course_code,
    event: row.event,
    scoring_version: row.scoring_version,
    survey_version: row.survey_version,
    interest_list_version: row.interest_list_version,
    record_version: row.record_version,
    request_id: row.request_id,
    position: row.position,
    created_at: row.created_at,
    // Feedback is sent under its own request_id; this names the list it was about. Verified
    // rows have it as a column; older rows only in their context.
    list_id: UUID.test(row.list_id) ? row.list_id : UUID.test(row.context?.listId) ? row.context.listId : null,
    ...provenance(row),
    snapshot: row.event === "shown" ? snapshot(row.context) : null,
  }
}

export function checkSalt(salt) {
  if (!salt || salt.length < 16) throw new Error("Set EXPORT_SALT to a secret of at least 16 characters, and keep it out of the repo.")
  return salt
}

async function main() {
  const salt = checkSalt(process.env.EXPORT_SALT)
  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  let total = 0
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("recommendation_events").select(COLUMNS).order("created_at").order("id").range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    for (const row of data) process.stdout.write(`${JSON.stringify(toExportRow(row, salt))}\n`)
    total += data.length
    if (data.length < PAGE) break
  }
  process.stderr.write(`Exported ${total} events.\n`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((e) => {
    process.stderr.write(`${e.message}\n`)
    process.exit(1)
  })
}
