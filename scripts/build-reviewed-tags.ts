/*
 * Builds the description_reviewed course tags (#11) from the review decisions on
 * the model-assisted proposals (tag-review-batch-v1/v2).
 *
 *   node scripts/build-reviewed-tags.ts           # rewrite the output
 *   node scripts/build-reviewed-tags.ts --check   # fail if the committed output is stale
 *
 * The decisions file records who made each decision and how. The first one,
 * tag_review_decisions_v1, is an AI review the #11 owner delegated and approved:
 * it is labelled as such everywhere and must not be presented as a human review.
 *
 * A decision only counts when its course, proposed interest and evidence match a
 * proposal, the evidence is still in the catalog description, and the description
 * is the exact text that was reviewed (sha256). A changed description needs a new
 * review. Deterministic: no network, no model, no clock.
 */
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"

export const OUTPUT = "data/recommendations/course-tags-reviewed-v2.json"
export const DECISIONS = "data/recommendations/tag-review-decisions-v1.json"
export const BATCHES = ["data/recommendations/tag-review-batch-v1.json", "data/recommendations/tag-review-batch-v2.json"]
const CATALOG = "data/catalog/courses.csv"

type Proposal = { course_id: string; interest_id: string; evidence: string }
type Decision = {
  batch: string; course_id: string; code: string; proposed_interest_id: string
  decision: "accept" | "revise" | "reject"; interest_id: string; reason: string; evidence: string
  descriptionSha256: string; catalogYear: string; sourceUrl: string
}
type Decisions = {
  decisions_version: string; interest_list_version: "interests_v1"; tag_version: string
  review_method: string; reviewer: string; note: string; reviewedAt: string; decisions: Decision[]
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex")

export function buildReviewedTags(catalogText: string, decisionsText: string, batchTexts: string[]) {
  const catalog = new Map(parseCsv(catalogText).map((row: Record<string, string>) => [row.id, row]))
  const decisions: Decisions = JSON.parse(decisionsText)
  const proposals = new Map<string, Proposal>()
  for (const text of batchTexts) {
    const batch = JSON.parse(text)
    for (const p of batch.candidates as Proposal[]) proposals.set(`${batch.batch_version}|${p.course_id}|${p.interest_id}`, p)
  }

  const seen = new Set<string>()
  const tags: Array<Record<string, string>> = []
  const counts = { accept: 0, revise: 0, reject: 0 }
  for (const d of decisions.decisions) {
    const proposal = proposals.get(`${d.batch}|${d.course_id}|${d.proposed_interest_id}`)
    if (!proposal) throw new Error(`No proposal for ${d.course_id} / ${d.proposed_interest_id} in ${d.batch}`)
    if (proposal.evidence !== d.evidence) throw new Error(`Evidence differs from the proposal for ${d.course_id}`)
    const course = catalog.get(d.course_id)
    if (!course) throw new Error(`Course ${d.course_id} is not in the catalog`)
    if (course.code !== d.code) throw new Error(`Course code changed for ${d.course_id}`)
    if (course.catalog_year !== d.catalogYear) throw new Error(`Catalog year changed since review for ${d.code}`)
    if (sha256(course.description) !== d.descriptionSha256) throw new Error(`Catalog description changed since review for ${d.code}`)
    if (!course.description.includes(d.evidence)) throw new Error(`Evidence is absent from the description of ${d.code}`)
    if (d.decision !== "revise" && d.interest_id !== d.proposed_interest_id) throw new Error(`Only a revise changes the interest (${d.code})`)
    counts[d.decision]++
    if (d.decision === "reject") continue
    const key = `${d.course_id}|${d.interest_id}`
    if (seen.has(key)) continue // two proposals reviewed into the same tag: one tag
    seen.add(key)
    tags.push({
      course_id: d.course_id, code: d.code, interest_id: d.interest_id, decision: d.decision,
      evidence: d.evidence, description_sha256: d.descriptionSha256, source_url: d.sourceUrl,
    })
  }
  tags.sort((a, b) => (a.course_id + a.interest_id < b.course_id + b.interest_id ? -1 : 1))

  return {
    tag_version: decisions.tag_version,
    interest_list_version: decisions.interest_list_version,
    source: "description_reviewed",
    reviewed_by: decisions.reviewer,
    review_method: decisions.review_method,
    review_note: decisions.note,
    reviewed_at: decisions.reviewedAt,
    provenance: {
      generator: "scripts/build-reviewed-tags.ts",
      decisions: DECISIONS,
      decisions_sha256: sha256(decisionsText.replace(/\r\n/g, "\n")),
      proposals: BATCHES,
      catalog: CATALOG,
      catalog_year: [...new Set(decisions.decisions.map((d) => d.catalogYear))].join(","),
    },
    counts: { decisions: decisions.decisions.length, ...counts, tags: tags.length },
    tags,
  }
}

/** One tag per line, so a new review gives a readable diff. */
export function serialize({ tags, ...header }: ReturnType<typeof buildReviewedTags>) {
  return `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "tags": [\n${tags.map((t) => `    ${JSON.stringify(t)}`).join(",\n")}\n  ]\n}\n`
}

export function build() {
  return buildReviewedTags(readFileSync(CATALOG, "utf8"), readFileSync(DECISIONS, "utf8"), BATCHES.map((f) => readFileSync(f, "utf8")))
}

function main() {
  const result = build()
  const output = serialize(result)
  if (process.argv.includes("--check")) {
    if (readFileSync(OUTPUT, "utf8").replace(/\r\n/g, "\n") !== output) throw new Error(`${OUTPUT} is stale; run this script`)
    return
  }
  writeFileSync(OUTPUT, output)
  console.log(JSON.stringify(result.counts))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main()
