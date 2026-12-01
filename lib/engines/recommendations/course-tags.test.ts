import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildCourseTags, serialize, SUBJECTS, UNMAPPED } from "../../../scripts/build-course-tags"
import { parseCsv } from "../catalog/csv"
import { build as buildReviewed, OUTPUT as REVIEWED_OUTPUT, serialize as serializeReviewed } from "../../../scripts/build-reviewed-tags"
import { COURSE_TAGS, TAG_REVIEW, TAG_VERSION } from "./course-tags"
import { prepareReviewedTag } from "./tag-review"
import { CourseTagSchema, interestIds } from "./inputs"

const csv = readFileSync("data/catalog/courses.csv", "utf8")
const catalog = parseCsv(csv)
const committed = readFileSync("data/recommendations/course-tags-v1.json", "utf8").replace(/\r\n/g, "\n")

describe("subject_default course tags", () => {
  const built = buildCourseTags(csv)

  it("committed output is what the script builds from the committed catalog", () => {
    expect(serialize(built)).toBe(committed)
    expect(JSON.parse(committed)).toEqual(built)
  })

  it("is the same whatever the row order or line endings", () => {
    const [header, ...rows] = csv.replace(/\r\n/g, "\n").trimEnd().split("\n")
    expect(catalog).toHaveLength(rows.length)
    expect(buildCourseTags(csv.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"))).toEqual(built)
    expect(buildCourseTags([header, ...rows.reverse()].join("\n")).courses).toEqual(built.courses)
  })

  it("maps every interest and accounts for every course", () => {
    expect(Object.keys(SUBJECTS).sort()).toEqual([...interestIds].sort())
    expect(Object.values(built.coverage.courses_per_interest).every((n) => n > 0)).toBe(true)
    expect(built.coverage).toMatchObject({ courses: 5022, tagged: 4940, untagged: 82, subjects: 109, mapped_subjects: 105 })
    expect(Object.keys(built.coverage.unmapped_subjects).sort()).toEqual(Object.keys(UNMAPPED).sort())
  })

  it("follows the appendix, including subjects listed under two interests", () => {
    expect(built.courses.cop3530).toEqual(["programming_software"])
    expect(built.courses.aeb3103).toEqual(["environment_agriculture", "finance_accounting"])
    expect(built.courses.fes3004).toEqual(["health_medicine"])
    expect(built.courses.idh4905).toBeUndefined()
  })

  it("stops on a department page nobody has mapped", () => {
    expect(() => buildCourseTags(csv.replace(/,accounting,/g, ",brand_new_subject,"))).toThrow(/neither mapped nor/)
  })

  it("claims no review itself, and every served tag has a valid contract", () => {
    expect(committed).not.toMatch(/reviewed_by|description_reviewed/)
    const byId = new Map(catalog.map((c) => [c.id, c]))
    for (const [id, tags] of Object.entries(COURSE_TAGS)) {
      expect(new Set(tags.map((t) => t.interest)).size).toBe(tags.length)
      for (const tag of tags) {
        const value = { course_id: byId.get(id)!.code, interest_id: tag.interest, source: tag.source, interest_list_version: "interests_v1", tag_version: TAG_VERSION,
          ...(tag.source === "description_reviewed" ? { reviewed_by: TAG_REVIEW.reviewedBy } : {}) }
        expect(CourseTagSchema.parse(value).source).toBe(tag.source)
      }
    }
  })
})

describe("description_reviewed course tags", () => {
  const reviewedText = readFileSync(REVIEWED_OUTPUT, "utf8").replace(/\r\n/g, "\n")
  const reviewed = JSON.parse(reviewedText)
  const byId = new Map(catalog.map((c) => [c.id, c]))

  it("committed output is what the script builds from the decisions", () => {
    expect(serializeReviewed(buildReviewed())).toBe(reviewedText)
  })

  it("is labelled as an AI review the #11 owner delegated, not a human review", () => {
    expect(reviewed).toMatchObject({ tag_version: TAG_VERSION, source: "description_reviewed", review_method: "ai_review_delegated" })
    expect(reviewed.reviewed_by).toMatch(/AI review/)
    expect(reviewed.review_note).toMatch(/Not a human review/)
    expect(TAG_REVIEW).toMatchObject({ method: "ai_review_delegated", baseVersion: "tags_v1" })
  })

  it("passes the review helper for every tag: same course, evidence and description as reviewed", () => {
    for (const t of reviewed.tags) {
      const course = byId.get(t.course_id)!
      const { tag } = prepareReviewedTag(
        { course_id: t.course_id, interest_id: t.interest_id, evidence: t.evidence },
        { code: course.code, description: course.description, catalogYear: course.catalog_year, sourceUrl: course.source_url },
        { decision: "accept", reviewer: reviewed.reviewed_by, reviewedAt: reviewed.reviewed_at, descriptionSha256: t.description_sha256, catalogYear: course.catalog_year, tagVersion: TAG_VERSION },
      )
      expect(tag.source).toBe("description_reviewed")
    }
  })

  it("replaces the default for the same interest, or adds the missing one", () => {
    // CAP 4621: default Programming, reviewed AI & Data added.
    expect(COURSE_TAGS.cap4621).toEqual([{ interest: "programming_software", source: "subject_default" }, { interest: "ai_data", source: "description_reviewed" }])
    // COP 3502C: the default Programming tag is now reviewed.
    expect(COURSE_TAGS.cop3502c).toEqual([{ interest: "programming_software", source: "description_reviewed" }])
    // Rejected and revised proposals: ESI 4610 gets no reviewed Programming tag; SPM 3703 gets AI & Data instead.
    expect(COURSE_TAGS.esi4610.find((t) => t.interest === "programming_software")).toBeUndefined()
    expect(COURSE_TAGS.spm3703.map((t) => t.interest)).toContain("ai_data")
    expect(COURSE_TAGS.spm3703.find((t) => t.interest === "programming_software")).toBeUndefined()
    // IDS 3750 had no default tags at all.
    expect(COURSE_TAGS.ids3750).toEqual([{ interest: "ai_data", source: "description_reviewed" }])
  })
})

describe("model-assisted tag proposals", () => {
  it("stay pending: no file claims a reviewer", () => {
    const files = readdirSync("data/recommendations").filter((f) => f.startsWith("tag-review-batch-"))
    expect(files.length).toBeGreaterThan(1)
    for (const file of files) {
      const text = readFileSync(`data/recommendations/${file}`, "utf8")
      expect(JSON.parse(text)).toMatchObject({ status: "pending_human_review", provenance: "model_assisted_proposal" })
      expect(text).not.toMatch(/reviewed_by|description_reviewed/)
    }
  })
})
