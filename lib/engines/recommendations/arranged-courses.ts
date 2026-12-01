import file from "../../../data/recommendations/arranged-courses-v1.json"

/*
 * Individually arranged courses (independent study, research and theses, internships,
 * practicums, co-ops), built by scripts/build-arranged-courses.ts. The ranker lists
 * them after regular courses; it never hides them.
 */
export const ARRANGED_VERSION: string = file.version

export const ARRANGED_COURSES: Readonly<Record<string, { kind: string; rule: string }>> = file.courses
