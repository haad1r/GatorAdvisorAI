/** Colours a student can give a course on the schedule. Cool hues only: red, orange and amber mean problems. */
export const COURSE_COLORS = ["blue", "violet", "sky", "teal", "green", "slate"] as const
export type CourseColor = (typeof COURSE_COLORS)[number]

export const COLOR_LABEL: Record<CourseColor, string> = { blue: "Blue", violet: "Violet", sky: "Sky", teal: "Teal", green: "Green", slate: "Slate" }

export const isCourseColor = (v: unknown): v is CourseColor => COURSE_COLORS.includes(v as CourseColor)

/* Literal class names, so Tailwind sees them. */
export const COLOR_BLOCK: Record<CourseColor, string> = {
  blue: "bg-course-blue/12 border-l-3 border-course-blue",
  violet: "bg-course-violet/12 border-l-3 border-course-violet",
  sky: "bg-course-sky/12 border-l-3 border-course-sky",
  teal: "bg-course-teal/12 border-l-3 border-course-teal",
  green: "bg-course-green/12 border-l-3 border-course-green",
  slate: "bg-course-slate/12 border-l-3 border-course-slate",
}

/** The dot, ringed in a lighter shade of itself. */
export const COLOR_DOT: Record<CourseColor, string> = {
  blue: "bg-course-blue outline-course-blue/40",
  violet: "bg-course-violet outline-course-violet/40",
  sky: "bg-course-sky outline-course-sky/40",
  teal: "bg-course-teal outline-course-teal/40",
  green: "bg-course-green outline-course-green/40",
  slate: "bg-course-slate outline-course-slate/40",
}

/** Each meeting with its course's picked colour, if any. */
export function withColors<M extends { courseCode: string; color?: CourseColor | null }>(meetings: M[], colors: Record<string, CourseColor>): M[] {
  return meetings.map((m) => (colors[m.courseCode] ? { ...m, color: colors[m.courseCode] } : m))
}
