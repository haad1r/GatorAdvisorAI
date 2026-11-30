import "server-only"

export const MAX_BYTES = 5 * 1024 * 1024
export const MAX_PAGES = 60
export const TIME_LIMIT_MS = 20_000

export class PdfRejected extends Error {}

/**
 * A PDF's text, line by line. Works only in memory: nothing is written to disk
 * or logged, and the document is destroyed before returning, even on failure.
 */
export async function pdfLines(data: Uint8Array, { timeLimitMs = TIME_LIMIT_MS } = {}): Promise<string[][]> {
  if (data.byteLength > MAX_BYTES) throw new PdfRejected("That file is too big. The limit is 5 MB.")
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
      const rows = new Map<number, { x: number; text: string }[]>()
      for (const item of items) {
        if (!("str" in item) || !item.str.trim()) continue
        const y = Math.round(item.transform[5])
        rows.set(y, [...(rows.get(y) ?? []), { x: item.transform[4], text: item.str }])
      }
      for (const y of [...rows.keys()].sort((a, b) => b - a)) out.push(rows.get(y)!.sort((a, b) => a.x - b.x).map((i) => i.text))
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
