import { hasErrors } from "@/lib/forms"
import { validateCoursework } from "@/lib/coursework"
import { readCoursework, toCoursework, writeCoursework } from "@/lib/server/coursework"
import { fail, ok } from "@/lib/server/responses"
import { dbError, readJson, requireUser } from "@/lib/server/route"
import type { Coursework } from "@/lib/api/types"

async function current(userId: string) {
  const read = await readCoursework(userId)
  return "error" in read ? dbError(read.error, "We couldn't load your courses. Try again.") : ok(toCoursework(read.snapshot))
}

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  return current(user.userId)
}

const isList = (v: unknown) => Array.isArray(v)

/** Replaces the whole record. Send the version you loaded: if it changed since, nothing is saved (STALE_WRITE). */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response

  const body = (await readJson(request)) as Partial<Coursework> | null
  if (!body || typeof body !== "object" || !Number.isInteger(body.version) || !isList(body.rows))
    return fail("VALIDATION_ERROR", "Send your courses as JSON with the version you loaded.")
  const coursework: Coursework = {
    version: body.version!,
    rows: body.rows!,
    examCredits: isList(body.examCredits) ? body.examCredits! : [],
    electiveCredits: isList(body.electiveCredits) ? body.electiveCredits! : [],
    facts: { hasFloridaAA: body.facts?.hasFloridaAA ?? null, languageProficiency: body.facts?.languageProficiency ?? null },
  }

  let errors
  try {
    errors = validateCoursework(coursework)
  } catch {
    return fail("VALIDATION_ERROR", "Some rows are missing fields.")
  }
  if (hasErrors(errors)) return fail("VALIDATION_ERROR", "Some courses need fixing.", errors)

  const { error } = await writeCoursework(user.userId, coursework)
  if (error) return dbError(error, "We couldn't save your courses. Nothing was changed.")
  return current(user.userId)
}
