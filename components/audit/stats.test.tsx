import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"
import { creditLines } from "./stats"

const credits = { required: 120, remaining: 76, countedInProgress: 13 }

describe("creditLines", () => {
  it("states the known numbers", () => {
    expect(creditLines({ percentComplete: 26, credits })).toEqual({
      of: "of 120 requirement credits done",
      detail: "26% · 13 more in progress · 76 still needed",
    })
  })

  it("keeps a real 0 as 0", () => {
    expect(creditLines({ percentComplete: 0, credits: { ...credits, remaining: 0 } }).detail).toBe("0% · 13 more in progress · 0 still needed")
  })

  it("says unknown, never 0, when the engine couldn't work the totals out", () => {
    const lines = creditLines({ percentComplete: null, credits: { required: null, remaining: null, countedInProgress: 0 } })
    expect(lines.of).toContain("unknown")
    expect(lines.detail).toContain("Percent complete unknown")
    expect(lines.detail).toContain("credits still needed unknown")
    expect(lines.of + lines.detail).not.toMatch(/\b0 still needed|of 0 |0%/)
  })
})

describe("ResultStatusBadge", () => {
  it("labels a milestone that isn't due yet Upcoming, not Not met", () => {
    const html = renderToStaticMarkup(<ResultStatusBadge status="upcoming" />)
    expect(html).toContain("Upcoming")
    expect(html).not.toContain("Not met")
  })
})
