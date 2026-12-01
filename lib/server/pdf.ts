import "server-only"
import { MAX_BYTES, TOO_BIG } from "@/lib/pdf-limit"

export { MAX_BYTES }
export const MAX_PAGES = 60
export const TIME_LIMIT_MS = 20_000
/** Points apart that still read as one printed line. */
const SAME_LINE = 3

export class PdfRejected extends Error {}

/**
 * A PDF's text, line by line. Works only in memory: nothing is written to disk
 * or logged, and the document is destroyed before returning, even on failure.
 */
export async function pdfLines(data: Uint8Array, { timeLimitMs = TIME_LIMIT_MS } = {}): Promise<string[][]> {
  if (data.byteLength > MAX_BYTES) throw new PdfRejected(TOO_BIG)
  if (new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") throw new PdfRejected("That file isn't a PDF.")

  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const task = getDocument({ data, verbosity: VerbosityLevel.ERRORS })
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PdfRejected("That PDF took too long to read.")), timeLimitMs)
  })

  async function read() {
    const doc = await task.promise
    if (doc.numPages > MAX_PAGES) throw new PdfRejected(`That PDF has too many pages. The limit is ${MAX_PAGES}.`)
    const out: string[][] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent()
      const pieces = items
        .filter((i) => "str" in i && i.str.trim())
        .map((i) => ("str" in i ? { x: i.transform[4], y: i.transform[5], w: i.width, text: i.str } : null)!)
        .sort((a, b) => b.y - a.y)
      // Cells of one table row can sit a few points apart; stacked lines overlap across, so they stay apart.
      const rows: (typeof pieces)[] = []
      for (const p of pieces) {
        const row = rows.find((r) => r.some((c) => c.y - p.y <= SAME_LINE) && !r.some((c) => c.x < p.x + p.w - 0.5 && p.x < c.x + c.w - 0.5))
        if (row) row.push(p)
        else rows.push([p])
      }
      for (const r of rows) out.push(r.sort((a, b) => a.x - b.x).map((c) => c.text))
    }
    return out
  }

  try {
    return await Promise.race([read(), timeout])
  } catch (e) {
    if (e instanceof PdfRejected) throw e
    throw new PdfRejected("We couldn't open that PDF. It may be damaged or password protected.")
  } finally {
    clearTimeout(timer)
    await task.destroy().catch(() => {})
  }
}
