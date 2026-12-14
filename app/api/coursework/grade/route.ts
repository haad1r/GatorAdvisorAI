import { gradeError } from "@/lib/coursework"
import { saveGrade } from "@/lib/server/grade"
import { fail } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import type { GradeSave } from "@/lib/api/types"

export const runtime = "nodejs"

/** Sets or clears the grade of a UF class this term or earlier (GradeSave). */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as GradeSave | null
  const error = gradeError(body)
  if (error) return fail("VALIDATION_ERROR", error, { grade: [error] })
  try {
    return await saveGrade(user.userId, body!)
  } catch {
    return fail("SERVER", "We couldn't save that grade. Nothing was changed.")
  }
}
