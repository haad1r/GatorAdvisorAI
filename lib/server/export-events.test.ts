import { describe, expect, it } from "vitest"
import { checkSalt, toExportRow } from "../../scripts/export-events.mjs"

const row = {
  user_id: "user_2abc", course_code: "COP3530", event: "liked", scoring_version: "scoring_v1", survey_version: "survey_v1",
  interest_list_version: "interests_v1", record_version: 2, request_id: "3f1b8c2e-9a44-4d5e-8b1a-0c9f7e6d5a41", position: 1,
  created_at: "2026-11-29T00:00:00Z", context: { note: "my email is a@ufl.edu" }, email: "a@ufl.edu",
}
const salt = "a-test-salt-of-enough-length"

describe("event export", () => {
  it("carries no account id, email or context", () => {
    const text = JSON.stringify(toExportRow(row, salt))
    expect(text).not.toContain("user_2abc")
    expect(text).not.toContain("ufl.edu")
    expect(toExportRow(row, salt)).toMatchObject({ course_code: "COP3530", event: "liked", position: 1 })
  })

  it("gives one pseudonym per student per salt", () => {
    expect(toExportRow(row, salt).student).toBe(toExportRow(row, salt).student)
    expect(toExportRow(row, salt).student).not.toBe(toExportRow({ ...row, user_id: "user_2xyz" }, salt).student)
    expect(toExportRow(row, salt).student).not.toBe(toExportRow(row, `${salt}!`).student)
  })

  it("refuses to run without a real salt", () => {
    expect(() => checkSalt(undefined)).toThrow(/EXPORT_SALT/)
    expect(() => checkSalt("short")).toThrow()
  })
})
