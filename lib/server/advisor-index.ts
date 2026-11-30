import "server-only"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { passageIndex, type PassageIndex } from "@/lib/ai/advisor/passage-index"
import { parseCsv } from "@/lib/engines/catalog/csv"
import { loadPolicyVectors, sha256 } from "@/lib/engines/recommendations/vectors"
import { readCourseVectors } from "@/lib/server/course-vectors"

/**
 * null (the advisor behaves as without retrieval) unless
 * data/advisor/policy-vectors-v1.json exists and matches the committed passages.
 * Course descriptions join only when the course vectors are usable too.
 */
export function readAdvisorIndex(dataDir: string): PassageIndex | null {
  let artifact: string
  try {
    artifact = readFileSync(join(dataDir, "advisor", "policy-vectors-v1.json"), "utf8")
  } catch {
    return null // not built: the ordinary state, nothing to report
  }
  try {
    const csv = readFileSync(join(dataDir, "policies", "passages.csv"), "utf8").replace(/\r\n/g, "\n")
    const policyRows = parseCsv(csv)
    const loaded = loadPolicyVectors(artifact, { passagesSha256: sha256(csv), ids: policyRows.map((row) => row.id) })
    if (!("vectors" in loaded)) {
      console.warn(`advisor: retrieval is off (${loaded.reason})`)
      return null
    }
    const courses = readCourseVectors(dataDir)
    const courseRows = courses ? parseCsv(readFileSync(join(dataDir, "catalog", "courses.csv"), "utf8").replace(/\r\n/g, "\n")) : []
    return passageIndex({ policy: loaded.vectors, policyRows, courses, courseRows })
  } catch {
    console.warn("advisor: retrieval is off (unreadable)")
    return null
  }
}

let cached: { index: PassageIndex | null } | undefined

export function advisorIndex(): PassageIndex | null {
  cached ??= { index: readAdvisorIndex(join(process.cwd(), "data")) }
  return cached.index
}
