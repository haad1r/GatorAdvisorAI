/*
 * Builds the list of individually arranged courses (#11, #51): independent study,
 * supervised research and theses, internships, practicums and co-ops. A student
 * can't just register for these; an instructor, placement or employer has to agree.
 * The ranker lists them after regular courses instead of letting them lead a list
 * (they fill requirements and carry their subject's tag, so they used to tie and win
 * on course code). They are never hidden.
 *
 *   node scripts/build-arranged-courses.ts           # rewrite the output
 *   node scripts/build-arranged-courses.ts --check   # fail if the committed output is stale
 *
 * The catalog has no attribute for this, so the rules below use the title and UF's
 * course-number endings. Rules and output were reviewed by AI at the #11 owner's
 * request (not a human review). Deterministic: no network, no model, no clock.
 */
import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
// @ts-expect-error Node requires the extension when stripping types directly.
import { parseCsv } from "../lib/engines/catalog/csv.ts"

export const VERSION = "arranged_v1"
export const OUTPUT = "data/recommendations/arranged-courses-v1.json"
const CATALOG = "data/catalog/courses.csv"

export type Kind = "independent_study" | "research" | "internship_practicum" | "co_op"

/** Title phrases, checked in this order; the first match names the kind. */
export const TITLE_RULES: Array<[Kind, RegExp]> = [
  ["independent_study", /\b(individual (work|study|studies|problems|reading|readings|research)|independent (study|studies|research|reading|readings)|directed (independent )?(study|studies|reading|readings|research|individual)|special problems)\b/i],
  ["research", /\b(undergraduate research|supervised research|honors thesis|senior thesis|senior honors thesis|research experience|directed research|research participation|undergraduate thesis)\b/i],
  ["internship_practicum", /\b(internships?|practicum|practical work|field experience|fieldwork|field work|externship|clinical experience|work experience|student teaching)\b/i],
  ["co_op", /\b(co-?op|cooperative education|cooperative work)\b/i],
]

/**
 * UF course-number endings for arranged work. Used only when the title says nothing
 * and the course has variable credits or S/U grading, because some of these numbers
 * also hold ordinary classes (for example design and seminar courses).
 */
export const NUMBER_ENDINGS: Record<string, Kind> = {
  "905": "independent_study", "906": "independent_study",
  "910": "research", "911": "research", "912": "research", "913": "research", "917": "research", "918": "research",
  "970": "research", "971": "research",
  "940": "internship_practicum", "941": "internship_practicum", "942": "internship_practicum", "943": "internship_practicum",
  "944": "internship_practicum", "945": "internship_practicum", "946": "internship_practicum", "947": "internship_practicum",
  "948": "internship_practicum", "949": "co_op",
}

/** Scheduled classes that only sound arranged: seminars, ensembles, and fixed-credit lab (L) or combined (C) sections. */
export function isScheduledClass(code: string, name: string, fixedLetterGraded: boolean) {
  return /\b(seminar|ensemble)\b/i.test(name) || (fixedLetterGraded && /[LC]$/.test(code))
}

export function classify(row: Record<string, string>): { kind: Kind; rule: string } | null {
  const variable = row.credits_min !== row.credits_max
  const su = row.grading === "su"
  const byTitle = TITLE_RULES.find(([, pattern]) => pattern.test(row.name))
  const ending = /^[A-Z]{3} ?[1-4](\d{3})/.exec(row.code)?.[1]
  const byNumber = ending ? NUMBER_ENDINGS[ending] : undefined
  let match: { kind: Kind; rule: string } | null = null
  if (byTitle) match = { kind: byTitle[0], rule: "title" }
  else if (byNumber && (variable || su)) match = { kind: byNumber, rule: variable ? "number + variable credits" : "number + S/U grading" }
  if (!match || isScheduledClass(row.code, row.name, !variable && !su)) return null
  return match
}

export function buildArrangedCourses(text: string) {
  const rows: Record<string, string>[] = parseCsv(text)
  const courses: Record<string, { kind: Kind; rule: string }> = {}
  const perKind: Record<Kind, number> = { independent_study: 0, research: 0, internship_practicum: 0, co_op: 0 }
  const years = new Set<string>()
  for (const row of [...rows].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    years.add(row.catalog_year)
    const match = classify(row)
    if (!match) continue
    courses[row.id] = match
    perKind[match.kind]++
  }
  if (years.size !== 1) throw new Error("Expected one catalog year")
  return {
    version: VERSION,
    review: "Rules and output reviewed by AI (Claude) at the #11 owner's request, approved by fanggs. Not a human review.",
    provenance: {
      generator: "scripts/build-arranged-courses.ts",
      input: CATALOG,
      input_sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      catalog_year: [...years][0],
    },
    counts: { courses: Object.keys(courses).length, ...perKind },
    courses,
  }
}

/** One course per line, so a catalog refresh gives a readable diff. */
export function serialize({ courses, ...header }: ReturnType<typeof buildArrangedCourses>) {
  const lines = Object.entries(courses).map(([id, value]) => `    ${JSON.stringify(id)}: ${JSON.stringify(value)}`)
  return `${JSON.stringify(header, null, 2).slice(0, -2)},\n  "courses": {\n${lines.join(",\n")}\n  }\n}\n`
}

function main() {
  const result = buildArrangedCourses(readFileSync(CATALOG, "utf8"))
  const output = serialize(result)
  if (process.argv.includes("--check")) {
    if (readFileSync(OUTPUT, "utf8").replace(/\r\n/g, "\n") !== output) throw new Error(`${OUTPUT} is stale; run this script`)
    return
  }
  writeFileSync(OUTPUT, output)
  console.log(JSON.stringify(result.counts))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main()
