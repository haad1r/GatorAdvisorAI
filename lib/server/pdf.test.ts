import { describe, expect, it } from "vitest"
import { MAX_PAGES, pdfLines } from "./pdf"
import { syntheticPdf } from "./__tests__/pdf-fixture"

const bytes = (text: string) => new TextEncoder().encode(text)

describe("pdfLines with the real PDF reader", () => {
  it("reads each page's lines, top to bottom", async () => {
    const lines = await pdfLines(bytes(syntheticPdf([["Degree Audit", "Course COP 3502C"], ["Page two"]])))
    expect(lines).toEqual([["Degree Audit"], ["Course COP 3502C"], ["Page two"]])
  })

  it(`refuses more than ${MAX_PAGES} pages`, async () => {
    const many = syntheticPdf(Array.from({ length: MAX_PAGES + 1 }, (_, i) => [`Page ${i + 1}`]))
    await expect(pdfLines(bytes(many))).rejects.toThrow(`too many pages. The limit is ${MAX_PAGES}`)
  })

  it(`accepts exactly ${MAX_PAGES} pages`, async () => {
    const lines = await pdfLines(bytes(syntheticPdf(Array.from({ length: MAX_PAGES }, (_, i) => [`Page ${i + 1}`]))))
    expect(lines).toHaveLength(MAX_PAGES)
  })
})
