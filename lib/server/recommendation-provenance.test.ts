import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { recommendationsFixture } from "@/lib/mocks/recommendation-fixtures"
import { eventBatch } from "@/lib/recommendation-events"
import { signRecommendationList, verifyRecommendationEvents } from "./recommendation-provenance"

const secret = "synthetic-key-for-tests-only-32-bytes-long"
const now = Date.parse("2027-03-02T00:00:00Z")
const make = () => {
  const list = recommendationsFixture(new Set())
  list.requestId = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
  Object.assign(list.versions, { model: "model_logistic_20270301_ca3de5c555f4", experiment: { id: "exp1", cohort: "model" } })
  return signRecommendationList("owner", list, now)
}
beforeEach(() => vi.stubEnv("RECOMMENDATIONS_PROVENANCE_KEY", secret))
afterEach(() => vi.unstubAllEnvs())

describe("owner-bound recommendation receipts", () => {
  it("verifies impressions, context and model/cohort from the original list", () => {
    const list = make(), batch = eventBatch(list, list.requestId, "shown", list.results)
    expect(verifyRecommendationEvents("owner", batch, now)).toMatchObject({ ok: true, proof: { listId: list.requestId, model: list.versions.model, experiment: list.versions.experiment } })
  })
  it("keeps original versions on later feedback/retries even after the serving switch changes", () => {
    const list = make(), id = "7c9e6679-7425-40de-944b-e07fc1f90ae8"
    vi.stubEnv("RECOMMENDATIONS_MODEL", "off")
    const batch = eventBatch(list, id, "liked", [list.results[0]])
    expect(batch.provenance).toBe(list.provenance)
    expect(verifyRecommendationEvents("owner", batch, now + 86400000)).toMatchObject({ ok: true, proof: { model: list.versions.model, experiment: { cohort: "model" } } })
    expect(eventBatch(list, id, "liked", [list.results[0]])).toEqual(batch)
  })
  it.each(["owner", "model", "cohort", "course", "position", "features", "list", "scoring", "signature", "fallback"])("rejects changed %s", (field) => {
    const list = make(), batch = eventBatch(list, list.requestId, "shown", list.results)
    let owner = "owner"
    if (field === "owner") owner = "other-student"
    if (field === "fallback") batch.modelFallback = "timeout"
    if (field === "model") batch.modelVersion = null
    if (field === "cohort") batch.experiment!.cohort = "holdback"
    if (field === "course") batch.events[0].courseCode = "COP9999"
    if (field === "position") batch.events[0].position = 20
    if (field === "features") batch.events[0].context!.snapshot = { fabricated: true }
    if (field === "list") batch.requestId = "7c9e6679-7425-40de-944b-e07fc1f90ae8"
    if (field === "scoring") batch.scoringVersion = "scoring_v999"
    if (field === "signature") batch.provenance = batch.provenance!.slice(0, -4) + "AAAA"
    expect(verifyRecommendationEvents(owner, batch, now)).toEqual({ ok: false })
  })
  it("rejects expired and future receipts", () => {
    const list = make(), batch = eventBatch(list, list.requestId, "shown", list.results)
    expect(verifyRecommendationEvents("owner", batch, now + 91 * 86400000)).toEqual({ ok: false })
    expect(verifyRecommendationEvents("owner", batch, now - 120000)).toEqual({ ok: false })
  })
  it("supports key rotation without changing original metadata", () => {
    const list = make(), batch = eventBatch(list, list.requestId, "shown", list.results)
    vi.stubEnv("RECOMMENDATIONS_PROVENANCE_KEY", "replacement-key-for-tests-only-32-bytes-long")
    expect(verifyRecommendationEvents("owner", batch, now)).toEqual({ ok: false })
    vi.stubEnv("RECOMMENDATIONS_PROVENANCE_PREVIOUS_KEY", secret)
    expect(verifyRecommendationEvents("owner", batch, now)).toMatchObject({ ok: true })
  })
  it("requires receipts after configuration and marks prior baseline events unverified", () => {
    const list = recommendationsFixture(new Set()), batch = eventBatch(list, "7c9e6679-7425-40de-944b-e07fc1f90ae7", "liked", [list.results[0]])
    expect(verifyRecommendationEvents("owner", batch, now)).toEqual({ ok: false })
    vi.stubEnv("RECOMMENDATIONS_PROVENANCE_KEY", "")
    expect(verifyRecommendationEvents("owner", batch, now)).toEqual({ ok: true, proof: null })
    batch.modelVersion = "model_logistic_20270301_ca3de5c555f4"
    expect(verifyRecommendationEvents("owner", batch, now)).toEqual({ ok: false })
  })
  it("signs baseline and holdback as model null with distinct experiment metadata", () => {
    const list = recommendationsFixture(new Set()); list.requestId = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
    Object.assign(list.versions, { model: null, experiment: { id: "exp1", cohort: "holdback" } })
    const signed = signRecommendationList("owner", list, now)
    expect(verifyRecommendationEvents("owner", eventBatch(signed, signed.requestId, "shown", signed.results), now)).toMatchObject({ ok: true, proof: { model: null, experiment: { cohort: "holdback" } } })
  })
})
