import { termOrder } from "./onboarding"

/* Term helpers for display (the dashboard's term timeline). Grade rules come from the engine. */

const SEASONS = ["Spring", "Summer", "Fall"] as const

/** Safety cap so a bad profile can't render hundreds of columns (8 years of fall/spring). */
const MAX_TERMS = 16

/**
 * UF term for a calendar day ("YYYY-MM-DD"): Jan-Apr Spring, May-Jul Summer,
 * Aug-Dec Fall. The Schedule page opens on this term.
 */
export function termForDate(iso: string) {
  const [year, month] = iso.split("-").map(Number)
  const season = month <= 4 ? "Spring" : month <= 7 ? "Summer" : "Fall"
  return `${season} ${year}`
}

const CODE_DIGIT = { Spring: "1", Summer: "5", Fall: "8" } as const

/** "Fall 2026" -> "2268", the schedule data's term code. */
export function codeOfTerm(term: string) {
  const [season, year] = term.split(" ")
  return `2${year.slice(2)}${CODE_DIGIT[season as keyof typeof CODE_DIGIT]}`
}

/** "2268" -> "Fall 2026". */
export function termOfScheduleCode(code: string) {
  const season = SEASONS.find((s) => CODE_DIGIT[s] === code[3])
  return `${season} 20${code.slice(1, 3)}`
}

/** A schedule term code: "2", two year digits, then 1 (spring), 5 (summer) or 8 (fall). */
export const SCHEDULE_TERM_CODE = /^2\d{2}[158]$/

/**
 * Fall and Spring terms from `first` to `last`, both included, in order.
 * Summer terms appear only when listed in `summers` (a student who took
 * classes then). Returns [] when either term is unreadable or `last` comes
 * before `first`, and at most MAX_TERMS terms.
 */
export function termsBetween(first: string, last: string, summers: string[] = []): string[] {
  const start = termOrder(first)
  const end = termOrder(last)
  if (start == null || end == null || end < start) return []
  const terms: string[] = []
  for (let o = start; o <= end && terms.length < MAX_TERMS; o++) {
    const term = `${SEASONS[o % 3]} ${Math.floor(o / 3)}`
    if (o % 3 !== 1 || summers.includes(term)) terms.push(term)
  }
  return terms
}

/** Every term from first to last, every summer included. */
export function allTermsBetween(first: string, last: string): string[] {
  const from = Number(first.split(" ")[1])
  const to = Number(last.split(" ")[1])
  const summers = Number.isInteger(from) && Number.isInteger(to) ? Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => `Summer ${from + i}`) : []
  return termsBetween(first, last, summers)
}

/** "Fall 2025" -> "F25", "Summer 2026" -> "Su26". Anything else is returned unchanged. */
export function shortTerm(term: string) {
  const m = term.match(/^(Spring|Summer|Fall) \d{2}(\d{2})$/)
  if (!m) return term
  const prefix = m[1] === "Summer" ? "Su" : m[1][0]
  return `${prefix}${m[2]}`
}
