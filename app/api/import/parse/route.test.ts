import { beforeEach, describe, expect, it, vi } from "vitest"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId }) }))
// A parse never touches the database; importing it would fail this test.
vi.mock("@/lib/server/db", () => ({
  db: () => {
    throw new Error("the parse route must not use the database")
  },
}))

const { POST } = await import("./route")

/** A one-page PDF printing each line, built by hand so no real document is needed. */
function pdf(lines: string[]) {
  const text = lines.map((l, i) => `BT /F1 10 Tf 40 ${760 - i * 14} Td (${l.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n")
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]
  let out = "%PDF-1.4\n"
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return out
}

function upload(content: string | null, kind = "degree_audit") {
  const form = new FormData()
  if (content !== null) form.set("file", new File([content], "audit.pdf", { type: "application/pdf" }))
  form.set("document", kind)
  return POST(new Request("http://test/api/import/parse", { method: "POST", body: form }))
}

const audit = pdf([
  "Degree Audit",
  "The following courses were used to satisfy this requirement:",
  "Course", "CHM 2045 - General Chemistry", "Credits", "3", "Term", "Fall 2026", "Grade", "A", "Status", "Completed at UF",
])

beforeEach(() => {
  clerk.userId = "user_a"
})

describe("POST /api/import/parse", () => {
  it("is 401 signed out", async () => {
    clerk.userId = null
    expect((await upload(audit)).status).toBe(401)
  })

  it("reads a PDF into rows to review", async () => {
    const res = await upload(audit)
    expect(res.status).toBe(200)
    const preview = await res.json()
    expect(preview.rows).toMatchObject([{ courseCode: "CHM2045", grade: "A", term: "Fall 2026", reviewStatus: "needs-review" }])
  })

  it.each([
    ["no file", null, "degree_audit", /Choose a PDF/],
    ["not a PDF", "hello", "degree_audit", /isn't a PDF/],
    ["a damaged PDF", "%PDF-1.4 broken", "degree_audit", /couldn't open/],
    ["no document type", audit, "other", /degree audit or a transcript/],
    ["the wrong document", audit, "transcript", /looks like a degree audit/],
    ["a PDF over 5 MB", `%PDF-${"x".repeat(5 * 1024 * 1024)}`, "degree_audit", /too big/],
  ])("explains %s", async (_name, content, kind, message) => {
    const res = await upload(content, kind)
    expect(res.status).toBe(400)
    expect((await res.json()).error.message).toMatch(message)
  })
})
