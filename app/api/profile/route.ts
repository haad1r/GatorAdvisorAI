import { currentUser } from "@clerk/nextjs/server"
import { db } from "@/lib/server/db"
import { fail, guarded, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import { hasErrors } from "@/lib/forms"
import { profileErrors } from "@/lib/programs"
import { listPrograms } from "@/lib/server/programs"
import type { Profile } from "@/lib/api/types"

export const runtime = "nodejs"

const COLUMNS = "preferred_name, class_standing, program_id, catalog_year, entry_term, expected_graduation"

type ProfileRow = {
  preferred_name: string
  class_standing: string
  program_id: string
  catalog_year: string
  entry_term: string
  expected_graduation: string
}

function toProfile(row: ProfileRow): Profile {
  return {
    preferredName: row.preferred_name,
    classStanding: row.class_standing,
    major: row.program_id,
    catalogYear: row.catalog_year,
    entryTerm: row.entry_term,
    expectedGraduation: row.expected_graduation,
  }
}

function toRow(profile: Profile): ProfileRow {
  return {
    preferred_name: profile.preferredName,
    class_standing: profile.classStanding,
    program_id: profile.major,
    catalog_year: profile.catalogYear,
    entry_term: profile.entryTerm,
    expected_graduation: profile.expectedGraduation,
  }
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

export async function GET() {
  const session = await requireUser()
  if ("response" in session) return session.response
  return guarded(() => load(session.userId), "We couldn't load your profile.")
}

async function load(userId: string) {
  const { data, error } = await db()
    .from("profiles")
    .select(COLUMNS)
    .eq("user_id", userId)
    .maybeSingle()

  if (error) return fail("SERVER", "We couldn't load your profile.")
  if (!data) return fail("NOT_FOUND", "You haven't set up your profile yet.")

  return ok(toProfile(data))
}

export async function PUT(request: Request) {
  const session = await requireUser()
  if ("response" in session) return session.response
  return guarded(() => save(request, session.userId), "We couldn't save your profile.")
}

async function save(request: Request, userId: string) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== "object") return fail("VALIDATION_ERROR", "Send the profile as JSON.")

  const profile: Profile = {
    preferredName: text(body.preferredName),
    classStanding: text(body.classStanding),
    major: text(body.major),
    catalogYear: text(body.catalogYear),
    entryTerm: text(body.entryTerm),
    expectedGraduation: text(body.expectedGraduation),
  }

  const errors = profileErrors(profile, listPrograms())
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", "Some fields need fixing.", errors)

  const user = await currentUser()
  const email = user?.primaryEmailAddress?.emailAddress
  if (!email) return fail("VALIDATION_ERROR", "Your account needs an email address.")

  // A session can outlive a deletion for a moment; it must not recreate the student's data.
  const deletion = await db().from("account_deletions").select("user_id").eq("user_id", userId).maybeSingle()
  if (deletion.error) return fail("SERVER", "We couldn't save your profile.")
  if (deletion.data) return fail("FORBIDDEN", "This account is being deleted, so nothing new can be saved to it.")

  const { data, error } = await db()
    .from("profiles")
    .upsert(
      { user_id: userId, email, ...toRow(profile), updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    )
    .select(COLUMNS)
    .single()

  if (error) return fail("SERVER", "We couldn't save your profile.")

  return ok(toProfile(data))
}
