import { describe, expect, it } from "vitest"
import type { AdvisorFact } from "@/lib/api/types"
import { redactAcademic } from "./facts"
import { selectFacts } from "./select"

const pack: AdvisorFact[] = [
  { id: "f1", status: "not_eligible", text: "COP 3530 for Spring 2027: Not eligible.", sources: [] },
  { id: "f2", status: "unknown", text: "MAS 3114 for Spring 2027: Unknown: the engine can't decide.", sources: [] },
  { id: "f3", status: "info", text: "Degree audit: 30 credits earned, 114 required by the program, 60 still to take.", sources: [] },
  { id: "f4", status: "not_met", text: 'Requirement "Data structures": Not met. COP 3530.', sources: [] },
]
const raw = (value: unknown) => JSON.stringify(value)

describe("selectFacts", () => {
  it("returns the engine's facts in the model's order, once each", () => {
    expect(selectFacts(raw({ cannotAnswer: false, factIds: ["f3", "f1", "f3"] }), pack)).toEqual({ ok: true, facts: [pack[2], pack[0]] })
    expect(selectFacts(raw({ cannotAnswer: true, factIds: ["f1"] }), pack)).toEqual({ ok: true, facts: [] })
  })

  // False claims a wording check let through in review. Prose can't be returned in any shape now.
  it.each([
    ["not eligible turned into yes", "f1", "You qualify for COP 3530"],
    ["an instruction to register", "f1", "Go ahead and register"],
    ["unknown turned into open", "f2", "MAS 3114 is open to you"],
    ["swapped numbers", "f3", "You have 30 earned, 60 to take"],
    ["a required total shown as earned", "f3", "You have earned 114"],
    ["not met turned into having it", "f4", "You have COP 3530"],
  ])("refuses model prose: %s", (_name, id, text) => {
    for (const reply of [
      { cannotAnswer: false, factIds: [id], answer: text },
      { cannotAnswer: false, factIds: [id], text },
      { cannotAnswer: false, answer: [{ text, factIds: [id] }] },
      { cannotAnswer: false, factIds: [text] },
      { cannotAnswer: false, factIds: [{ id, text }] },
    ])
      expect(selectFacts(raw(reply), pack).ok).toBe(false)
    expect(selectFacts(text, pack).ok).toBe(false)
  })

  it("rejects an unknown id, an empty choice and too many", () => {
    expect(selectFacts(raw({ cannotAnswer: false, factIds: ["f1", "f9"] }), pack)).toEqual({ ok: false, reason: "unknown_fact" })
    expect(selectFacts(raw({ cannotAnswer: false, factIds: [] }), pack)).toEqual({ ok: false, reason: "empty" })
    expect(selectFacts(raw({ cannotAnswer: false, factIds: Array(13).fill("f1") }), pack)).toEqual({ ok: false, reason: "schema" })
  })

  it("keeps grades and GPA values out of facts", () => {
    const text = redactAcademic("MAC 2311 completed Fall 2025 (B+). An S grade. Needs a 2.5 UF GPA; UF GPA 3.12 today. Minimum grade of C.")
    expect(text).not.toMatch(/\(B\+\)|3\.12/)
    expect(text).toContain("2.5 UF GPA")
    expect(text).toContain("Minimum grade of C")
  })
})
