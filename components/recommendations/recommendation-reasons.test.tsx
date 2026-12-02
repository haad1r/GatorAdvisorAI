import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { RecommendationReasons } from "./recommendations-view"

it("presents course facts without claiming they explain model rank", () => {
  const html = renderToStaticMarkup(<RecommendationReasons item={{ reasonSource: "course_facts", reasons: ["Prerequisite check passed"] }} />)
  expect(html).toContain("Course facts")
  expect(html).toContain("they do not explain its model rank")
  expect(html).not.toContain("Why it")
})
it("preserves the baseline and model ranking headings", () => {
  for (const reasonSource of [undefined, "model"] as const) {
    const html = renderToStaticMarkup(<RecommendationReasons item={{ reasonSource, reasons: ["Counts toward a requirement"] }} />)
    expect(html).toContain("Why it")
    expect(html).not.toContain("Course facts")
  }
})
