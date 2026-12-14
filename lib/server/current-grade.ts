import "server-only"
import { currentTermFor, parseTerm } from "@/lib/server/academic-record"
import { termName } from "@/lib/server/audit-view"
import { readCoursework, toCoursework, writeCoursework } from "@/lib/server/coursework"
import { fail, ok } from "@/lib/server/responses"
import { dbError } from "@/lib/server/route"
import type { CurrentGradeSave } from "@/lib/api/types"

/**
 * Sets the grade of one UF class in the current term, or takes it back. A grade
 * completes the row; until the rest of the term has grades it is planned as in
 * progress (the engine only counts finished terms), then it counts like any other.
 */
export async function saveCurrentGrade(userId: string, save: CurrentGradeSave, now = new Date()): Promise<Response> {
  const read = await readCoursework(userId)
  if ("error" in read) return dbError(read.error, "We couldn't load your courses. Try again.")
  const coursework = toCoursework(read.snapshot)
  const dated = coursework.rows.map((r) => ({ status: r.status, grade: r.grade ?? undefined, source: r.source, ...(r.term && { term: parseTerm(r.term) }) }))
  if (save.term !== termName(currentTermFor(dated, now)))
    return fail("VALIDATION_ERROR", "Grades for other terms are added on the Import page.", { grade: ["Add it on the Import page."] })

  const row = coursework.rows.find((r) => r.source === "uf" && r.courseCode === save.courseCode && r.term === save.term)
  if (!row) return fail("NOT_FOUND", "That class isn't on your record for this term.")
  row.grade = save.grade
  row.status = save.grade ? "completed" : "in_progress"

  const { error } = await writeCoursework(userId, coursework)
  if (error) return dbError(error, "We couldn't save that grade. Nothing was changed.")
  return ok({ term: save.term, courseCode: save.courseCode, grade: save.grade })
}
