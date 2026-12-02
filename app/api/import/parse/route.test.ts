import { beforeEach, describe, expect, it, vi } from "vitest"
import { syntheticPdf } from "@/lib/server/__tests__/pdf-fixture"
import { warmEngine } from "@/lib/server/__tests__/warm-engine"

const clerk = vi.hoisted(() => ({ userId: "user_a" as string | null }))
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: clerk.userId, sessionClaims: { email: "a@ufl.edu", email_verified: true } }) }))
// A parse never touches the database; importing it would fail this test.
vi.mock("@/lib/server/db", () => ({
  db: () => {
    throw new Error("the parse route must not use the database")
  },
}))

const { POST } = await import("./route")

// The first parse also loads the PDF reader, the other slow cold start.
warmEngine(() => upload(audit))

/** A one-page PDF printing each line, built by hand so no real document is needed. */
const pdf = (lines: string[]) => syntheticPdf([lines])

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

  it("reads a PDF into rows; a clean UF course needs no review", async () => {
    const res = await upload(audit)
    expect(res.status).toBe(200)
    const preview = await res.json()
    expect(preview.rows).toMatchObject([{ courseCode: "CHM2045", grade: "A", term: "Fall 2026", reviewStatus: "confirmed" }])
    expect(preview.rows[0].reviewNotes).toBeUndefined()
  })

  it("flags credits the catalog doesn't list and unknown courses, saying why, but not an unnamed school", async () => {
    const res = await upload(
      pdf([
        "Degree Audit",
        "The following courses were used to satisfy this requirement:",
        "Course", "CHM 2045 - General Chemistry", "Credits", "5", "Term", "Fall 2026", "Grade", "A", "Status", "Completed at UF",
        "Course", "ZZZ 9999 - Nothing", "Credits", "3", "Term", "Fall 2026", "Grade", "B", "Status", "Completed at UF",
        "Course", "ENC 1101 - Expository and Argumentative Writing", "Credits", "4", "Term", "Fall 2023", "Grade", "A", "Status", "Transfer Credit",
        "Course", "ZZZ 1000 - College Course", "Credits", "3", "Term", "Fall 2023", "Grade", "A", "Status", "Transfer Credit",
      ])
    )
    const rows = (await res.json()).rows
    expect(rows.map((r: { reviewStatus: string }) => r.reviewStatus)).toEqual(["needs-review", "needs-review", "confirmed", "needs-review"])
    expect(rows[0].reviewNotes).toEqual(["The document shows 5 credits; the catalog lists 3."])
    expect(rows[1].reviewNotes[0]).toMatch(/isn't in the current UF catalog/)
    // Transfer hours may differ from UF's equivalent, and nothing is decided by the school.
    expect(rows[2].reviewNotes).toBeUndefined()
    expect(rows[3].reviewNotes).toEqual(["UF has no course with this number; it counts toward total credits only."])
  })

  it.each([
    ["no file", null, "degree_audit", /Choose a PDF/],
    ["not a PDF", "hello", "degree_audit", /isn't a PDF/],
    ["a damaged PDF", "%PDF-1.4 broken", "degree_audit", /couldn't open/],
    ["no document type", audit, "other", /degree audit or a transcript/],
    ["the wrong document", audit, "transcript", /looks like a degree audit/],
    ["a PDF over 4 MB", `%PDF-${"x".repeat(4 * 1024 * 1024)}`, "degree_audit", /too big. The limit is 4 MB/],
  ])("explains %s", async (_name, content, kind, message) => {
    const res = await upload(content, kind)
    expect(res.status).toBe(400)
    expect((await res.json()).error.message).toMatch(message)
  })

  it("refuses a chunked upload with no content-length once it passes the limit, without buffering it all", async () => {
    const chunk = new Uint8Array(1024 * 1024)
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 64) return controller.close()
        sent++
        controller.enqueue(chunk)
      },
    })
    const res = await POST(
      new Request("http://test/api/import/parse", {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body,
        duplex: "half",
      } as RequestInit)
    )
    expect(res.status).toBe(400)
    expect((await res.json()).error.message).toMatch(/too big. The limit is 4 MB/)
    expect(sent).toBeLessThan(10)
  })
})
