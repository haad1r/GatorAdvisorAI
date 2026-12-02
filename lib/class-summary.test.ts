import { describe, expect, it } from "vitest"
import { lastName, timeRows } from "@/lib/class-summary"
import { ufCredits } from "@/lib/plan"
import type { MeetingEntry, PlanHistoryTerm } from "@/lib/api/types"

const m = (over: Partial<MeetingEntry>): MeetingEntry => ({ kind: "lecture", day: "MON", start: "10:40", end: "11:30", examDate: null, location: "CSE E119", online: false, ...over })

describe("class summaries", () => {
  it("puts days with the same time and room together, in week order", () => {
    expect(timeRows([m({ day: "FRI" }), m({ day: "MON" }), m({ day: "WED" })])).toEqual([{ days: "MWF", time: "10:40–11:30 AM", room: "CSE E119", kind: "" }])
  })

  it("keeps a different room on its own row", () => {
    expect(timeRows([m({}), m({ day: "WED", location: "LIT 109" })]).map((r) => `${r.days} ${r.room}`)).toEqual(["M CSE E119", "W LIT 109"])
  })

  it("names a lab and an online meeting, and leaves out exams and untimed ones", () => {
    const out = timeRows([m({ kind: "lab", day: "THU", start: "13:55", end: "14:45", location: null, online: true }), m({ kind: "exam", day: null }), m({ day: null, start: null, end: null })])
    expect(out).toEqual([{ days: "R", time: "1:55–2:45 PM", room: "Online", kind: "Lab" }])
  })

  it("reads a last name either way round", () => {
    expect([lastName("Ana Tavassoli"), lastName("Tavassoli, Ana"), lastName("Cher")]).toEqual(["Tavassoli", "Tavassoli", "Cher"])
  })
})

describe("UF credits", () => {
  const course = (credits: number, grade: string | null, transfer = false) => ({ courseCode: "COP3502C", title: null, credits, grade, transfer })
  const history = [
    { term: "Fall 2025", status: "done", credits: 0, courses: [course(4, "A"), course(3, "W"), course(3, "E"), course(3, "S", true)] },
    { term: "Fall 2026", status: "now", credits: 0, courses: [course(3, null)] },
  ] as PlanHistoryTerm[]

  it("counts only credit earned or being earned at UF, plus the plan", () => {
    expect(ufCredits(history, 10)).toEqual({ taken: 4, now: 3, planned: 10, total: 17 })
  })
})
