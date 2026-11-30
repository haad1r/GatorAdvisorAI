import "server-only"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseCsv } from "@/lib/engines/catalog/csv"
import { INTEREST_QUERIES } from "@/lib/engines/recommendations/interest-queries"
import { interestsSha, loadVectors, sha256, type CourseVectors } from "@/lib/engines/recommendations/vectors"
import { INTEREST_GROUPS } from "@/lib/survey"

/**
 * On by default (team lead's instruction): subject tags still decide, and the unreviewed
 * model similarity only refines. Unset, empty or "true" is on; anything else, such as
 * "false", turns it off.
 */
export const semanticMatchingEnabled = () =>
  ["", "true"].includes((process.env.RECOMMENDATIONS_SEMANTIC_INTERESTS ?? "").trim().toLowerCase())

/** Reads the artifact and checks it against today's catalog and interest list. null: use the subject tags. */
export function readCourseVectors(dataDir: string): CourseVectors | null {
  try {
    const csv = readFileSync(join(dataDir, "catalog", "courses.csv"), "utf8").replace(/\r\n/g, "\n")
    const interests = INTEREST_GROUPS.flatMap((g) => g.interests)
    const loaded = loadVectors(readFileSync(join(dataDir, "recommendations", "course-vectors-v2.json"), "utf8"), {
      catalogSha256: sha256(csv),
      interestsSha256: interestsSha(INTEREST_QUERIES),
      interestIds: interests.map((i) => i.value),
      courseIds: parseCsv(csv).map((row) => row.id),
    })
    if ("vectors" in loaded) return loaded.vectors
    console.warn(`recommendations: course vectors not used (${loaded.reason}); using subject tags`)
  } catch {
    console.warn("recommendations: course vectors not readable; using subject tags")
  }
  return null
}

let cached: { vectors: CourseVectors | null } | undefined

/** Read once per server process, like the engine's catalog. null when switched off. */
export function courseVectors(): CourseVectors | null {
  if (!semanticMatchingEnabled()) return null
  cached ??= { vectors: readCourseVectors(join(process.cwd(), "data")) }
  return cached.vectors
}
