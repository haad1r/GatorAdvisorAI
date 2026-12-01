import { listPrograms, type ProgramKind } from "@/lib/server/programs"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

const KINDS: ProgramKind[] = ["major", "minor", "certificate"]

/** Majors by default; ?kind=minor or ?kind=certificate for the others. */
export async function GET(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const asked = new URL(request.url).searchParams.get("kind") ?? "major"
  const kind = KINDS.find((k) => k === asked)
  if (!kind) return fail("VALIDATION_ERROR", "Ask for majors, minors or certificates.")
  try {
    return ok(listPrograms(kind))
  } catch {
    return fail("SERVER", "We couldn't load the list of programs.")
  }
}
