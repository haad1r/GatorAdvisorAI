import { describe, expect, it } from "vitest"
import type { AdvisorQuote } from "@/lib/api/types"
import { yearNote } from "@/components/advisor/advisor-chat"
import { yearCheck } from "./run"

const quote = (over: Partial<AdvisorQuote>): AdvisorQuote => ({ label: "p", url: "https://catalog.ufl.edu/x", fetchedAt: "2026-11-30T00:00:00Z", text: "t", ...over })

describe("quote catalog year", () => {
  it("compares the passage's year with the student's, and never calls an unclear case the same", () => {
    expect(yearCheck("2026-2027", "2026-2027")).toBe("same")
    expect(yearCheck("2026-2027", "2022-2023")).toBe("differs")
    expect(yearCheck("", "2026-2027")).toBe("unknown")
    expect(yearCheck("2026-2027", "")).toBe("unknown")
    expect(yearCheck("2026-2027", undefined)).toBe("unknown")
    expect(yearCheck("", "")).toBe("unknown")
  })
  it("words each case, and says nothing extra when the years match", () => {
    expect(yearNote(quote({ yearCheck: "same", catalogYear: "2026-2027" }), "2026-2027")).toBeNull()
    expect(yearNote(quote({ yearCheck: "differs", catalogYear: "2026-2027" }), "2022-2023")).toMatch(/2026-2027 catalog.*\(2022-2023\).*may differ/)
    expect(yearNote(quote({ yearCheck: "unknown" }), "2022-2023")).toMatch(/doesn't say which catalog year.*\(2022-2023\)/)
    expect(yearNote(quote({ yearCheck: "unknown" }), undefined)).not.toContain("()")
    // A message saved before the check existed is never shown as matching.
    expect(yearNote(quote({}), "2022-2023")).toMatch(/may predate or differ/)
  })
})
