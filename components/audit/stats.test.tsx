import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"

describe("ResultStatusBadge", () => {
  it("labels a milestone that isn't due yet Upcoming, not Not met", () => {
    const html = renderToStaticMarkup(<ResultStatusBadge status="upcoming" />)
    expect(html).toContain("Upcoming")
    expect(html).not.toContain("Not met")
  })
})
