import type { Recommendation, RecommendationEventBatch, RecommendationEventName, RecommendationList } from "@/lib/api/types"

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
      },
    })),
  }
}
