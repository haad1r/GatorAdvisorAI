import { listPrograms } from "@/lib/server/programs"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

export async function GET() {
  const user = await requireUser()
  if ("response" in user) return user.response
  try {
    return ok(listPrograms())
  } catch {
    return fail("SERVER", "We couldn't load the list of majors.")
  }
}
