import { currentGradeError } from "@/lib/coursework"
import { saveCurrentGrade } from "@/lib/server/current-grade"
import { fail } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"
import type { CurrentGradeSave } from "@/lib/api/types"

export const runtime = "nodejs"

/** Sets or clears the grade of a class this term (CurrentGradeSave). */
export async function PUT(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as CurrentGradeSave | null
  const error = currentGradeError(body)
  if (error) return fail("VALIDATION_ERROR", error, { grade: [error] })
  try {
    return await saveCurrentGrade(user.userId, body!)
  } catch {
    return fail("SERVER", "We couldn't save that grade. Nothing was changed.")
  }
}
