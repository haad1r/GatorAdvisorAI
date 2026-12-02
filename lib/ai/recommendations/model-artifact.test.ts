import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"
import fixture from "@/docs/ml/examples/model-artifact-valid.json"
import cases from "@/ml/fixtures/canonical-json-cases.json"
import { artifactDigest, canonicalJson, scoreArtifactCourse, validateArtifact, type ModelArtifact } from "./model-artifact"

const now = new Date("2027-03-02T00:00:00Z")
const expected = fixture.compatible_inputs as ModelArtifact["compatible_inputs"]
const copy = () => structuredClone(fixture) as ModelArtifact
const sign = (a: ModelArtifact) => {
  a.artifact_sha256 = artifactDigest(a)
  a.model_version = `model_logistic_${a.created_at.slice(0, 10).replaceAll("-", "")}_${a.artifact_sha256.slice(0, 12)}`
  return a
}

describe("RFC 8785 artifact contract", () => {
  it("verifies Alan's complete fixture without editing it", () => {
    expect(validateArtifact(fixture, expected, now)).toEqual({ ok: true, artifact: fixture })
    expect(artifactDigest(fixture)).toBe("e95d7e59be885e54cc316e6ea9b7573e38567773484c6aa2be92ca150c1a37f9")
  })
  it("encodes exponent, integer-valued floats and negative zero in ECMAScript form", () => {
    expect(canonicalJson([1e-7, 1e21, 1.0, -0.0])).toBe("[1e-7,1e+21,1,0]")
  })
  it("sorts UTF-16 keys recursively, including integer-like keys, without reordering arrays", () => {
    expect(canonicalJson({ "2": 2, "10": 10, nested: [{ "\ue000": 1, "😀": 2 }] }))
      .toBe('{"10":10,"2":2,"nested":[{"😀":2,"\ue000":1}]}')
  })
  it.each([NaN, Infinity, undefined, { x: undefined }, "\ud800", "\udc00"])("rejects non-I-JSON value %j", (value) => {
    expect(() => canonicalJson(value)).toThrow()
  })
  it("rejects edits to immutable identity", () => {
    const a = copy(); a.model.intercept = 2
    expect(validateArtifact(a, expected, now)).toMatchObject({ ok: false, reason: "identity" })
  })
  it.each([
    ["2027-03-01T11:59:59Z", "timestamp"], ["2027-03-31T12:00:00Z", "expired"],
  ])("checks the server clock at %s", (time, reason) => {
    expect(validateArtifact(fixture, expected, new Date(time))).toMatchObject({ ok: false, reason })
  })
  it("rejects a snapshot after training and expiry extension even when rehashed", () => {
    const a = copy(); a.training_data_snapshot_at = "2027-03-02T00:00:00Z"
    expect(validateArtifact(sign(a), expected, now)).toMatchObject({ ok: false, reason: "timestamp" })
    const b = copy(); b.expires_at = "2027-05-01T12:00:00Z"
    expect(validateArtifact(sign(b), expected, now)).toMatchObject({ ok: false, reason: "expired" })
  })
  it("rejects mismatched input versions and feature ordering", () => {
    expect(validateArtifact(fixture, { ...expected, tag_version: "tags_v999" }, now)).toMatchObject({ ok: false, reason: "incompatible" })
    const a = copy(); a.model.features.reverse()
    expect(validateArtifact(sign(a), expected, now)).toMatchObject({ ok: false, reason: "features" })
  })
  it("rejects unknown fields, invalid preprocessing, and impossible dates", () => {
    const a = copy(); Object.assign(a.reasons[0], { text: "Trust me" })
    expect(validateArtifact(a, expected, now)).toMatchObject({ ok: false, reason: "schema" })
    const b = copy(); b.model.features[0].preprocessing = { type: "standardize", mean: 0, std: 0 }
    expect(validateArtifact(sign(b), expected, now)).toMatchObject({ ok: false, reason: "schema" })
    const c = copy(); c.created_at = "2027-02-30T12:00:00Z"
    expect(validateArtifact(sign(c), expected, now)).toMatchObject({ ok: false, reason: "schema" })
  })
  it("rejects a reason paired with the wrong feature or duplicated", () => {
    const a = copy(); a.reasons[0].feature = "fills_requirement"
    expect(validateArtifact(sign(a), expected, now)).toMatchObject({ ok: false, reason: "reasons" })
    const b = copy(); b.reasons[1] = b.reasons[0]
    expect(validateArtifact(sign(b), expected, now)).toMatchObject({ ok: false, reason: "reasons" })
  })
  it("matches the documented score and returns only factually supported reason ids", () => {
    const result = scoreArtifactCourse(copy(), { interest_overlap: 0.5, fills_requirement: 1, level_match: 0 },
      { matchesInterest: true, fillsRequirement: "yes", matchesLevel: false })
    expect(result.score).toBeCloseTo(0.6456563)
    expect(result.reasons).toEqual(["matches_interest", "counts_toward_requirement"])
  })
  it.each(["no", "unknown"] as const)("does not claim requirement progress for %s, even with a positive transformed contribution", (flag) => {
    const a = copy(); a.model.features[1].preprocessing = { type: "standardize", mean: 0.8, std: 0.4 }; a.model.coefficients[1] = -1
    const result = scoreArtifactCourse(a, { interest_overlap: 0, fills_requirement: 0, level_match: 0 },
      { matchesInterest: false, fillsRequirement: flag, matchesLevel: false })
    expect(result.reasons).toEqual([])
  })
  it("rejects overflow and invalid feature values", () => {
    const a = copy(); a.model.coefficients[0] = Number.MAX_VALUE; a.model.features[0].preprocessing = { type: "standardize", mean: -10, std: 1e-300 }
    expect(() => scoreArtifactCourse(a, { interest_overlap: 1, fills_requirement: 0, level_match: 0 }, { matchesInterest: true, fillsRequirement: "no", matchesLevel: false })).toThrow()
  })
})

// Raw bytes are rejected before JSON.parse can erase duplicate names.
describe("raw artifact decoding", () => {
  it("rejects nested and escaped duplicate keys and oversized files", async () => {
    const { parseArtifactJson } = await import("./model-artifact")
    expect(() => parseArtifactJson('{"nested":[{"a":1,"\\u0061":2}]}')).toThrow("Duplicate JSON key")
    expect(() => parseArtifactJson('"' + "x".repeat(128000) + '"')).toThrow("JSON size limit")
    expect(() => parseArtifactJson('{"x":1e999}')).toThrow()
    expect(() => parseArtifactJson('{"x":"\\ud800"}')).toThrow()
    expect(parseArtifactJson('{"x":[{"a":1},{"a":2}],"a":3}')).toEqual({ x: [{ a: 1 }, { a: 2 }], a: 3 })
  })
})

const python = (() => { try { execFileSync("python3", ["--version"]); return true } catch { return false } })()

describe("shared with the Python writer (ml/model_artifact.py)", () => {
  it.each(cases.valid)("encodes $name exactly as the shared case says", ({ json, canonical, sha256 }) => {
    expect(canonicalJson(JSON.parse(json))).toBe(canonical)
    expect(createHash("sha256").update(canonical).digest("hex")).toBe(sha256)
  })
  it.each(cases.invalid)("rejects $name", ({ json }) => {
    expect(() => canonicalJson(JSON.parse(json))).toThrow()
  })
  it.skipIf(!python)("accepts an artifact the Python writer produced, with the same identity", () => {
    // Awkward numbers on purpose: each is written differently by Python's json.dumps.
    const script = `
import json, sys
sys.path.insert(0, "ml")
from model_artifact import build_artifact
a = json.load(open("docs/ml/examples/model-artifact-valid.json"))
print(json.dumps(build_artifact(created_at="2027-03-01T15:04:00Z", snapshot_at="2027-03-01T12:00:00Z",
    dataset=a["dataset"], compatible_inputs=a["compatible_inputs"],
    preprocessing=[{"type": "standardize", "mean": 1e-7, "std": 100.0}, {"type": "identity"},
                   {"type": "standardize", "mean": 0.30000000000000004, "std": 1e21}],
    coefficients=[1.0, -0.0, 12345678.9], intercept=-1.5e-7,
    min_contribution={"interest_overlap": 1e-6, "level_match": 0.1}, evaluation=a["evaluation"])))`
    const written = JSON.parse(execFileSync("python3", ["-B", "-c", script], { cwd: process.cwd(), encoding: "utf8" }))
    expect(artifactDigest(written)).toBe(written.artifact_sha256)
    expect(validateArtifact(written, expected, now)).toEqual({ ok: true, artifact: written })
  })
})
