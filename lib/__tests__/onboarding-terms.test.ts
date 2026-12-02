import { describe, expect, it } from "vitest"
import { entryTermOptions, gradTermOptions, validateProfile, withCurrent } from "../onboarding"

const values = (o: { value: string }[]) => o.map((x) => x.value)

describe("term options", () => {
  it("offers first terms from Fall eight years back through next Fall, newest first", () => {
    const terms = values(entryTermOptions("2026-11-30"))
    expect(terms.slice(0, 4)).toEqual(["Fall 2027", "Summer 2027", "Spring 2027", "Fall 2026"])
    expect(terms.at(-1)).toBe("Fall 2018")
    expect(terms).toContain("Summer 2025")
  })

  it("offers graduation from this term through eight years ahead", () => {
    const terms = values(gradTermOptions("2026-11-30"))
    expect(terms[0]).toBe("Fall 2026")
    expect(terms.at(-1)).toBe("Fall 2034")
    expect(terms).toHaveLength(25)
  })

  it("moves with the calendar", () => {
    expect(values(entryTermOptions("2027-01-15"))[0]).toBe("Fall 2027")
    expect(values(entryTermOptions("2027-06-01"))[0]).toBe("Fall 2027")
    expect(values(entryTermOptions("2027-09-01"))[0]).toBe("Fall 2028")
    expect(values(gradTermOptions("2027-06-01"))[0]).toBe("Summer 2027")
  })

  it("keeps a saved value that's outside the list selectable", () => {
    expect(values(withCurrent(entryTermOptions("2026-11-30"), "Fall 2012"))[0]).toBe("Fall 2012")
    expect(withCurrent(entryTermOptions("2026-11-30"), "Fall 2025")).toHaveLength(entryTermOptions("2026-11-30").length)
  })
})

describe("term validation", () => {
  const check = (entryTerm: string, expectedGraduation: string) => validateProfile({ preferredName: "A", classStanding: "junior", major: "undeclared", catalogYear: "2026-2027", entryTerm, expectedGraduation }, ["entryTerm", "expectedGraduation"])

  it("accepts any real term in range, including one older than the list", () => {
    expect(check("Fall 2025", "Spring 2029")).toEqual({})
    expect(check("Fall 2012", "Spring 2029")).toEqual({})
    expect(check("Fall 2027", "Spring 2031")).toEqual({}) // admitted, starts next fall
  })

  it("refuses made-up or far-off terms, and graduation before the first term", () => {
    expect(check("Autumn 2025", "Spring 2029").entryTerm).toBeDefined()
    expect(check("Fall 2099", "Spring 2029").entryTerm).toBeDefined()
    expect(check("Fall 2028", "Spring 2032").entryTerm).toBeDefined()
    expect(check("Fall 2025", "Fall 2099").expectedGraduation).toBeDefined()
    expect(check("Fall 2026", "Spring 2026").expectedGraduation).toEqual(["Graduation has to come after your first term."])
  })
})
