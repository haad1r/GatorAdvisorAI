import { describe, expect, it } from "vitest"
import { calendarFacts } from "@/lib/ai/advisor/facts"
import { termName } from "./audit-view"
import { keyDates, readTermDates, termInSession, ufDay } from "./term-dates"

const dates = readTermDates(`${process.cwd()}/data`)
const source = { label: "UF dates and deadlines", url: "https://catalog.ufl.edu/UGRD/dates-deadlines/", fetchedAt: "" }

describe("UF's dates on file", () => {
  it("are read from data/calendar", () => {
    expect(dates.find((d) => d.term === "Spring 2027" && d.kind === "classes")).toMatchObject({ starts: "2027-01-11", ends: "2027-04-21" })
  })

  it("use the day in Gainesville", () => {
    expect(ufDay(new Date("2027-01-11T03:00:00Z"))).toBe("2027-01-10")
    expect(termInSession(new Date("2027-01-11T03:00:00Z"), dates)).toEqual({ season: "fall", year: 2026 })
    expect(termInSession(new Date("2027-01-11T15:00:00Z"), dates)).toEqual({ season: "spring", year: 2027 })
  })
})

describe("key dates for the advisor", () => {
  const now = new Date("2027-01-05T15:00:00Z")
  const found = keyDates(now, dates)

  it("cover this term and the next", () => {
    expect(termName(found.current)).toBe("Fall 2026")
    expect(new Set(found.dates.map((d) => d.term))).toEqual(new Set(["Fall 2026", "Spring 2027"]))
  })

  it("read as short facts, the coming ones marked upcoming", () => {
    const facts = calendarFacts({ ...found, current: termName(found.current) }, source)
    expect(facts[0].text).toBe("The current term is Fall 2026, by UF's academic calendar.")
    const dropAdd = facts.find((f) => f.text.startsWith("Spring 2027: drop/add"))
    expect(dropAdd).toMatchObject({ status: "upcoming", text: "Spring 2027: drop/add and late registration (assigned start time), Mon, Jan 11, 2027 to Fri, Jan 15, 2027." })
    expect(facts.find((f) => f.text.startsWith("Labor Day"))).toMatchObject({ status: "info", text: "Labor Day (Fall 2026), Mon, Sep 7, 2026." })
    expect(facts.every((f) => f.sources?.[0] === source)).toBe(true)
  })

  it("say so when no dates are on file", () => {
    expect(calendarFacts({ today: "2030-01-01", current: "Spring 2030", dates: [] }, source)).toEqual([expect.objectContaining({ status: "unknown" })])
  })
})
