import "server-only"
import { db } from "@/lib/server/db"
import { isCourseColor, type CourseColor } from "@/lib/course-colors"

/* Postgres "undefined table": the course_colors migration isn't applied yet, so every course keeps its default. */
const NO_TABLE = "42P01"

/* Names picked before the colours changed, shown as the nearest new one. */
const RENAMED: Record<string, CourseColor> = { violet: "purple", sky: "blue", teal: "green", slate: "grey" }

export async function listColors(userId: string): Promise<Record<string, CourseColor>> {
  const found = await db().from("course_colors").select("course_code, color").eq("user_id", userId)
  if (found.error?.code === NO_TABLE) return {}
  if (found.error) throw found.error
  return Object.fromEntries(
    (found.data as { course_code: string; color: string }[]).flatMap((r) => {
      const color = RENAMED[r.color] ?? r.color
      return isCourseColor(color) ? [[r.course_code, color]] : []
    })
  )
}

/** null puts the course back on its default colours. */
export async function saveColor(userId: string, courseCode: string, color: CourseColor | null) {
  const table = db().from("course_colors")
  const done = color
    ? await table.upsert({ user_id: userId, course_code: courseCode, color }, { onConflict: "user_id,course_code" })
    : await table.delete().eq("user_id", userId).eq("course_code", courseCode)
  if (done.error) throw done.error
}
