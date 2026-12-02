/*
 * What the advisor can quote: sections of a few UF academic-regulation pages,
 * ranked by embedding similarity to a question. Course descriptions are not
 * here: their vectors come from a different model than the question's, and
 * vectors of two models can't be compared. Pure, with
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
  /** The catalog year of the row, e.g. 2026-2027; empty when the row has none. */
  catalogYear: string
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

export function passageIndex({ policy, policyRows }: { policy: PolicyVectors; policyRows: Row[] }): PassageIndex {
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
      sections.set(key, { ids: [row.id], passage: { key: row.id, title, url: row.source_url, fetchedAt: row.fetched_at, catalogYear: (row.catalog_year ?? "").trim(), text: row.text } })
    }
  }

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
      return found
        .filter((p) => p.url.startsWith(SOURCE))
        .sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1))
        .slice(0, limit)
    },
  }
}
