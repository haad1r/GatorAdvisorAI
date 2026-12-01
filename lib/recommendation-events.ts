import type { Recommendation, RecommendationEventBatch, RecommendationEventName, RecommendationList } from "@/lib/api/types"

/**
 * What the ranker was given for this course, for offline evaluation. Only
 * closed-vocabulary values; scripts/export-events.mjs checks them again.
 */
function snapshot(list: RecommendationList, item: Recommendation) {
  return {
    v: "snapshot_v1",
    survey: list.capture.survey,
    candidates: list.capture.candidates,
    featureVersion: list.capture.featureVersion,
    level: item.capture.level,
    tags: item.capture.tags.map((t) => [t.interest, t.source]),
    fillsRequirement: item.slot.fillsRequirement,
    fillsMajorSlot: item.slot.fillsMajorSlot,
    features: item.capture.features,
    // Only for lists matched by a model, so the scorer's inputs can be replayed.
    ...(list.versions.vectors
      ? { similarity: item.capture.similarity ? [item.capture.similarity.interest, item.capture.similarity.value] : null }
      : {}),
  }
}

/** One event per course, carrying the versions and position the student saw. */
/** Shared deterministic contexts are signed on the server and checked on POST. */
export function recommendationEventContext(list: RecommendationList, item: Recommendation, shown: boolean) {
  const versions = list.versions
  return {
    listId: list.requestId, term: list.targetTerm, dataVersion: versions.data,
    engineVersion: versions.engine, tagVersion: versions.tags,
    ...(versions.vectors ? { vectorVersion: versions.vectors } : {}),
    eligibility: item.eligibility,
    ...(shown ? { snapshot: snapshot(list, item) } : {}),
  }
}

export function eventBatch(list: RecommendationList, requestId: string, event: RecommendationEventName, items: Recommendation[]): RecommendationEventBatch {
  const { versions } = list
  return {
    requestId,
    scoringVersion: versions.scoring,
    ...(list.provenance ? { provenance: list.provenance } : {}),
    ...(versions.modelFallback !== undefined ? { modelFallback: versions.modelFallback } : {}),
    ...(versions.model !== undefined ? { modelVersion: versions.model } : {}),
    ...(versions.experiment !== undefined ? { experiment: versions.experiment } : {}),
    surveyVersion: versions.survey,
    interestListVersion: versions.interestList,
    events: items.map((item) => ({
      courseCode: item.courseCode,
      event,
      position: item.rank,
      context: recommendationEventContext(list, item, event === "shown"),
    })),
  }
}
