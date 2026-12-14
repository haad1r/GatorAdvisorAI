import "server-only"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parseCsv } from "@/lib/engines/catalog/csv"
import { compareTerms, type Season, type Term } from "@/lib/engines/schemas/common"

/*
 * UF's official dates (data/calendar, from `python -m scraper.run calendar`).
 * A term is under way from its first day of classes until the next term's
 * first day, so a fall graded in December stays current until spring begins.
 */

export type TermDate = { term: string; session: string; kind: string; label: string; starts: string; ends: string | null }

/** Where students should check a date: the catalog page the data was copied from. */
export const OFFICIAL_DATES_URL = "https://catalog.ufl.edu/UGRD/dates-deadlines/"

export function readTermDates(dataDir: string): TermDate[] {
  try {
    return parseCsv(readFileSync(join(dataDir, "calendar", "dates.csv"), "utf8").replace(/\r\n/g, "\n")).map((r) => ({
      term: r.term,
      session: r.session,
      kind: r.kind,
      label: r.label,
      starts: r.starts,
      ends: r.ends || null,
    }))
  } catch {
    return []
  }
}

let cached: TermDate[] | undefined
export function termDates(): TermDate[] {
  cached ??= readTermDates(join(process.cwd(), "data"))
  return cached
}

/** When the dates on file were collected, or "" when unknown. */
export function termDatesFetchedAt(): string {
  try {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "data", "calendar", "manifest.json"), "utf8")) as { fetched_at?: unknown }
    return typeof manifest.fetched_at === "string" ? manifest.fetched_at : ""
  } catch {
    return ""
  }
}

const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
/** The date in Gainesville, as "2026-12-14". */
export const ufDay = (now: Date) => day.format(now)

const toTerm = (name: string): Term => {
  const [season, year] = name.split(" ")
  return { season: season.toLowerCase() as Season, year: Number(year) }
}

const before = (t: Term): Term =>
  t.season === "spring" ? { season: "fall", year: t.year - 1 } : t.season === "summer" ? { season: "spring", year: t.year } : { season: "summer", year: t.year }

/** Without dates for today: January to April is spring, May to July summer, August on fall. */
function monthTerm(today: string): Term {
  const month = Number(today.slice(5, 7))
  const season: Season = month < 5 ? "spring" : month < 8 ? "summer" : "fall"
  return { season, year: Number(today.slice(0, 4)) }
}

/** Each known term with its first day of classes, earliest first. */
function firstDays(dates: TermDate[]): [Term, string][] {
  const first = new Map<string, string>()
  for (const d of dates) if (d.kind === "classes" && (!first.has(d.term) || d.starts < first.get(d.term)!)) first.set(d.term, d.starts)
  return [...first].map(([term, starts]): [Term, string] => [toTerm(term), starts]).sort((a, b) => a[1].localeCompare(b[1]))
}

/** The term whose classes have begun most recently. Outside the dates on file, the month decides. */
export function termInSession(now: Date, dates: TermDate[] = termDates()): Term {
  const today = ufDay(now)
  const guess = monthTerm(today)
  const starts = firstDays(dates)
  if (!starts.length) return guess
  const begun = starts.filter(([, first]) => first <= today)
  if (!begun.length) {
    const earlier = before(starts[0][0])
    return compareTerms(guess, earlier) < 0 ? guess : earlier
  }
  const latest = begun[begun.length - 1][0]
  if (begun.length < starts.length) return latest
  return compareTerms(guess, latest) > 0 ? guess : latest
}

/** The dates of this term and the next one, for the advisor. */
export function keyDates(now: Date, dates: TermDate[] = termDates()): { today: string; current: Term; dates: TermDate[]; missing: Term[] } {
  const current = termInSession(now, dates)
  const next: Term = current.season === "spring" ? { season: "summer", year: current.year } : current.season === "summer" ? { season: "fall", year: current.year } : { season: "spring", year: current.year + 1 }
  const wanted = (t: TermDate) => [current, next].some((c) => compareTerms(c, toTerm(t.term)) === 0)
  const missing = [current, next].filter((c) => !dates.some((t) => compareTerms(c, toTerm(t.term)) === 0))
  return { today: ufDay(now), current, dates: dates.filter(wanted), missing }
}
