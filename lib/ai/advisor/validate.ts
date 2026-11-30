import { z } from "zod"
import type { AdvisorFact, AdvisorStatus } from "@/lib/api/types"

/*
 * Checks a model answer against the Fact Pack before anyone sees it. Each item
 * cites facts, and may only use course codes, numbers, terms, status words and
 * negations that those facts support. It fails closed: one unsupported thing
 * rejects the whole answer. It cannot prove that free prose is right, which is
 * why the screen also shows the cited facts.
 */

export const STATUSES = ["met", "in_progress", "not_met", "unknown", "at_risk", "eligible", "pending", "not_eligible", "info"] as const

const ModelAnswer = z.strictObject({
  cannotAnswer: z.boolean(),
  answer: z
    .array(z.strictObject({ text: z.string().trim().min(1).max(600), factIds: z.array(z.string()).min(1).max(12), status: z.enum(STATUSES) }))
    .max(10),
})
type Item = z.infer<typeof ModelAnswer>["answer"][number]

const lower = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[‐-―]/g, "-").replace(/[“”]/g, '"')

/* Longest and negated phrases first: each match is consumed, so "not met" never also counts as "met". */
const PHRASES: [AdvisorStatus, RegExp][] = [
  ["not_eligible", /\b(?:not (?:yet |currently )?eligible|ineligible|can(?:not|'t) (?:yet )?(?:take|register|enroll))\b/g],
  ["unknown", /\b(?:unknown|unclear|unconfirmed|not (?:yet )?confirmed|can(?:not|'t) (?:be )?(?:decided?|determined?|confirmed?|checked?|tell|say))\b/g],
  ["not_met", /\b(?:not (?:yet |been |currently )*(?:met|satisfied|complete|completed|fulfilled|finished|passed|done|on track)|unmet|incomplete|unsatisfied|still (?:need|needs|needed|to take|open|missing|required)|missing|behind)\b/g],
  ["at_risk", /\bat risk\b/g],
  ["pending", /\b(?:pending|(?:if|once|after|when) you pass)\b/g],
  ["in_progress", /\b(?:in progress|currently (?:taking|enrolled)|underway)\b/g],
  ["eligible", /\b(?:eligible|you (?:can|may) (?:now )?(?:take|register|enroll)|able to (?:take|register|enroll)|allowed to)\b/g],
  ["met", /\b(?:met|satisfied|satisfies|completed?|completes|done|finished|fulfilled|fulfills|passed|on track|all set)\b/g],
]

/** Which status phrases may describe a fact of each status. Wording copied from the cited facts is also allowed. */
const SAYS: Record<AdvisorStatus, AdvisorStatus[]> = {
  met: ["met"],
  in_progress: ["in_progress", "pending"],
  not_met: ["not_met"],
  unknown: ["unknown"],
  at_risk: ["at_risk", "in_progress", "pending"],
  eligible: ["eligible"],
  pending: ["pending", "in_progress"],
  not_eligible: ["not_eligible"],
  info: [],
}

const NEGATION = /\b(?:not|no|never|neither|nor|without|cannot|none|nothing)\b|\b\w+n't\b/g

/* Claims that reach past the engines: allowed only in the cited facts' own words. */
const RESTRICTED =
  /\b(?:guarantee\w*|graduat\w*|waive\w*|exempt\w*|substitut\w*|petition\w*|polic(?:y|ies)|appeal\w*|drop\w*|withdr[ae]w\w*|deadlines?|scholarship\w*|financial|tuition|professors?|instructors?|easy|easier|hard|harder|difficult\w*|recommend\w*|skip\w*|optional|all|every\w*|none|nothing|any\w*|only|always|never|gpa|grades?|seats?|overrides?|permission|approv\w*|ignore\w*)\b/g

const WORDS: Record<string, number> = {
  zero: 0, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, half: 0.5, dozen: 12,
}

const numbers = (s: string) => [
  ...(s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number),
  ...(s.match(/\b[a-z]+\b/g) ?? []).filter((w) => Object.hasOwn(WORDS, w)).map((w) => WORDS[w]),
]
const courses = (s: string) =>
  [...s.matchAll(/\b([a-z]{3})[\s_-]*(\d{4}[a-z]?)\b/g)]
    .filter((m) => !["for", "the", "and", "due", "are", "has"].includes(m[1]))
    .map((m) => m[1] + m[2])
const terms = (s: string) => s.match(/\b(?:spring|summer|fall|autumn|winter)\b(?:\s+\d{4})?/g) ?? []

/** The status phrases a text uses, and the text with them removed. */
function statusWords(text: string) {
  const found: { status: AdvisorStatus; phrase: string }[] = []
  let rest = text
  for (const [status, pattern] of PHRASES)
    rest = rest.replace(pattern, (phrase) => {
      found.push({ status, phrase })
      return " "
    })
  return { found, rest }
}

function check(item: Item, facts: Map<string, AdvisorFact>): string | null {
  const cited = item.factIds.flatMap((id) => facts.get(id) ?? [])
  if (cited.length !== item.factIds.length) return "unknown_fact"
  if (cited.some((f) => f.status !== item.status)) return "status_mismatch"
  const text = lower(item.text)
  // Plain characters only: no look-alike letters, markup or links.
  if (/[^\x20-\x7e\n]/.test(text) || /https?:|www\.|@|\.(?:com|edu|org|net)\b|[<>[\]]/.test(text)) return "format"
  const evidence = lower(cited.map((f) => f.text).join("\n"))

  const known = new Set(courses(evidence))
  if (courses(text).some((c) => !known.has(c))) return "course"
  const values = new Set(numbers(evidence))
  if (numbers(text).some((n) => !values.has(n))) return "number"
  if (terms(text).some((t) => !evidence.includes(t))) return "term"

  const said = statusWords(text)
  const quoted = new Set(statusWords(evidence).found.map((f) => f.phrase))
  if (said.found.some((f) => !SAYS[item.status].includes(f.status) && !quoted.has(f.phrase))) return "status_word"
  const evidenceWords = new Set(evidence.match(/[a-z']+/g) ?? [])
  if ((said.rest.match(NEGATION) ?? []).some((w) => !evidenceWords.has(w))) return "negation"
  if ((text.match(RESTRICTED) ?? []).some((w) => !evidenceWords.has(w))) return "unsupported_claim"
  return null
}

export type Verdict =
  | { ok: true; unknown: true }
  | { ok: true; unknown: false; text: string; cited: AdvisorFact[] }
  | { ok: false; reason: string }

export function validateAnswer(raw: string, pack: AdvisorFact[]): Verdict {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, reason: "not_json" }
  }
  const parsed = ModelAnswer.safeParse(json)
  if (!parsed.success) return { ok: false, reason: "schema" }
  // The model's own wording for "I don't know" is never shown.
  if (parsed.data.cannotAnswer) return { ok: true, unknown: true }
  const items = parsed.data.answer
  if (!items.length) return { ok: false, reason: "empty" }
  const facts = new Map(pack.map((f) => [f.id, f]))
  for (const item of items) {
    const reason = check(item, facts)
    if (reason) return { ok: false, reason }
  }
  const ids = new Set(items.flatMap((i) => i.factIds))
  return { ok: true, unknown: false, text: items.map((i) => i.text).join("\n\n"), cited: pack.filter((f) => ids.has(f.id)) }
}
