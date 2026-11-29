import { asGrade, normalizeTerm, toRows, type Found, type Lines } from "@/lib/transcript/common"
import type { ImportPreview } from "@/lib/api/types"

/*
 * The FloridaShines unofficial transcript. A term line names the school, then
 * each course line reads: number, title, [grade], credit attempted, [earned,
 * carried]. A line without a grade is current enrollment. Personal details at
 * the top (name, ids, birth date) are never read.
 */

const CODE = /^[A-Z]{3}\s\d{4}[A-Z]?$/
const NUMBER = /^\d+\.\d{2}$/
const UF = "University of Florida"

export function parseTranscript(lines: Lines): ImportPreview {
  const found: Found[] = []
  let term: string | null = null
  let school = UF
  let transferHours = 0
  let skipped = 0

  for (const line of lines) {
    const heading = normalizeTerm(line[0] ?? "")
    if (heading && line.length > 1) {
      term = heading
      school = line[1]
      continue
    }
    const t = line.indexOf("Transfer Hours:")
    if (t >= 0) transferHours = Number(line[t + 1]) || 0

    if (!CODE.test(line[0] ?? "")) continue
    const [code, title, ...rest] = line
    const gradeText = rest[0] && !NUMBER.test(rest[0]) ? rest[0] : null
    const numbers = rest.filter((x) => NUMBER.test(x)).map(Number)
    if (!term || !title || !numbers.length) {
      skipped++
      continue
    }
    const uf = school === UF
    found.push({
      code,
      title,
      credits: numbers[0],
      term,
      grade: gradeText ? asGrade(gradeText) : null,
      source: uf ? "uf" : "transfer",
      institution: uf ? null : school,
      status: gradeText ? "completed" : "in_progress",
    })
  }

  const { rows, electiveCredits } = toRows(found)
  const listed = rows.filter((r) => r.source !== "uf").reduce((n, r) => n + r.credits, 0)
  const warnings: string[] = []
  if (transferHours > listed)
    warnings.push(
      `Your transcript counts ${transferHours} transfer hours but doesn't list ${listed ? "all of " : ""}those courses. Upload your degree audit instead, or add them by hand.`
    )
  warnings.push("A transcript doesn't show AP, IB or other exam credit, or a Florida AA. The degree audit does.")
  if (skipped) warnings.push(`${skipped} course ${skipped === 1 ? "line" : "lines"} couldn't be read. Compare the list with your transcript.`)
  return { document: "transcript", rows, electiveCredits, facts: {}, warnings }
}
