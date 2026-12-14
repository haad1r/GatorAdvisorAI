import { describe, expect, it } from "vitest"
import { programsLabel, shortProgramName } from "./programs-label"

describe("programsLabel", () => {
  it("drops tracks and degree names", () => {
    expect(shortProgramName("Geology — Geophysics | BS")).toBe("Geology")
    expect(shortProgramName("Computer Science")).toBe("Computer Science")
  })

  it("groups by kind, majors first", () => {
    expect(
      programsLabel([
        { name: "Statistics", kind: "minor" },
        { name: "Computer Science", kind: "major" },
        { name: "Mathematics — Pure", kind: "major" },
      ])
    ).toBe("Computer Science and Mathematics majors, Statistics minor")
  })
})
