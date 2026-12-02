import "server-only"
import { searchCourses } from "@/lib/server/courses"
import { recommendationsResponse } from "@/lib/server/recommendations"
import { listSchedules, openTerms } from "@/lib/server/schedules"
import { getEngine } from "@/lib/server/engine"
import { INTEREST_IDS, interestLabel } from "@/lib/survey"
import type { Draft } from "./facts"

export type ExtraToolCall = { name: "search_courses"; query: string } | { name: "get_schedules" | "get_recommendations" }
type Result = { facts: Draft[]; recordVersion: number | null }
const unknown = (text: string): Result => ({ facts: [{ status: "unknown", text }], recordVersion: null })
const readable = (text: string) => INTEREST_IDS.reduce((s, id) => s.replaceAll(id, interestLabel(id)), text)

/** Reuse the same service results as the screens; never call a write path. */
export async function extraTool(userId: string, call: ExtraToolCall): Promise<Result> {
  if (call.name === "search_courses") {
    const list = await searchCourses(new URLSearchParams({ q: call.query, page: "1" }))
    if (!list.results.length) return unknown("No catalog course code or title matched that search.")
    return {
      recordVersion: null,
      facts: [
        { status: "info", text: `Course search: showing at most 5 of ${list.total} matches. A catalog match is not student eligibility, a seat or registration approval.` },
        ...list.results.slice(0, 5).map((course): Draft => ({
          status: "info",
          text: `${course.code}: ${course.name}. Credits: ${course.credits ? `${course.credits.min}–${course.credits.max}` : "not listed"}. ${course.offeredNextTerm ? "Listed" : "Not listed"} in the upcoming ${list.term.name} offering data; check the course page for details. Student eligibility and seats have not been checked.`,
          sources: source(course.id),
        })),
      ],
    }
  }
  if (call.name === "get_recommendations") {
    const result = await recommendationsResponse(userId)
    if ("response" in result) return unknown("Unknown: current recommendations could not be loaded. No saved preferences were changed.")
    const list = result.data
    const version = Number(list.versions.record)
    if (!Number.isSafeInteger(version) || version < 0) return unknown("Unknown: the recommendation evidence version could not be confirmed.")
    return {
      recordVersion: version,
      facts: [
        { status: "info", text: `Recommendations for ${list.targetTerm}; scoring ${list.versions.scoring}, survey ${list.versions.survey ?? "none"}, interests ${list.versions.interestList ?? "none"}. Showing at most 5 of ${list.results.length} results. ${list.versions.model ? "A learned model reorders this list; its logistic scores are not calibrated confidence." : "Baseline ranking scores are not probabilities."} Neither score grants registration approval. This read does not log recommendation-card impressions.` },
        ...(!list.results.length ? [{ status: "unknown" as const, text: "No eligible recommendation candidates were returned for this request." }] : []),
        ...(list.lowerInterestIgnored ? [{ status: "info" as const, text: "Lower-interest answers did not affect this list because no candidate has a reviewed tag for those topics." }] : []),
        ...list.caveats.slice(0, 3).map((text): Draft => ({ status: "unknown", text })),
        ...list.results.slice(0, 5).map((row): Draft => ({
          status: "info",
          text: `Rank ${row.rank}: ${row.courseCode} — ${row.title}. Score ${row.score}; adjusted score ${row.adjustedScore}. ${row.eligibility === "conditional" ? "Conditional eligibility: only if current courses are passed" : "Eligible for the target term"}. Offering: ${row.offering.status}; ${row.offering.message}. Not a seat or registration approval. Fills a requirement: ${row.slot.fillsRequirement}; major slot: ${row.slot.fillsMajorSlot}. ${row.components ? `Weighted contributions before normalization: ${JSON.stringify(row.components)}; diversity deduction ${row.diversityPenalty ?? "unknown"}.` : ""} ${row.reasonSource === "course_facts" ? "Course facts (do not explain the model rank)" : "Ranking reasons"}: ${row.reasons.map(readable).join("; ") || "No preference-specific reason"}. ${row.evidence.notes.join(" ")}`,
          sources: source(row.courseCode),
        })),
      ],
    }
  }
  const terms = await openTerms()
  const term = [...terms].sort((a, b) => b.code.localeCompare(a.code))[0]
  if (!term) return unknown("Unknown: no open schedule term is available.")
  const list = await listSchedules(userId, term, terms)
  return {
    recordVersion: null,
    facts: [
      { status: "info", text: `Saved schedules for ${list.term.name}: ${list.schedules.length}. Showing at most 3. This is a saved-schedule read, not schedule generation, a conflict check, seat availability or registration approval. Open Schedule for a registration check.` },
      ...list.schedules.slice(0, 3).flatMap((schedule, index): Draft[] => [
        { status: "info", text: `Saved schedule ${index + 1}${schedule.isPrimary ? " (primary)" : ""}, version ${schedule.version}: ${schedule.sections.length} classes, ${schedule.blocks.length} blocked times.` },
        ...schedule.sections.slice(0, 8).map((section): Draft => ({
          status: "info",
          text: `${section.courseCode}, section ${section.section || "not listed"}. ${section.meetings.length ? section.meetings.map((m) => `${m.kind}: ${m.day ?? m.examDate ?? "day unknown"} ${m.start ?? "start unknown"}–${m.end ?? "end unknown"}`).join("; ") : "Meeting times are unknown"}.`,
        })),
        ...(schedule.sections.length > 8 ? [{ status: "info" as const, text: "Additional saved classes are on the Schedule page." }] : []),
      ]),
    ],
  }
}

function source(code: string) {
  const course = getEngine().catalog.courses[code.replace(/\s/g, "").toLowerCase()]
  return course?.source.url ? [{ label: "UF Catalog course", url: course.source.url, fetchedAt: course.source.fetchedAt ?? "" }] : []
}
