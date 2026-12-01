import { describe, expect, it } from "vitest"
import { MAX_PAGES, pdfLines } from "./pdf"
import { placedPdf, syntheticPdf } from "./__tests__/pdf-fixture"

const bytes = (text: string) => new TextEncoder().encode(text)

describe("pdfLines with the real PDF reader", () => {
  it("reads each page's lines, top to bottom", async () => {
    const lines = await pdfLines(bytes(syntheticPdf([["Degree Audit", "Course COP 3502C"], ["Page two"]])))
    expect(lines).toEqual([["Degree Audit"], ["Course COP 3502C"], ["Page two"]])
  })

  it("keeps a table row's cells together when they print a little above or below it", async () => {
    const lines = await pdfLines(bytes(placedPdf([[
      { text: "MAC 2311 - Calc 1", x: 40, y: 700 },
      { text: "4", x: 260, y: 700 },
      { text: "IP", x: 340, y: 702.4 },
      { text: "In Progress", x: 400, y: 698.4 },
      { text: "MAC 2312 - Calc 2", x: 40, y: 684 },
    ]])))
    expect(lines).toEqual([["MAC 2311 - Calc 1", "4", "IP", "In Progress"], ["MAC 2312 - Calc 2"]])
  })

  it("keeps two close lines apart when one is printed over the other", async () => {
    const lines = await pdfLines(bytes(placedPdf([[{ text: "Analytic Geometry and", x: 40, y: 700 }, { text: "Calculus 1", x: 40, y: 698 }]])))
    expect(lines).toEqual([["Analytic Geometry and"], ["Calculus 1"]])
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
