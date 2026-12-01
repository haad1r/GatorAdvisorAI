import { asGrade, normalizeTerm, toRows, type Found, type Lines } from "@/lib/transcript/common"
import type { ImportPreview } from "@/lib/api/types"

/*
 * The FloridaShines unofficial transcript. A term line names the school, then
 * each course line reads: number, title, [grade, notation], credit attempted,
 * [earned, carried]. A line with only the attempted credit is current
 * enrollment. Personal details at the top (name, ids, birth date) are never read.
 */

const CODE = /^[A-Z]{3}\s\d{4}[A-Z]?$/
const NUMBER = /^\d+\.\d{2}$/
const GRADE_LIKE = /^[A-Z]{1,2}[+*-]?$/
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
    const [code, ...rest] = line
    const first = rest.findIndex((x) => NUMBER.test(x))
    const words = first < 0 ? rest : rest.slice(0, first)
    const numbers = rest.filter((x) => NUMBER.test(x)).map(Number)
    // A title can print in pieces and a notation (R, *) can follow the grade, so the grade is the first UF grade after the title's first piece.
    let at = words.findIndex((w, i) => i > 0 && asGrade(w))
    if (at < 0 && numbers.length > 1) at = words.findLastIndex((w, i) => i > 0 && GRADE_LIKE.test(w))
    const gradeText = at > 0 ? words[at] : null
    const title = (at > 0 ? words.slice(0, at) : words).join(" ")
    const done = numbers.length > 1 || !!gradeText
    if (!term || !title || !numbers.length) {
      skipped++
      continue
    }
    const uf = school === UF
    const grade = gradeText ? asGrade(gradeText) : null
    const doubt = gradeText && !grade ? `The transcript shows “${gradeText}” where the grade goes.` : done && !gradeText && !uf ? "The transcript shows no grade." : null
    found.push({
      code,
      title,
      credits: numbers[0],
      term,
      grade,
      source: uf ? "uf" : "transfer",
      institution: uf ? null : school,
      status: done ? "completed" : "in_progress",
      ...(doubt && { doubts: [doubt] }),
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
