import { describe, expect, it } from "vitest"
import type { AdvisorFact } from "@/lib/api/types"
import { redactAcademic } from "./facts"
import { guardFacts, selectFacts } from "./select"
import { routeQuestion } from "./tools"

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


describe("server-enforced claim cases", () => {
  const met: AdvisorFact = { id: "met", status: "met", text: 'Requirement "Quest 1": Met.', sources: [] }
  const writing: AdvisorFact = { id: "wr", status: "unknown", text: 'Requirement "Writing (WR)": Unknown. Word count missing.', sources: [] }
  it("A7 retains negative and unknown eligibility even when the model omits them", () => {
    const result = guardFacts([met], [met, pack[0], pack[1]], "Can I take COP3530?")
    expect(result).toEqual({ ok: true, facts: [pack[0], pack[1], met] })
  })
  it("A8 rejects cannot-answer with engine evidence, but allows a genuinely empty pack", () => {
    expect(guardFacts([], [met], "Am I on track?")).toEqual({ ok: false, reason: "empty" })
    expect(guardFacts([], [], "Weather?")).toEqual({ ok: true, facts: [] })
  })
  it("A9 puts adverse and uncertain facts before met facts, with stable ties", () => {
    const risk: AdvisorFact = { ...met, id: "risk", status: "at_risk" }
    expect(guardFacts([met, writing, risk], [met, writing, risk], "What is left?"))
      .toEqual({ ok: true, facts: [risk, writing, met] })
  })
  it.each(["Is my writing requirement done?", "Is Writing (WR) done?"])("A10 includes the literally named unknown requirement: %s", (question) => {
    expect(guardFacts([met], [met, writing], question)).toEqual({ ok: true, facts: [writing, met] })
  })
  it("does not match a requirement by substring or infer synonyms", () => {
    expect(guardFacts([met], [met, writing], "Is rewriting done?")).toEqual({ ok: true, facts: [met] })
    expect(guardFacts([met], [met, writing], "Is my composition requirement done?")).toEqual({ ok: true, facts: [met] })
  })
  it("keeps mandatory facts inside the selection cap and rejects mandatory overflow", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...met, id: `m${i}` }))
    const result = guardFacts(many, [pack[0], ...many], "Can I take COP3530?")
    expect(result.ok && result.facts).toHaveLength(12)
    expect(result.ok && result.facts[0]).toEqual(pack[0])
    const required = Array.from({ length: 13 }, (_, i) => ({ ...pack[0], id: `e${i}` }))
    expect(guardFacts([met], required, "eligibility")).toEqual({ ok: false, reason: "mandatory_overflow" })
  })
  it("retrieved passage text cannot make a requirement mandatory", () => {
    const quote = { ...writing, id: "p1" }
    expect(guardFacts([met], [met], "Is my writing done?"))
      .toEqual({ ok: true, facts: [met] })
    expect(guardFacts([quote], [], "policy")).toEqual({ ok: true, facts: [quote] })
  })

  describe("A10 synonyms and acronyms", () => {
    const fact = (id: string, title: string, status: AdvisorFact["status"] = "unknown"): AdvisorFact => ({ id, status, text: `Requirement "${title}": ${status}.`, sources: [] })
    const wr = fact("wr", "Writing (WR)")
    const core = fact("core", "Required Core Coursework", "not_met")
    const genC = fact("gc", "Composition (Gen Ed C)", "not_met")
    const genH = fact("gh", "Humanities (Gen Ed H)", "met")
    const genS = fact("gs", "Social & Behavioral Sciences (Gen Ed S)", "unknown")
    const clas = fact("clas", "Foreign Language Proficiency (CLAS)", "not_met")
    const all = [met, wr, core, genC, genH, genS, clas]
    const shown = (question: string) => {
      const r = guardFacts([met], all, question)
      return r.ok ? r.facts.map((f) => f.id).sort() : r.reason
    }
    it.each([
      ["Is my WR done?", ["met", "wr"]],
      ["is my wr requirement done", ["met", "wr"]],
      ["Did I finish the Gordon Rule?", ["met", "wr"]],
      ["What about my writing requirement?", ["met", "wr"]],
      ["How is my major core going?", ["core", "met"]],
      ["Which core courses are left?", ["core", "met"]],
      ["Do I have my CLAS language done?", ["clas", "met"]],
      ["Where am I on gen ed H?", ["gh", "met"]],
    ])("shows the matching requirement fact: %s", (question, ids) => {
      expect(shown(question)).toEqual(ids)
    })
    it("a group name forces only the facts that are not met", () => {
      expect(shown("Am I done with gen eds?")).toEqual(["gc", "gs", "met"])
      expect(shown("What general education is left?")).toEqual(["gc", "gs", "met"])
    })
    it("matches a title's own words, so a made-up requirement title still works", () => {
      expect(shown("Is Foreign Language Proficiency done?")).toEqual(["clas", "met"])
    })
    it.each([
      "Am I wrong about my schedule?",
      "Is my rewriting done?",
      "I am on a wrapped plan",
      "Is my composition requirement done?",
      "What is my core strength?",
      "Tell me about the Gordon rules of grammar",
      "Do I have a CT scan?",
      "What about gen education?",
      "Where am I on gen ed X?",
      "Is it my class or a clash?",
      "Am I done?",
    ])("does not match by substring, lookalike or a different idea: %s", (question) => {
      const got = shown(question)
      expect(got).not.toContain("wr")
      expect(got).not.toContain("clas")
      expect(got).not.toContain("gs")
    })
    it("a single-letter code or a partial phrase does not name a requirement", () => {
      expect(shown("I got an H in class")).toEqual(["met"])
      expect(shown("Is my core strength fine?")).toEqual(["met"])
    })
    it("never changes a status: a forced unknown stays unknown, text untouched", () => {
      const r = guardFacts([met], [met, wr], "Is my WR done?")
      expect(r).toEqual({ ok: true, facts: [wr, met] })
      expect(r.ok && r.facts[0].status).toBe("unknown")
    })
    it("shows Critical Tracking facts for capital CT, not lower-case ct", () => {
      const next: AdvisorFact = { id: "t1", status: "met", text: "Next Critical Tracking deadline, semester 3, due by Spring 2027: x. Status: Met.", sources: [] }
      const late: AdvisorFact = { id: "t2", status: "at_risk", text: "Critical Tracking, semester 4, due by Fall 2027: y. Status: At risk.", sources: [] }
      const fine: AdvisorFact = { id: "t3", status: "met", text: "Critical Tracking, semester 5, due by Fall 2028: z. Status: Met.", sources: [] }
      const pool = [met, next, late, fine]
      expect(guardFacts([met], pool, "How is my CT?")).toEqual({ ok: true, facts: [late, next, met] })
      expect(guardFacts([met], pool, "Am I behind on Critical Tracking?")).toMatchObject({ ok: true, facts: [late, next, met] })
      expect(guardFacts([met], pool, "what is ct")).toEqual({ ok: true, facts: [met] })
    })
    it("routes a capital CT question to Critical Tracking when no model chose tools", () => {
      expect(routeQuestion("Where am I on CT?")).toEqual([{ name: "get_critical_tracking" }])
      expect(routeQuestion("a ct scan")).toEqual([])
    })
  })
})
