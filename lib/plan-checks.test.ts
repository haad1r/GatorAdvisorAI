import { describe, expect, it } from "vitest"
import { courseProblems, termProblems } from "./plan-checks"
import type { PlanCheckItem } from "./api/types"

const item = (message: string, courseCodes: string[], term: string | null = "Spring 2027", severity: PlanCheckItem["severity"] = "error"): PlanCheckItem => ({ code: "x", severity, message, term, courseCodes })

describe("courseProblems", () => {
  const checks = [
    item("COP3530 in Spring 2027: Prerequisite not met: COT 3100 (min C).", ["COP3530"]),
    item("Spring 2027 has 17 credits, over the 15-credit cap.", []),
    item("MAC2312 in Spring 2027: Not offered in spring.", ["MAC2312"]),
    item("COP3530 might not be offered.", ["COP3530"], "Spring 2027", "warning"),
  ]

  it("keeps a course's own errors in its term, without the course and term in front", () => {
    expect(courseProblems(termProblems(checks, "Spring 2027"), "COP3530")).toEqual(["Prerequisite not met: COT 3100 (min C)."])
  })

  it("is empty for a course with nothing wrong", () => {
    expect(courseProblems(termProblems(checks, "Spring 2027"), "PHY2048")).toEqual([])
  })

  it("strips a spaced course code too", () => {
    expect(courseProblems([item("COP 3530 in Fall 2027: Over the cap.", ["COP3530"])], "COP3530")).toEqual(["Over the cap."])
  })
})
