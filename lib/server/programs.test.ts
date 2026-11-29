import { describe, expect, it } from "vitest"
import { programLabel, profileErrors, programName, UNDECLARED } from "@/lib/programs"
import { listPrograms } from "./programs"

const profile = {
  preferredName: "Alex",
  classStanding: "sophomore",
  major: "ugeng-cps_bscs",
  catalogYear: "2026-2027",
  entryTerm: "Fall 2025",
  expectedGraduation: "Spring 2029",
}

describe("listPrograms", () => {
  const list = listPrograms()

  it("lists the 233 catalog majors and the one catalog year with data", () => {
    expect(list.programs).toHaveLength(233)
    expect(list.catalogYears).toEqual(["2026-2027"])
  })

  it("tells the same-named majors apart by degree, college and UF Online", () => {
    const cs = list.programs.filter((p) => p.name === "Computer Science").map(programLabel)
    expect(cs).toEqual([
      "Computer Science (BSCS, Engineering)",
      "Computer Science (BS, Liberal Arts and Sciences)",
      "Computer Science (BS, Liberal Arts and Sciences, UF Online)",
    ])
    const labels = list.programs.map(programLabel)
    const repeated = labels.filter((l, i) => labels.indexOf(l) !== i)
    // A few catalog pages split one major into tracks with identical names and degrees.
    expect(repeated.length).toBeLessThan(5)
  })

  it("marks the two majors whose catalog data needs review", () => {
    expect(list.programs.filter((p) => p.status === "needs_review").map((p) => p.id).sort()).toEqual(["ugart-vas_ba", "uglas-fdu_ba"])
  })
})

describe("profileErrors", () => {
  const list = listPrograms()

  it("accepts a catalog major or undeclared", () => {
    expect(profileErrors(profile, list)).toEqual({})
    expect(profileErrors({ ...profile, major: UNDECLARED }, list)).toEqual({})
  })

  it("rejects the old placeholder ids and catalog years without data", () => {
    expect(profileErrors({ ...profile, major: "computer-science" }, list).major).toBeTruthy()
    expect(profileErrors({ ...profile, catalogYear: "2025-2026" }, list).catalogYear).toBeTruthy()
  })

  it("still checks the other fields", () => {
    expect(profileErrors({ ...profile, preferredName: " " }, list).preferredName).toBeTruthy()
  })

  it("names a major for the top bar", () => {
    expect(programName("ugeng-cps_bscs", list)).toBe("Computer Science")
    expect(programName(UNDECLARED, list)).toBe("Undeclared")
    expect(programName("computer-science", list)).toBeNull()
  })
})
