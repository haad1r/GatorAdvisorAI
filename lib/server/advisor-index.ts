import "server-only"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { passageIndex, type PassageIndex } from "@/lib/ai/advisor/passage-index"
import { parseCsv } from "@/lib/engines/catalog/csv"
import { loadPolicyVectors, sha256 } from "@/lib/engines/recommendations/vectors"

/**
 * null (the advisor behaves as without retrieval) unless
 * data/advisor/policy-vectors-v1.json exists and matches the committed passages.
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
    return passageIndex({ policy: loaded.vectors, policyRows })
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
