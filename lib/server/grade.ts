import "server-only"
import { currentTermFor, parseTerm } from "@/lib/server/academic-record"
import { termName } from "@/lib/server/audit-view"
import { readCoursework, toCoursework, writeCoursework } from "@/lib/server/coursework"
import { fail, ok } from "@/lib/server/responses"
import { dbError } from "@/lib/server/route"
import { codeOfTerm } from "@/lib/terms"
import type { GradeSave } from "@/lib/api/types"

/**
 * Sets the grade of one UF class, or takes it back. An earlier term's grade
 * counts at once. In the current term a grade completes the row; until the rest
 * of the term has grades it is planned as in progress (the engine only counts
 * finished terms), then it counts like any other.
 */
export async function saveGrade(userId: string, save: GradeSave, now = new Date()): Promise<Response> {
  const read = await readCoursework(userId)
  if ("error" in read) return dbError(read.error, "We couldn't load your courses. Try again.")
  const coursework = toCoursework(read.snapshot)
  const dated = coursework.rows.map((r) => ({ status: r.status, grade: r.grade ?? undefined, source: r.source, ...(r.term && { term: parseTerm(r.term) }) }))
  const current = termName(currentTermFor(dated, now))
  if (codeOfTerm(save.term) > codeOfTerm(current)) return fail("VALIDATION_ERROR", "That term hasn't started.", { grade: ["That term hasn't started."] })

  const row = coursework.rows.find((r) => r.source === "uf" && r.courseCode === save.courseCode && r.term === save.term)
  if (!row) return fail("NOT_FOUND", "That class isn't on your record for this term.")
  // A grade typed here isn't one a document showed, so it asks to be checked on the Courses page.
  if (row.grade !== save.grade) {
    row.enteredVia = "manual"
    row.reviewStatus = "needs-review"
  }
  row.grade = save.grade
  row.status = save.grade ? "completed" : "in_progress"

  const { error } = await writeCoursework(userId, coursework)
  if (error) return dbError(error, "We couldn't save that grade. Nothing was changed.")
  return ok({ term: save.term, courseCode: save.courseCode, grade: save.grade })
}
