import { afterEach, describe, expect, it, vi } from "vitest"
import artifact from "@/docs/ml/examples/model-artifact-valid.json"
import { recommendationsFixture } from "@/lib/mocks/recommendation-fixtures"
import { artifactDigest, type ModelArtifact } from "@/lib/ai/recommendations/model-artifact"
import { assignedCohort, assertCandidateSet, readModelArtifact, serveRecommendationModel } from "./recommendation-model"

const now = new Date("2027-03-02T00:00:00Z")
export function syntheticServingList() {
  const list = recommendationsFixture(new Set())
  list.requestId = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
  const c = artifact.compatible_inputs
  Object.assign(list.versions, { scoring: c.scoring_version, tags: c.tag_version, vectors: c.vector_version,
    arranged: c.arranged_version, survey: c.survey_version, interestList: c.interest_list_version,
    catalogYear: c.catalog.catalog_year, data: c.catalog.data, record: "3" })
  list.capture.featureVersion = c.feature_version
  list.capture.survey = { interests: ["programming"], course_level: "advanced" }
  list.results = list.results.map((r, i) => ({ ...r, slot: { ...r.slot, fillsRequirement: "yes" },
    capture: { ...r.capture, tags: [{ interest: "programming", source: "subject_default" }],
      features: { interest_overlap: (i + 1) / 5, fills_requirement: 1, level_match: 1 } } }))
  return list
}
const registryFor = (a = artifact) => ({ format: "model_registry_v1", models: { [a.model_version]: {
  artifact_sha256: a.artifact_sha256, report_sha256: a.evaluation.report_sha256,
  promotion_pr: a.approval.pr, experiment_id: "experiment_test_v1", approved_by: ["fanggs", "SidVal123"],
  model_review_by: "haad1r", data_gate_decision: "synthetic-test-only",
} } })
const user = (cohort: "model" | "holdback") => Array.from({ length: 100 }, (_, i) => `user_${i}`).find((id) => assignedCohort(id, "experiment_test_v1").cohort === cohort)!
const options = () => ({ configured: artifact.model_version, registry: registryFor(), read: () => artifact, now, clock: () => 0, canSign: true })
afterEach(() => vi.unstubAllEnvs())

describe("learned recommendation serving", () => {
  it("keeps the baseline off by default and never reads a model", () => {
    vi.stubEnv("RECOMMENDATIONS_MODEL", "")
    const baseline = syntheticServingList(), read = vi.fn()
    const result = serveRecommendationModel(user("model"), baseline, { read, canSign: false })
    expect(result.results).toBe(baseline.results)
    expect(result.versions).toMatchObject({ model: null, experiment: null, modelFallback: null })
    expect(read).not.toHaveBeenCalled()
  })
  it("requires signing configuration and a trusted registry approval", () => {
    expect(serveRecommendationModel(user("model"), syntheticServingList(), { ...options(), canSign: false }).versions.modelFallback).toBe("provenance_unavailable")
    expect(serveRecommendationModel(user("model"), syntheticServingList(), { ...options(), registry: { format: "model_registry_v1", models: {} } }).versions.modelFallback).toBe("unapproved")
    expect(serveRecommendationModel(user("model"), syntheticServingList(), { ...options(), configured: "../../secret" }).versions.modelFallback).toBe("unapproved")
  })
  it("assigns stable cohorts with about 20% holdback and never sends user ids in metadata", () => {
    const cohorts = Array.from({ length: 1000 }, (_, i) => assignedCohort(`user_${i}`, "experiment_test_v1"))
    expect(cohorts.filter((c) => c.cohort === "holdback").length).toBeGreaterThan(150)
    expect(cohorts.filter((c) => c.cohort === "holdback").length).toBeLessThan(250)
    expect(assignedCohort("user_20", "experiment_test_v1")).toEqual(assignedCohort("user_20", "experiment_test_v1"))
    expect(JSON.stringify(cohorts)).not.toContain("user_")
  })
  it("keeps holdback in its cohort with model null and does not load an artifact", () => {
    const read = vi.fn(), baseline = syntheticServingList()
    const result = serveRecommendationModel(user("holdback"), baseline, { ...options(), read })
    expect(result.results).toBe(baseline.results)
    expect(result.versions).toMatchObject({ model: null, experiment: { cohort: "holdback" }, modelFallback: null })
    expect(read).not.toHaveBeenCalled()
  })
  it("serves the approved permutation with server-rendered reasons and no baseline components", () => {
    const baseline = syntheticServingList(), original = structuredClone(baseline)
    const result = serveRecommendationModel(user("model"), baseline, options())
    expect(result.versions).toMatchObject({ model: artifact.model_version, experiment: { cohort: "model" }, modelFallback: null })
    expect(result.results[0].courseCode).toBe(baseline.results.at(-1)!.courseCode)
    expect(result.results.map((r) => r.rank)).toEqual([1, 2, 3])
    expect(result.results.every((r) => r.reasons.includes("Counts toward a requirement") && r.score >= 0 && r.score <= 1 && r.components === undefined)).toBe(true)
    expect(baseline).toEqual(original)
    assertCandidateSet(baseline.results.map((r) => r.courseCode), result.results.map((r) => r.courseCode))
  })
  it("keeps individually arranged courses after regular courses before display", () => {
    const list = syntheticServingList()
    list.results[0].courseCode = "CIS4905"
    list.results[0].capture.features.interest_overlap = 1
    const result = serveRecommendationModel(user("model"), list, options())
    expect(result.versions.model).toBe(artifact.model_version)
    expect(result.results.at(-1)!.courseCode).toBe("CIS4905")
    expect(result.results.at(-1)!.reasons.join(" ")).toContain("arranged individually")
  })
  it.each(["expired", "incompatible", "artifact_unavailable", "timeout", "model_error"])("falls back for %s and retains the assigned model cohort", (reason) => {
    const list = syntheticServingList(), opts = options()
    if (reason === "expired") opts.now = new Date("2027-04-01T00:00:00Z")
    if (reason === "incompatible") list.versions.tags = "tags_v999"
    if (reason === "artifact_unavailable") opts.read = () => { throw new Error("private path") }
    if (reason === "timeout") { let calls = 0; opts.clock = () => calls++ ? 51 : 0 }
    if (reason === "model_error") list.results[0].capture.features.level_match = NaN
    const result = serveRecommendationModel(user("model"), list, opts)
    expect(result.results).toBe(list.results)
    expect(result.versions).toMatchObject({ model: null, experiment: { cohort: "model" }, modelFallback: reason })
    expect(JSON.stringify(result)).not.toContain("private path")
  })
  it.each(["yes", "no", "unknown"] as const)("keeps model order with checked course facts for requirement %s", (flag) => {
    const list = syntheticServingList()
    const row = list.results[0]
    row.slot.fillsRequirement = flag
    row.capture.tags = []
    row.capture.features = { interest_overlap: 0, fills_requirement: 0, level_match: 0 }
    list.capture.survey.course_level = "no_preference"
    row.reasons = ["UNTRUSTED stale baseline claim"]
    const before = structuredClone(list)
    const result = serveRecommendationModel(user("model"), list, options())
    const fallback = result.results.find((r) => r.courseCode === row.courseCode)!
    expect(result.versions).toMatchObject({ model: artifact.model_version, modelFallback: null, experiment: { cohort: "model" } })
    expect(fallback.reasonSource).toBe("course_facts")
    expect(fallback.reasons).toEqual([
      row.eligibility === "eligible" ? "Prerequisite check passed" : "Prerequisite check depends on passing your current courses",
      ...(flag === "yes" ? ["Counts toward a requirement"] : []),
    ])
    expect(result.results.some((r) => r.reasonSource === "model")).toBe(true)
    expect(result.results.every((r) => r.components === undefined)).toBe(true)
    expect(list).toEqual(before)
    assertCandidateSet(list.results.map((r) => r.courseCode), result.results.map((r) => r.courseCode))
  })
  it("serves even an all-facts slate without inventing model reasons, including conditional and arranged courses", () => {
    const list = syntheticServingList()
    list.capture.survey = {}
    list.results.forEach((r) => { r.slot.fillsRequirement = "unknown"; r.capture.tags = [] })
    list.results[0].eligibility = "conditional"
    list.results[0].courseCode = "CIS4905"
    const result = serveRecommendationModel(user("model"), list, options())
    expect(result.versions.model).toBe(artifact.model_version)
    expect(result.results.every((r) => r.reasonSource === "course_facts")).toBe(true)
    expect(result.results.at(-1)!.reasons).toContain("Prerequisite check depends on passing your current courses")
    expect(result.results.at(-1)!.reasons.join(" ")).toContain("arranged individually")
    expect(result.results.flatMap((r) => r.reasons).join(" ")).not.toContain("Counts toward a requirement")
  })
  it("checks the committed digest and promotion PR, not just an artifact's self-declaration", () => {
    const changed = structuredClone(artifact) as ModelArtifact
    changed.approval!.pr = 1000
    changed.artifact_sha256 = artifactDigest(changed)
    changed.model_version = `model_logistic_20270301_${changed.artifact_sha256.slice(0, 12)}`
    const registry = registryFor(changed as typeof artifact)
    registry.models[changed.model_version].promotion_pr = 999
    expect(serveRecommendationModel(user("model"), syntheticServingList(), { ...options(), configured: changed.model_version, registry, read: () => changed as typeof artifact }).versions.modelFallback).toBe("unapproved")
  })
  it.each([{ after: ["a"] }, { after: ["a", "a"] }, { after: ["a", "c"] }])("rejects missing, duplicate or additional candidates: $after", ({ after }) => {
    expect(() => assertCandidateSet(["a", "b"], after)).toThrow()
  })
  it("never constructs an artifact path from a non-version name", () => {
    expect(() => readModelArtifact("../../secret")).toThrow("Invalid artifact name")
  })
})

describe("bounded deployment artifact loader", () => {
  it("reads a real deployment-layout file, rejects duplicates/size/UTF-8 and closes handles", async () => {
    const fs = await import("node:fs"), os = await import("node:os"), path = await import("node:path")
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gator-artifact-test-"))
    const dir = path.join(root, "data/recommendations/models")
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, artifact.model_version + ".json")
    try {
      fs.writeFileSync(file, JSON.stringify(artifact))
      expect(readModelArtifact(artifact.model_version, root)).toEqual(artifact)
      fs.writeFileSync(file, '{"a":1,"a":2}')
      expect(() => readModelArtifact(artifact.model_version, root)).toThrow("Duplicate JSON key")
      fs.writeFileSync(file, '"' + "a".repeat(128000) + '"')
      expect(() => readModelArtifact(artifact.model_version, root)).toThrow("Artifact size limit")
      fs.writeFileSync(file, Buffer.from([0xc3, 0x28]))
      expect(() => readModelArtifact(artifact.model_version, root)).toThrow()
      fs.unlinkSync(file)
      // Windows refuses symlinks without Developer Mode or an elevated shell (EPERM); skip just this step there. Linux CI runs it.
      let linked = true
      try { fs.symlinkSync(path.join(root, "missing-private-target"), file) } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EPERM") throw e
        linked = false
      }
      if (linked) {
        expect(() => readModelArtifact(artifact.model_version, root)).toThrow()
        fs.unlinkSync(file)
      }
      fs.mkdirSync(file)
      expect(() => readModelArtifact(artifact.model_version, root)).toThrow("Artifact must be a regular file")
    } finally { fs.rmSync(root, { recursive: true, force: true }) }
  })
})
