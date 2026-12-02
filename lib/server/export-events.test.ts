import { describe, expect, it } from "vitest"
import { checkSalt, INTERESTS, MODEL_FALLBACKS, toExportRow } from "../../scripts/export-events.mjs"
import { MODEL_FALLBACKS as SERVER_FALLBACKS } from "./recommendation-model"
import { interestIds } from "@/lib/engines/recommendations/inputs"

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

  const listId = "3f1b8c2e-9a44-4d5e-8b1a-0c9f7e6d5a41"
  const context = {
    listId, tagVersion: "tags_v1", eligibility: "conditional",
    snapshot: {
      v: "snapshot_v1", survey: { interests: ["ai_data"], course_level: "intro" }, candidates: 40, featureVersion: "features_v1",
      level: "intro", tags: [["ai_data", "subject_default"]], fillsRequirement: "unknown", fillsMajorSlot: "no",
      features: { interest_overlap: 1, fills_requirement: 0, level_match: 1 },
    },
  }
  const shown = (change: object = {}) => toExportRow({ ...row, event: "shown", context: { ...context, ...change } }, salt)

  it("carries the list id, and the ranker snapshot on shown rows only", () => {
    expect(shown()).toMatchObject({ list_id: listId, snapshot: { eligibility: "eligible_pending", tag_version: "tags_v1", survey: { interests: ["ai_data"] } } })
    expect(toExportRow({ ...row, context }, salt)).toMatchObject({ list_id: listId, snapshot: null })
  })

  it("drops a snapshot or list id holding anything outside the vocabularies", () => {
    const s = context.snapshot
    for (const change of [
      { survey: { interests: ["my name is Sam"] } }, { survey: { note: "a@ufl.edu" } }, { survey: { course_level: "x@ufl.edu" } },
      { tags: [["ai_data", "a@ufl.edu"]] }, { level: "x" }, { featureVersion: "a@ufl.edu" }, { features: { ...s.features, level_match: "1" } },
    ]) expect(shown({ snapshot: { ...s, ...change } }).snapshot).toBeNull()
    expect(shown({ tagVersion: "a@ufl.edu" }).snapshot).toBeNull()
    expect(shown({ listId: "a@ufl.edu" }).list_id).toBeNull()
    const extra = shown({ snapshot: { ...s, email: "a@ufl.edu", features: { ...s.features, email: "a@ufl.edu" } } })
    expect(JSON.stringify(extra)).not.toContain("ufl.edu")
  })

  it("names the export format on every row", () => {
    expect(toExportRow(row, salt).export_schema_version).toBe("events_export_v2")
  })

  describe("serving provenance (docs/ml/model-serving.md)", () => {
    const signed = {
      model_version: "model_logistic_20270301_e95d7e59be88", model_fallback: null, experiment_id: "exp_2027_03",
      cohort: "model", list_id: listId, provenance_verified: true,
    }

    it("exports who served the list, its cohort and whether the receipt was verified", () => {
      expect(toExportRow({ ...row, ...signed, context: {} }, salt)).toMatchObject(signed)
      expect(toExportRow({ ...row, ...signed, model_version: null, model_fallback: "expired" }, salt))
        .toMatchObject({ model_version: null, model_fallback: "expired", cohort: "model" })
    })

    it("marks legacy rows unverified with no model or cohort, keeping the context's list id", () => {
      expect(toExportRow({ ...row, context: { listId } }, salt)).toMatchObject({
        model_version: null, model_fallback: null, experiment_id: null, cohort: null, list_id: listId, provenance_verified: false,
      })
      expect(toExportRow({ ...row, provenance_verified: "true" }, salt).provenance_verified).toBe(false)
    })

    it("never exports free text or a receipt in the provenance fields", () => {
      const out = toExportRow({
        ...row, model_version: "a@ufl.edu", model_fallback: "Error: a@ufl.edu", experiment_id: "a@ufl.edu", cohort: "x",
        provenance: "receipt.signature", context: { listId, provenance: "receipt.signature" },
      }, salt)
      expect(out).toMatchObject({ model_version: "unrecognized", model_fallback: "unrecognized", experiment_id: "unrecognized", cohort: "unrecognized" })
      expect(JSON.stringify(out)).not.toMatch(/ufl\.edu|receipt|signature/)
    })

    it("knows the same fallback reasons as the server", () => {
      expect(MODEL_FALLBACKS).toEqual([...SERVER_FALLBACKS])
    })
  })

  it("knows the same interests as the app", () => {
    expect(INTERESTS).toEqual([...interestIds])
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
