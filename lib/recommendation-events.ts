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
  }
}

/** One event per course, carrying the versions and position the student saw. */
export function eventBatch(list: RecommendationList, requestId: string, event: RecommendationEventName, items: Recommendation[]): RecommendationEventBatch {
  const { versions } = list
  return {
    requestId,
    scoringVersion: versions.scoring,
    surveyVersion: versions.survey,
    interestListVersion: versions.interestList,
    events: items.map((item) => ({
      courseCode: item.courseCode,
      event,
      position: item.rank,
      context: {
        listId: list.requestId,
        term: list.targetTerm,
        dataVersion: versions.data,
        engineVersion: versions.engine,
        tagVersion: versions.tags,
        eligibility: item.eligibility,
        ...(event === "shown" ? { snapshot: snapshot(list, item) } : {}),
      },
    })),
  }
}
