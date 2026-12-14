/** Colours a student can give a course on the schedule. No reds: red means a problem. Exams also get an orange outline. */
export const COURSE_COLORS = ["blue", "green", "yellow", "orange", "purple", "grey"] as const
export type CourseColor = (typeof COURSE_COLORS)[number]

export const COLOR_LABEL: Record<CourseColor, string> = { blue: "Blue", green: "Green", yellow: "Yellow", orange: "Orange", purple: "Purple", grey: "Grey" }

export const isCourseColor = (v: unknown): v is CourseColor => COURSE_COLORS.includes(v as CourseColor)

/* Literal class names, so Tailwind sees them. */
export const COLOR_BLOCK: Record<CourseColor, string> = {
  blue: "bg-course-blue/20",
  green: "bg-course-green/20",
  yellow: "bg-course-yellow/20",
  orange: "bg-course-orange/20",
  purple: "bg-course-purple/20",
  grey: "bg-course-grey/20",
}

/** The dot, ringed in a lighter shade of itself. */
export const COLOR_DOT: Record<CourseColor, string> = {
  blue: "bg-course-blue outline-course-blue/40",
  green: "bg-course-green outline-course-green/40",
  yellow: "bg-course-yellow outline-course-yellow/40",
  orange: "bg-course-orange outline-course-orange/40",
  purple: "bg-course-purple outline-course-purple/40",
  grey: "bg-course-grey outline-course-grey/40",
}

/** Each meeting with its course's picked colour, if any. */
export function withColors<M extends { courseCode: string; color?: CourseColor | null }>(meetings: M[], colors: Record<string, CourseColor>): M[] {
  return meetings.map((m) => (colors[m.courseCode] ? { ...m, color: colors[m.courseCode] } : m))
}
