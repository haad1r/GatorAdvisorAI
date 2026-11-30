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
