import "server-only"
import { db } from "@/lib/server/db"
import { getEngine } from "@/lib/server/engine"
import { ratingsFor } from "@/lib/server/courses"
import { fail } from "@/lib/server/responses"
import { dbError, type DbError } from "@/lib/server/route"
import { parseCourseId } from "@/lib/engines/schemas/common"
import { weekdayOf } from "@/lib/schedules"
import type { Delivery, MeetingEntry, MeetingKind, SavedSchedule, ScheduleList, ScheduleSave, ScheduleTerm, Weekday } from "@/lib/api/types"

type ScheduleRow = { id: string; term: string; name: string; is_primary: boolean; version: number; updated_at: string }
type SectionRow = { id: string; schedule_id: string; course_code: string; class_number: string | null; section: string | null }
type MeetingRow = {
  schedule_section_id: string
  kind: MeetingKind
  day: Weekday | null
  start_time: string | null
  end_time: string | null
  exam_date: string | null
  location: string | null
  online: boolean
}
type BlockRow = { schedule_id: string; label: string; day: Weekday; start_time: string; end_time: string }
type CatalogSection = { class_number: string; credits_min: number | string | null; credits_max: number | string | null; delivery: string | null; instructors: string[] }

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)
const DELIVERY: Delivery[] = ["PC", "HB", "PD", "AD"]

/** Terms the schedule data covers that are still open, oldest first. */
export async function openTerms(): Promise<ScheduleTerm[]> {
  const r = await db().schema("catalog").from("terms").select("term, name").eq("closed", false).order("term")
  if (r.error) throw r.error
  return (r.data as { term: string; name: string }[]).map((t) => ({ code: t.term, name: t.name }))
}

/** The student's schedules for one term, oldest first, with everything the builder shows. */
export async function listSchedules(userId: string, term: ScheduleTerm, terms: ScheduleTerm[]): Promise<ScheduleList> {
  const list: ScheduleList = { term, terms, schedules: [] }
  const schedules = await db()
    .from("schedules")
    .select("id, term, name, is_primary, version, updated_at")
    .eq("user_id", userId)
    .eq("term", term.code)
    .order("created_at")
  if (schedules.error) throw schedules.error
  const rows = schedules.data as ScheduleRow[]
  if (!rows.length) return list
  const ids = rows.map((r) => r.id)

  const [sections, blocks] = await Promise.all([
    db().from("schedule_sections").select("id, schedule_id, course_code, class_number, section").eq("user_id", userId).in("schedule_id", ids).order("course_code"),
    db().from("schedule_blocks").select("schedule_id, label, day, start_time, end_time").eq("user_id", userId).in("schedule_id", ids).order("start_time"),
  ])
  if (sections.error) throw sections.error
  if (blocks.error) throw blocks.error
  const sectionRows = sections.data as SectionRow[]

  const meetings = sectionRows.length
    ? await db()
        .from("schedule_meetings")
        .select("schedule_section_id, kind, day, start_time, end_time, exam_date, location, online")
        .eq("user_id", userId)
        .in("schedule_section_id", sectionRows.map((s) => s.id))
    : { data: [], error: null }
  if (meetings.error) throw meetings.error

  const classNumbers = [...new Set(sectionRows.map((s) => s.class_number).filter((n): n is string => !!n))]
  const offered = classNumbers.length
    ? await db().schema("catalog").from("sections").select("class_number, credits_min, credits_max, delivery, instructors").eq("term", term.code).in("class_number", classNumbers)
    : { data: [], error: null }
  if (offered.error) throw offered.error
  const catalogSections = new Map((offered.data as CatalogSection[]).map((s) => [s.class_number, s]))
  const ratings = await ratingsFor([...new Set([...catalogSections.values()].flatMap((s) => s.instructors))])
  const { catalog } = getEngine()

  const meetingsBySection = Map.groupBy(meetings.data as MeetingRow[], (m) => m.schedule_section_id)
  const toEntry = (m: MeetingRow): MeetingEntry => ({
    kind: m.kind,
    day: m.kind === "exam" ? null : m.day,
    start: hhmm(m.start_time),
    end: hhmm(m.end_time),
    examDate: m.exam_date,
    location: m.location,
    online: m.online,
  })

  list.schedules = rows.map((row) => {
    const mine = sectionRows.filter((s) => s.schedule_id === row.id)
    const credits = { min: 0, max: 0 }
    const out = mine.map((s) => {
      const c = s.class_number ? catalogSections.get(s.class_number) : undefined
      const sectionCredits = c?.credits_min != null ? { min: Number(c.credits_min), max: Number(c.credits_max ?? c.credits_min) } : null
      if (sectionCredits) {
        credits.min += sectionCredits.min
        credits.max += sectionCredits.max
      }
      const id = parseCourseId(s.course_code)
      return {
        classNumber: s.class_number ?? "",
        courseCode: s.course_code,
        section: s.section ?? "",
        title: (id && catalog.courses[id]?.name) || s.course_code,
        credits: sectionCredits,
        delivery: DELIVERY.includes(c?.delivery as Delivery) ? (c!.delivery as Delivery) : null,
        instructors: (c?.instructors ?? []).map((name) => ({ name, rating: ratings.get(name) ?? null })),
        meetings: (meetingsBySection.get(s.id) ?? []).map(toEntry).sort((a, b) => (a.start ?? "99").localeCompare(b.start ?? "99")),
      }
    })
    const schedule: SavedSchedule = {
      id: row.id,
      term: row.term,
      name: row.name,
      isPrimary: row.is_primary,
      version: row.version,
      updatedAt: row.updated_at,
      credits,
      sections: out,
      blocks: (blocks.data as BlockRow[])
        .filter((b) => b.schedule_id === row.id)
        .map((b) => ({ label: b.label, day: b.day, start: hhmm(b.start_time)!, end: hhmm(b.end_time)! })),
    }
    return schedule
  })
  return list
}

/** The term of one of the student's schedules, or null when it isn't theirs. */
export async function scheduleTerm(userId: string, id: string): Promise<string | null> {
  const r = await db().from("schedules").select("term").eq("user_id", userId).eq("id", id).maybeSingle()
  if (r.error) throw r.error
  return (r.data as { term: string } | null)?.term ?? null
}

/** What save_schedule takes. An exam's day comes from its date, so the database's day/time check holds. */
export function toRpcSections(save: ScheduleSave) {
  return save.sections.map((s) => ({
    class_number: s.classNumber,
    meetings: s.meetings.map((m) => ({
      kind: m.kind,
      day: m.kind === "exam" ? (m.start && m.examDate ? weekdayOf(m.examDate) : null) : m.day,
      start_time: m.start || null,
      end_time: m.end || null,
      exam_date: m.kind === "exam" ? m.examDate : null,
      location: m.location?.trim() || null,
      online: m.online,
    })),
  }))
}

export function toRpcBlocks(save: ScheduleSave) {
  return save.blocks.map((b) => ({ label: b.label.trim(), day: b.day, start_time: b.start, end_time: b.end }))
}

export const scheduleMissing = () => fail("NOT_FOUND", "That schedule doesn't exist. It may have been deleted in another tab.")

/** The schedule functions' own errors, then the shared ones. */
export function scheduleError(error: DbError, fallback: string) {
  if (error?.code === "P0002") return scheduleMissing()
  if (error?.code === "P0413") return fail("VALIDATION_ERROR", "You can have up to 10 schedules per term. Delete one first.")
  if (error?.code === "23514") return fail("VALIDATION_ERROR", "Something in this schedule isn't allowed, such as a class that isn't offered this term.")
  return dbError(error, fallback)
}
