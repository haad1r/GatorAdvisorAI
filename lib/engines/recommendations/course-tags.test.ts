import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildCourseTags, serialize, SUBJECTS, UNMAPPED } from "../../../scripts/build-course-tags"
import { parseCsv } from "../catalog/csv"
import { COURSE_TAGS, TAG_VERSION } from "./course-tags"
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

  it("claims no review: every served tag is a subject default with a valid contract", () => {
    expect(committed).not.toMatch(/reviewed_by|description_reviewed/)
    const byId = new Map(catalog.map((c) => [c.id, c]))
    for (const [id, tags] of Object.entries(COURSE_TAGS)) {
      expect(new Set(tags.map((t) => t.interest)).size).toBe(tags.length)
      for (const tag of tags) {
        const value = { course_id: byId.get(id)!.code, interest_id: tag.interest, source: tag.source, interest_list_version: "interests_v1", tag_version: TAG_VERSION }
        expect(CourseTagSchema.parse(value).source).toBe("subject_default")
      }
    }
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
