import { beforeEach, describe, expect, it, vi } from "vitest"
import { fakeDb, has, type Query, type Result } from "@/lib/server/__tests__/fake-db"

const database = vi.hoisted(() => ({ respond: (() => ({ data: null })) as (q: Query) => Result, queries: [] as Query[] }))
vi.mock("@/lib/server/db", () => ({ db: () => fakeDb((q) => database.respond(q), database.queries).client }))

const { loadRecordInput } = await import("./record")

const profile = { program_id: "ugeng-cps_bscs", catalog_year: "2026-2027", entry_term: "Fall 2025" }
const attempt = { id: "a1", course_code: "COP3502C", grade: "A", credits: 4, term: "Fall 2025", source: "uf", institution: null, status: "completed", original_label: null }

function tables(versions: number[]) {
  let reads = 0
  return (q: Query): Result => {
    if (q.table === "profiles") return { data: profile }
    if (q.table === "coursework_records") return { data: { version: versions[Math.min(reads++, versions.length - 1)], has_florida_aa: null, language_proficiency: null } }
    if (q.table === "coursework") return { data: [attempt] }
    return { data: [] }
  }
}

beforeEach(() => {
  database.queries.length = 0
})

describe("loadRecordInput", () => {
  it("filters every query by the user", async () => {
    database.respond = tables([2, 2])
    const out = await loadRecordInput("user_a")
    expect("input" in out && out.input.attempts).toEqual([attempt])
    expect(database.queries.length).toBeGreaterThanOrEqual(6)
    for (const q of database.queries) expect(has(q, "eq", "user_id", "user_a")).toBe(true)
  })

  it("reads again when a save lands between the reads", async () => {
    database.respond = tables([2, 3, 3, 3])
    const out = await loadRecordInput("user_a")
    expect("input" in out && out.input.record?.version).toBe(3)
    expect(database.queries.filter((q) => q.table === "coursework")).toHaveLength(2)
  })

  it("treats a student who never saved courses as version 0", async () => {
    database.respond = (q) => (q.table === "profiles" ? { data: profile } : { data: q.table === "coursework_records" ? null : [] })
    const out = await loadRecordInput("user_a")
    expect("input" in out && out.input.record).toBeNull()
  })

  it("is 404 without a profile", async () => {
    database.respond = () => ({ data: null })
    const out = await loadRecordInput("user_a")
    expect("response" in out && out.response.status).toBe(404)
  })
})
