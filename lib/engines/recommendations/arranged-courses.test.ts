import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildArrangedCourses, classify, OUTPUT, serialize } from "../../../scripts/build-arranged-courses"
import { parseCsv } from "../catalog/csv"
import { ARRANGED_COURSES, ARRANGED_VERSION } from "./arranged-courses"

const csv = readFileSync("data/catalog/courses.csv", "utf8")
const byCode = new Map(parseCsv(csv).map((row) => [row.code, row]))
const committed = readFileSync(OUTPUT, "utf8").replace(/\r\n/g, "\n")

describe("individually arranged courses", () => {
  it("committed output is what the script builds from the committed catalog", () => {
    expect(serialize(buildArrangedCourses(csv))).toBe(committed)
    expect(ARRANGED_VERSION).toBe("arranged_v1")
  })

  it("is labelled as an AI review, not a human one", () => {
    expect(JSON.parse(committed).review).toMatch(/reviewed by AI .*Not a human review/)
  })

  it("covers the courses that led lists in the demo", () => {
    expect(ARRANGED_COURSES.cis4905).toMatchObject({ kind: "independent_study" })
    expect(ARRANGED_COURSES.cis4940).toMatchObject({ kind: "internship_practicum" })
    expect(ARRANGED_COURSES.cis4949).toBeDefined()
  })

  it("leaves out scheduled classes that only sound arranged", () => {
    for (const code of ["ANS 3246L", "SUR 4940C", "ARE 4934C", "MUN 4940L", "COP 3502C", "CIS 4930"]) {
      expect(byCode.get(code), code).toBeDefined()
      expect(classify(byCode.get(code)!), code).toBeNull()
    }
  })

  it("uses a number ending only with variable credits or S/U grading", () => {
    const row = byCode.get("CIS 4905")!
    const untitled = { ...row, name: "Topics", credits_min: "3", credits_max: "3", grading: "letter" }
    expect(classify(untitled)).toBeNull()
    expect(classify({ ...untitled, credits_min: "1", credits_max: "4" })).toMatchObject({ kind: "independent_study", rule: "number + variable credits" })
    expect(classify({ ...untitled, grading: "su" })).toMatchObject({ rule: "number + S/U grading" })
  })
})
