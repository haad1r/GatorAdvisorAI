import { TOO_BIG } from "@/lib/pdf-limit"
import { MAX_BYTES, pdfLines, PdfRejected } from "@/lib/server/pdf"
import { parseDocument, UnreadableDocument } from "@/lib/transcript"
import { fail, ok } from "@/lib/server/responses"
import { requireUser } from "@/lib/server/route"
import { getEngine } from "@/lib/server/engine"
import { checkAgainstCatalog } from "@/lib/transcript/catalog-check"

export const runtime = "nodejs"

const FORM_MARGIN = 64 * 1024

/** The request body, or "too-big" as soon as it passes `limit` bytes, without reading the rest. */
async function readCapped(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | "too-big"> {
  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array(0)
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel().catch(() => {})
        return "too-big"
      }
      chunks.push(value)
    }
  } catch {
    return new Uint8Array(0)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    all.set(c, at)
    at += c.byteLength
  }
  return all
}

const invalid = (message: string) => fail("VALIDATION_ERROR", message, { file: [message] })

/**
 * Reads a degree audit or transcript and returns what it found, for the student
 * to check. Saves nothing: they save through PUT /api/coursework. The file stays
 * in memory and neither it nor its text is stored or logged.
 */
export async function POST(request: Request) {
  const user = await requireUser()
  if ("response" in user) return user.response

  // Refuse an oversized upload before reading it (the margin covers the form's own bytes).
  if (Number(request.headers.get("content-length")) > MAX_BYTES + FORM_MARGIN) return invalid(TOO_BIG)
  // A chunked upload has no content-length, so count the bytes as they arrive and stop at the cap.
  const body = await readCapped(request, MAX_BYTES + FORM_MARGIN)
  if (body === "too-big") return invalid(TOO_BIG)
  const form = await new Response(body, { headers: { "content-type": request.headers.get("content-type") ?? "" } })
    .formData()
    .catch(() => null)
  const file = form?.get("file")
  const kind = form?.get("document")
  if (!(file instanceof File)) return invalid("Choose a PDF to upload.")
  if (kind !== "degree_audit" && kind !== "transcript") return invalid("Choose whether this is a degree audit or a transcript.")
  if (file.size > MAX_BYTES) return invalid(TOO_BIG)

  try {
    const preview = parseDocument(kind, await pdfLines(new Uint8Array(await file.arrayBuffer())))
    const { catalog } = getEngine()
    return ok(checkAgainstCatalog(preview, (id) => {
      const c = catalog.courses[id as keyof typeof catalog.courses]
      return c && { min: c.creditsMin, max: c.creditsMax }
    }))
  } catch (e) {
    if (e instanceof PdfRejected || e instanceof UnreadableDocument) return invalid(e.message)
    return fail("SERVER", "We couldn't read that file. Nothing was saved.")
  }
}
