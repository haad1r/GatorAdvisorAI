/*
 * What the advisor can quote: sections of a few UF academic-regulation pages and
 * course descriptions, ranked by embedding similarity to a question. Pure, with
 * type imports only, so scripts/probe-advisor-retrieval.ts can use it too.
 * Every word here comes from a web page and is untrusted data.
 */
import type { PolicyVectors } from "@/lib/engines/recommendations/vectors"

export type Passage = {
  key: string
  title: string
  url: string
  /** ISO timestamp of when the page was read. */
  fetchedAt: string
  text: string
}
export type Found = Passage & { score: number }
export type PassageIndex = {
  model: string
  dimensions: number
  /** The most similar passages at or above `minimum`, best first. */
  search(query: Int8Array, options: { limit: number; minimum: number }): Found[]
}

type Row = Record<string, string>
const SOURCE = "https://catalog.ufl.edu/"

/**
 * `courses` is null when there are no usable course vectors, or they come from a
 * different model or size than the policy vectors: then only policies are searched.
 */
export function passageIndex({
  policy,
  policyRows,
  courses,
  courseRows,
}: {
  policy: PolicyVectors
  policyRows: Row[]
  courses: PolicyVectors | null
  courseRows: Row[]
}): PassageIndex {
  // A section split into parts is quoted whole, so a rule never loses its exceptions.
  const sections = new Map<string, { passage: Passage; ids: string[] }>()
  for (const row of policyRows) {
    const key = `${row.source_url}|${row.heading}`
    const section = sections.get(key)
    if (section && Number(row.part) > 1) {
      section.ids.push(row.id)
      section.passage.text += `\n${row.text}`
    } else {
      const title = row.heading ? `${row.page_title}: ${row.heading}` : row.page_title
      sections.set(key, { ids: [row.id], passage: { key: row.id, title, url: row.source_url, fetchedAt: row.fetched_at, text: row.text } })
    }
  }
  const usable = courses && courses.model === policy.model && courses.dimensions === policy.dimensions ? courses : null
  const coursesById = new Map(courseRows.map((row) => [row.id, row]))

  return {
    model: policy.model,
    dimensions: policy.dimensions,
    search(query, { limit, minimum }) {
      const found: Found[] = []
      const scores = policy.nearest(query)
      for (const { passage, ids } of sections.values()) {
        const score = Math.max(...ids.map((id) => scores.get(id) ?? -1))
        if (score >= minimum) found.push({ ...passage, score })
      }
      for (const [id, score] of usable?.nearest(query) ?? []) {
        const row = coursesById.get(id)
        if (score < minimum || !row?.description) continue
        found.push({
          key: id,
          title: `${row.code}: ${row.name} (course description)`,
          url: row.source_url,
          fetchedAt: row.fetched_at,
          text: row.description,
          score,
        })
      }
      return found
        .filter((p) => p.url.startsWith(SOURCE))
        .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1))
        .slice(0, limit)
    },
  }
}
