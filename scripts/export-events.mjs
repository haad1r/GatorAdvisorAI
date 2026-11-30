/*
 * Exports recommendation events for offline evaluation (#11), with no names,
 * emails, account ids or free-form context.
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

const COLUMNS = "user_id, course_code, event, scoring_version, survey_version, interest_list_version, record_version, request_id, position, created_at"
const PAGE = 1000

export function toExportRow(row, salt) {
  return {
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
