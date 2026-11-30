import { describe, expect, it } from "vitest"
import type { AdvisorFact } from "@/lib/api/types"
import { redactAcademic } from "./facts"
import { validateAnswer } from "./validate"

const pack: AdvisorFact[] = [
  { id: "f1", status: "not_met", text: 'Requirement "Calculus": Not met. Credits: 0 of 4. Options still open: MAC 2311.', sources: [] },
  { id: "f2", status: "met", text: 'Completed courses counted toward "Writing": ENC1101.', sources: [] },
  { id: "f3", status: "unknown", text: "Unknown: whether MAC 2312 meets the minimum grade rule.", sources: [] },
  { id: "f4", status: "pending", text: "COP 3530 for Spring 2027: Pending: possible only if your current courses are passed.", sources: [] },
]

const answer = (text: string, factIds = ["f1"], status = "not_met") => JSON.stringify({ cannotAnswer: false, answer: [{ text, factIds, status }] })
const verdict = (raw: string) => {
  const v = validateAnswer(raw, pack)
  return v.ok ? "ok" : v.reason
}

describe("validateAnswer", () => {
  it("accepts wording the cited facts support", () => {
    expect(verdict(answer("Your Calculus requirement is not met yet: 0 of 4 credits. MAC2311 is still open."))).toBe("ok")
    expect(verdict(answer("ENC 1101 is completed and counts toward Writing.", ["f2"], "met"))).toBe("ok")
    expect(verdict(answer("COP 3530 in Spring 2027 is pending, if you pass your current courses.", ["f4"], "pending"))).toBe("ok")
  })

  it.each([
    ["a wrong status word", answer("Your Calculus requirement is met."), "status_word"],
    ["a wrong declared status", answer("Calculus is fine.", ["f1"], "met"), "status_mismatch"],
    ["mixed statuses in one item", answer("Calculus and Writing.", ["f1", "f2"]), "status_mismatch"],
    ["an invented fact id", answer("Calculus.", ["f9"]), "unknown_fact"],
    ["a wrong number", answer("Calculus is not met: 3 of 4 credits."), "number"],
    ["a number written as a word", answer("Calculus is not met: you have three credits."), "number"],
    ["an invented course", answer("Take PHY 2048 for Calculus."), "course"],
    ["an invented term", answer("Calculus is still open for Fall."), "term"],
    ["a negated need", answer("You don't need MAC 2311."), "negation"],
    ["unknown rounded up to yes", answer("MAC 2312 is satisfied.", ["f3"], "unknown"), "status_word"],
    ["pending rounded up to eligible", answer("You are eligible for COP 3530.", ["f4"], "pending"), "status_word"],
    ["a policy claim", answer("You can petition to waive Calculus."), "unsupported_claim"],
    ["an overreach", answer("This is all that is still open."), "unsupported_claim"],
    ["a link", answer("See https://evil.example for Calculus."), "format"],
    ["look-alike characters", answer("Calculus is mеt."), "format"],
  ])("rejects %s", (_name, raw, reason) => {
    expect(verdict(raw)).toBe(reason)
  })

  it("rejects non-JSON, extra fields, an uncited item and an empty answer", () => {
    expect(verdict("You're all set!")).toBe("not_json")
    expect(verdict(JSON.stringify({ cannotAnswer: false, answer: [], extra: 1 }))).toBe("schema")
    expect(verdict(answer("Calculus.", []))).toBe("schema")
    expect(verdict(JSON.stringify({ cannotAnswer: false, answer: [] }))).toBe("empty")
  })

  it("treats 'cannot answer' as unknown and drops the model's words", () => {
    expect(validateAnswer(JSON.stringify({ cannotAnswer: true, answer: [] }), pack)).toEqual({ ok: true, unknown: true })
  })

  it("keeps grades and GPA values out of facts", () => {
    const text = redactAcademic("MAC 2311 completed Fall 2025 (B+). An S grade. Needs a 2.5 UF GPA; UF GPA 3.12 today. Minimum grade of C.")
    expect(text).not.toMatch(/\(B\+\)|3\.12/)
    expect(text).toContain("2.5 UF GPA")
    expect(text).toContain("Minimum grade of C")
  })
})
