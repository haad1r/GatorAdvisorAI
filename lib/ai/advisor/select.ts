import { z } from "zod"
import type { AdvisorFact } from "@/lib/api/types"

/*
 * The model never writes what a student reads. It only names which engine facts
 * answer the question, in order; the app shows the engine's own text for them.
 * Anything else in its reply, including any prose, rejects the whole reply.
 */

export const MAX_SELECTED = 12

const Selection = z.strictObject({
  cannotAnswer: z.boolean(),
  factIds: z.array(z.string()).max(MAX_SELECTED),
})

export const SELECTION_SCHEMA = {
  type: "object",
  properties: { cannotAnswer: { type: "boolean" }, factIds: { type: "array", items: { type: "string" }, maxItems: MAX_SELECTED } },
  required: ["cannotAnswer", "factIds"],
  additionalProperties: false,
}

export type Selected = { ok: true; facts: AdvisorFact[] } | { ok: false; reason: string }

/** The selected facts in the model's order; none when it says the facts don't answer. */
export function selectFacts(raw: string, pack: AdvisorFact[]): Selected {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { ok: false, reason: "not_json" }
  }
  const parsed = Selection.safeParse(json)
  if (!parsed.success) return { ok: false, reason: "schema" }
  if (parsed.data.cannotAnswer) return { ok: true, facts: [] }
  const ids = [...new Set(parsed.data.factIds)]
  if (!ids.length) return { ok: false, reason: "empty" }
  const byId = new Map(pack.map((f) => [f.id, f]))
  const facts = ids.flatMap((id) => byId.get(id) ?? [])
  return facts.length === ids.length ? { ok: true, facts } : { ok: false, reason: "unknown_fact" }
}

/** Server-enforced selection rules from claim-validation cases A7–A10.
 * Only engine facts are passed here; retrieved page text cannot become mandatory.
 * Requirement matching is literal after punctuation folding, not semantic inference.
 */
export function guardFacts(selected: AdvisorFact[], pack: AdvisorFact[], question: string, requiredIds: string[] = []): Selected {
  if (!selected.length && pack.length) return { ok: false, reason: "empty" }
  const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  const asked = ` ${normalize(question)} `
  const mandatory = pack.filter((fact) => {
    if (requiredIds.includes(fact.id) || ["eligible", "not_eligible", "pending"].includes(fact.status)) return true
    // Unknown eligibility uses the same status as unknown audit facts.
    if (/^[A-Z]{3} ?\d{4}[A-Z]? for .+:/.test(fact.text)) return true
    const title = /^Requirement "([^"]+)":/.exec(fact.text)?.[1]
    if (!title) return false
    // A full title or its primary name before a parenthetical acronym is supported.
    const names = [title, title.split("(")[0]].map(normalize).filter((name) => name.length >= 4)
    return names.some((name) => asked.includes(` ${name} `))
  })
  if (mandatory.length > MAX_SELECTED) return { ok: false, reason: "mandatory_overflow" }
  const required = new Set(mandatory.map((f) => f.id))
  const rest = selected.filter((f) => !required.has(f.id)).slice(0, MAX_SELECTED - mandatory.length)
  const priority = ["not_eligible", "not_met", "at_risk", "unknown", "pending", "in_progress", "info", "eligible", "met"]
  const order = (f: AdvisorFact) => {
    const index = priority.indexOf(f.status)
    return index < 0 ? priority.indexOf("info") : index
  }
  return { ok: true, facts: [...mandatory, ...rest].sort((a, b) => order(a) - order(b)) }
}
