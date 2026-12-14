import "server-only"
import { db } from "@/lib/server/db"
import { ratingsFor } from "@/lib/server/courses"
import { fail } from "@/lib/server/responses"
import { dbError } from "@/lib/server/route"
import { openTerms } from "@/lib/server/schedules"
import { toCourseId } from "@/lib/engines/schemas/common"
import { codeOfTerm, termForDate } from "@/lib/terms"
import type { ClassDetail, ClassDetailSave, Delivery, MeetingEntry, SavedSection, TeacherSuggestions } from "@/lib/api/types"

/* What a student entered about a class they're planning, kept by term and course. */

type Row = { term: string; course_code: string; class_number: string | null; meetings: MeetingEntry[]; instructor?: string | null }
type CatalogSection = {
  term: string
  class_number: string
  course_id: string
  section: string
  credits_min: number | string | null
  credits_max: number | string | null
  delivery: string | null
  instructors: string[]
}

const DELIVERY: Delivery[] = ["PC", "HB", "PD", "AD"]
const SECTION_COLUMNS = "term, class_number, course_id, section, credits_min, credits_max, delivery, instructors"

/** The published sections for these class numbers, in the given terms. */
async function sectionsFor(rows: { term: string; class_number: string | null }[]) {
  const numbers = [...new Set(rows.flatMap((r) => (r.class_number ? [r.class_number] : [])))]
  if (!numbers.length) return new Map<string, CatalogSection>()
  const found = await db()
    .schema("catalog")
    .from("sections")
    .select(SECTION_COLUMNS)
    .in("term", [...new Set(rows.map((r) => r.term))])
    .in("class_number", numbers)
  if (found.error) throw found.error
  return new Map((found.data as CatalogSection[]).map((s) => [`${s.term}|${s.class_number}`, s]))
}

async function toDetails(rows: Row[]): Promise<ClassDetail[]> {
  const sections = await sectionsFor(rows)
  const typed = rows.flatMap((r) => (r.instructor ? [r.instructor] : []))
  const ratings = await ratingsFor([...new Set([...[...sections.values()].flatMap((s) => s.instructors), ...typed])])
  return rows.map((r) => {
    const s = r.class_number ? sections.get(`${r.term}|${r.class_number}`) : undefined
    const names = s?.instructors ?? (r.instructor ? [r.instructor] : [])
    return {
      term: r.term,
      courseCode: r.course_code,
      // A section that has left the published schedule reads as not picked.
      classNumber: s ? r.class_number : null,
      section: s?.section ?? null,
      credits: s?.credits_min != null ? { min: Number(s.credits_min), max: Number(s.credits_max ?? s.credits_min) } : null,
      delivery: DELIVERY.includes(s?.delivery as Delivery) ? (s!.delivery as Delivery) : null,
      instructors: names.map((name) => ({ name, rating: ratings.get(name) ?? null })),
      meetings: r.meetings,
      instructor: r.instructor ?? null,
    }
  })
}

/** Postgres "undefined column": the instructor migration isn't applied yet. */
const NO_COLUMN = "42703"

export async function listDetails(userId: string, term?: string): Promise<ClassDetail[]> {
  const read = async (columns: string) => {
    const query = db().from("class_details").select(columns).eq("user_id", userId)
    return (term ? query.eq("term", term) : query).order("course_code")
  }
  let found = await read("term, course_code, class_number, meetings, instructor")
  if (found.error?.code === NO_COLUMN) found = await read("term, course_code, class_number, meetings")
  if (found.error) throw found.error
  return toDetails(found.data as unknown as Row[])
}

/** Open terms, and any term that has started: a class taken or under way can be filled in too. */
async function canEnter(term: string) {
  return term <= codeOfTerm(termForDate(new Date().toISOString().slice(0, 10))) || (await openTerms()).some((t) => t.code === term)
}

/** Saves one class's pick and times, or the reason it can't be. */
export async function saveDetail(userId: string, save: ClassDetailSave): Promise<ClassDetail | Response> {
  if (!(await canEnter(save.term))) return fail("VALIDATION_ERROR", "That term isn't open.", { term: ["That term isn't open."] })
  if (save.classNumber) {
    const section = (await sectionsFor([{ term: save.term, class_number: save.classNumber }])).get(`${save.term}|${save.classNumber}`)
    if (section?.course_id !== toCourseId(save.courseCode))
      return fail("VALIDATION_ERROR", "That section isn't one of this course's.", { classNumber: ["Choose a section from the schedule."] })
  }
  const row: Row = { term: save.term, course_code: save.courseCode, class_number: save.classNumber, meetings: save.meetings }
  // Only sent for terms without sections, so saves keep working before the column exists.
  if (save.instructor !== undefined) row.instructor = save.instructor?.trim() || null
  const written = await db()
    .from("class_details")
    .upsert({ user_id: userId, ...row }, { onConflict: "user_id,term,course_code" })
  if (written.error) return dbError(written.error, "We couldn't save that class.")
  return (await toDetails([row]))[0]
}

const MAX_OTHER_TEACHERS = 12

/** Who UF listed for a course: in this term, then other terms newest first, each with their rating. */
export async function teacherSuggestions(term: string, courseCode: string): Promise<TeacherSuggestions> {
  const sections = () => db().schema("catalog").from("sections").select("instructors").eq("course_id", toCourseId(courseCode))
  const [here, elsewhere] = await Promise.all([sections().eq("term", term), sections().neq("term", term).order("term", { ascending: false }).limit(500)])
  if (here.error) throw here.error
  if (elsewhere.error) throw elsewhere.error
  const names = (rows: unknown) => [...new Set((rows as { instructors: string[] }[]).flatMap((r) => r.instructors))]
  const inTerm = names(here.data).sort()
  const otherTerms = names(elsewhere.data)
    .filter((n) => !inTerm.includes(n))
    .slice(0, MAX_OTHER_TEACHERS)
  const ratings = await ratingsFor([...inTerm, ...otherTerms])
  const rated = (name: string) => ({ name, rating: ratings.get(name) ?? null })
  return { term, courseCode, inTerm: inTerm.map(rated), otherTerms: otherTerms.map(rated) }
}

export async function clearDetail(userId: string, term: string, courseCode: string): Promise<Response | null> {
  const removed = await db().from("class_details").delete().eq("user_id", userId).eq("term", term).eq("course_code", courseCode)
  return removed.error ? dbError(removed.error, "We couldn't clear that class.") : null
}

/**
 * Keeps class details in step with a saved schedule, so times entered in the
 * builder show everywhere. A failure here never fails the schedule save.
 */
export async function detailsFromSchedule(userId: string, term: string, sections: SavedSection[]): Promise<void> {
  const rows = sections
    .filter((s) => s.classNumber)
    .map((s) => ({ user_id: userId, term, course_code: s.courseCode, class_number: s.classNumber, meetings: s.meetings }))
  if (!rows.length) return
  try {
    await db().from("class_details").upsert(rows, { onConflict: "user_id,term,course_code" })
  } catch {
    // The schedule is saved; the next save syncs again.
  }
}
