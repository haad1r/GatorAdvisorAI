import { describe, expect, it } from "vitest"
import { roomSummaries, timeSummaries } from "@/lib/class-summary"
import type { MeetingEntry } from "@/lib/api/types"

const m = (over: Partial<MeetingEntry>): MeetingEntry => ({ kind: "lecture", day: "MON", start: "10:40", end: "11:30", examDate: null, location: "CSE E119", online: false, ...over })

describe("class summaries", () => {
  it("puts the same time on one line, in week order", () => {
    expect(timeSummaries([m({ day: "FRI" }), m({ day: "MON" }), m({ day: "WED" })])).toEqual(["MWF 10:40–11:30 AM"])
  })

  it("keeps a lab apart and leaves out exams and untimed meetings", () => {
    const out = timeSummaries([m({}), m({ kind: "lab", day: "THU", start: "13:55", end: "14:45" }), m({ kind: "exam", day: null }), m({ day: null, start: null, end: null })])
    expect(out).toEqual(["M 10:40–11:30 AM", "Lab R 1:55–2:45 PM"])
  })

  it("lists each room once, and says online", () => {
    expect(roomSummaries([m({}), m({ day: "WED" }), m({ location: null, online: true }), m({ location: " " })])).toEqual(["CSE E119", "Online"])
  })
})
