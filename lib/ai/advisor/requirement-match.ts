import type { AdvisorFact } from "@/lib/api/types"

/*
 * Which requirement facts a question names, for guardFacts (claim case A10).
 * Precision over recall: a miss only leaves the answer as the model chose it,
 * while a wrong match adds an unrelated fact. Matching only ever adds engine
 * facts to the answer; it never says anything about their status, so an
 * unknown stays unknown. No fuzzy or edit-distance matching, no stemming.
 */

const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

/** Two-letter words that could be a title's parenthetical without being an acronym. */
const COMMON = new Set(["it", "is", "or", "in", "on", "as", "at", "be", "by", "do", "go", "if", "me", "my", "no", "of", "so", "to", "up", "us", "we", "an", "am"])

type Alias = {
  /** On the normalized question. */
  asked: RegExp
  /** On the normalized requirement title. */
  title: RegExp
  /** A group of requirements: only those that are not met are forced, so a long list cannot crowd out the answer. */
  group?: true
}

/* Each entry names one requirement idea. A phrase that could mean something else is left out. */
const ALIASES: Alias[] = [
  { asked: /\b(?:writing requirements?|wr|gordon rule)\b/, title: /\bwriting\b|\bwr\b/ },
  { asked: /\b(?:major cores?|major core (?:courses|coursework|requirements?)|core (?:courses|coursework))\b/, title: /\bcore\b/ },
  // "gen ed h" names one requirement; the literal check below handles that.
  { asked: /\b(?:gen ?eds?|general education)\b(?! (?:[a-z]|b p|c l a s)\b)/, title: /\bgen ed\b/, group: true },
]

function titleOf(fact: AdvisorFact) {
  return /^Requirement "([^"]+)":/.exec(fact.text)?.[1]
}

/** The question names this requirement fact, by its title, a part of it, or a known alias. */
export function namesRequirement(question: string, fact: AdvisorFact): boolean {
  const title = titleOf(fact)
  if (!title) return false
  const asked = ` ${normalize(question)} `
  const inside = /\(([^)]*)\)/.exec(title)?.[1] ?? ""
  // The full title, its name before a parenthetical, or the parenthetical itself ("Gen Ed H").
  const names = [title, title.split("(")[0], inside].map(normalize).filter((name) => name.length >= 4)
  if (names.some((name) => asked.includes(` ${name} `))) return true
  // An all-capitals acronym in the title ("WR") as a whole word. A single letter is never enough.
  const acronym = /^[A-Z]{2,5}$/.test(inside.trim()) && !COMMON.has(inside.trim().toLowerCase()) ? inside.trim().toLowerCase() : null
  if (acronym && asked.includes(` ${acronym} `)) return true
  const wanted = normalize(title)
  return ALIASES.some((a) => a.asked.test(asked.trim()) && a.title.test(wanted) && (!a.group || fact.status !== "met"))
}

/** "CT" in capitals, or Critical Tracking spelled out. Lower-case "ct" is not matched. */
const criticalTracking = (question: string) => /\bCT\b/.test(question) || /\bcritical tracking\b/i.test(question)

/** The question names Critical Tracking and this is one of its facts: the next deadline, or any milestone not met. */
export function namesTracking(question: string, fact: AdvisorFact): boolean {
  if (!criticalTracking(question)) return false
  if (/^Next Critical Tracking deadline/.test(fact.text)) return true
  return /^Critical Tracking, /.test(fact.text) && fact.status !== "met"
}
