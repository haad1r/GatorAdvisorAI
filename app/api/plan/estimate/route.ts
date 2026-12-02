import { studentRecord } from "@/lib/server/academic"
import { estimatePrograms } from "@/lib/server/plan-estimate"
import { fail, ok } from "@/lib/server/responses"
import { readJson, requireUser } from "@/lib/server/route"

export const runtime = "nodejs"

/** { programIds }: the credits each adds on top of the ones before it. Saves nothing. */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response
  const body = (await readJson(request)) as { programIds?: unknown } | null
  const ids = body?.programIds
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) return fail("VALIDATION_ERROR", "Send the programs to count.", { programIds: ["Send the programs to count."] })
  const student = await studentRecord(user.userId)
  if ("response" in student) return student.response
  const estimate = estimatePrograms(student.record, ids as string[])
  return estimate instanceof Response ? estimate : ok(estimate)
}
