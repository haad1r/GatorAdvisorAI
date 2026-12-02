import { describe, expect, it } from "vitest"
import type { MeetingEntry } from "@/lib/api/types"
import { MAX_MEETINGS, emptyMeeting, validateScheduleSave } from "./schedules"
import { PERIODS, addPeriodMeetings, periodTableFor, periodTimes } from "./uf-periods"

describe("period tables", () => {
  it("has fourteen 50-minute fall/spring periods and nine 75-minute summer ones", () => {
    expect(PERIODS["fall-spring"].map((p) => p.period)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "E1", "E2", "E3"])
    expect(PERIODS.summer.map((p) => p.period)).toEqual(["1", "2", "3", "4", "5", "6", "7", "E1", "E2"])
  })

  it("picks the table from the term code", () => {
    expect(periodTableFor("2268")).toBe("fall-spring")
    expect(periodTableFor("2271")).toBe("fall-spring")
    expect(periodTableFor("2265")).toBe("summer")
  })
})

describe("periodTimes", () => {
  it("maps single periods", () => {
    expect(periodTimes("fall-spring", "1")).toEqual({ ok: true, start: "07:25", end: "08:15" })
    expect(periodTimes("fall-spring", "4")).toEqual({ ok: true, start: "10:40", end: "11:30" })
    expect(periodTimes("fall-spring", "11")).toEqual({ ok: true, start: "18:15", end: "19:05" })
  })

  it("maps evening periods", () => {
    expect(periodTimes("fall-spring", "E1")).toEqual({ ok: true, start: "19:20", end: "20:10" })
    expect(periodTimes("fall-spring", "e3")).toEqual({ ok: true, start: "21:20", end: "22:10" })
  })

  it("spans periods from the first start to the last end", () => {
    expect(periodTimes("fall-spring", "4", "5")).toEqual({ ok: true, start: "10:40", end: "12:35" })
    expect(periodTimes("fall-spring", "11", "E1")).toEqual({ ok: true, start: "18:15", end: "20:10" })
    expect(periodTimes("summer", "2", "3")).toEqual({ ok: true, start: "09:30", end: "12:15" })
  })

  it("treats through equal to from as one period", () => {
    expect(periodTimes("fall-spring", "3", "3")).toEqual(periodTimes("fall-spring", "3"))
  })

  it("uses the summer table's own times", () => {
    expect(periodTimes("summer", "1")).toEqual({ ok: true, start: "08:00", end: "09:15" })
    expect(periodTimes("summer", "E2")).toEqual({ ok: true, start: "20:30", end: "21:45" })
    expect(periodTimes("summer", "4")).not.toEqual(periodTimes("fall-spring", "4"))
  })

  it("rejects invalid periods and orders", () => {
    expect(periodTimes("summer", "E3")).toMatchObject({ ok: false })
    expect(periodTimes("fall-spring", "12")).toMatchObject({ ok: false })
    expect(periodTimes("fall-spring", "0")).toMatchObject({ ok: false })
    expect(periodTimes("fall-spring", "")).toMatchObject({ ok: false })
    expect(periodTimes("fall-spring", "5", "4")).toMatchObject({ ok: false, error: expect.stringContaining("after") })
    expect(periodTimes("fall-spring", "E1", "11")).toMatchObject({ ok: false })
    expect(periodTimes("fall-spring", "3", "E9")).toMatchObject({ ok: false })
  })
})

describe("addPeriodMeetings", () => {
  const base = { table: "fall-spring" as const, kind: "lecture" as const }

  it("adds one meeting per chosen day with the period's times, in week order", () => {
    const r = addPeriodMeetings([], { ...base, days: ["FRI", "MON", "WED"], from: "3" })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.meetings.map((m) => [m.day, m.start, m.end, m.kind])).toEqual([
      ["MON", "09:35", "10:25", "lecture"],
      ["WED", "09:35", "10:25", "lecture"],
      ["FRI", "09:35", "10:25", "lecture"],
    ])
  })

  it("handles spanning periods and Saturday", () => {
    const r = addPeriodMeetings([], { ...base, days: ["SAT"], from: "4", through: "5", kind: "lab" })
    expect(r).toMatchObject({ ok: true, meetings: [{ kind: "lab", day: "SAT", start: "10:40", end: "12:35" }] })
  })

  it("keeps existing meetings and skips exact duplicates", () => {
    const existing: MeetingEntry[] = [{ ...emptyMeeting(), day: "MON", start: "09:35", end: "10:25" }]
    const r = addPeriodMeetings(existing, { ...base, days: ["MON", "TUE"], from: "3" })
    expect(r.ok && r.meetings.map((m) => m.day)).toEqual(["MON", "TUE"])
    expect(r.ok && r.meetings[0]).toBe(existing[0])
  })

  it("uses up a blank to-be-announced row", () => {
    const r = addPeriodMeetings([emptyMeeting()], { ...base, days: ["MON"], from: "3" })
    expect(r.ok && r.meetings).toHaveLength(1)
  })

  it("asks for a day and a period", () => {
    expect(addPeriodMeetings([], { ...base, days: [], from: "3" })).toMatchObject({ ok: false, error: expect.stringContaining("day") })
    expect(addPeriodMeetings([], { ...base, days: ["MON"], from: "" })).toMatchObject({ ok: false, error: expect.stringContaining("period") })
  })

  it("rejects a period the term's table lacks", () => {
    expect(addPeriodMeetings([], { table: "summer", kind: "lecture", days: ["MON"], from: "E3" })).toMatchObject({ ok: false })
  })

  it("refuses to pass the per-class meeting limit", () => {
    const full = Array.from({ length: MAX_MEETINGS - 1 }, (_, i) => ({ ...emptyMeeting(), day: "SUN" as const, start: "08:00", end: `08:${10 + i}` }))
    expect(addPeriodMeetings(full, { ...base, days: ["MON", "TUE"], from: "3" })).toMatchObject({ ok: false, error: expect.stringContaining(String(MAX_MEETINGS)) })
  })

  it("produces meetings the save validation accepts, in both tables", () => {
    for (const table of ["fall-spring", "summer"] as const) {
      const r = addPeriodMeetings([], { table, kind: "lecture", days: ["MON", "THU"], from: "E1", through: "E2" })
      expect(r.ok).toBe(true)
      if (r.ok) expect(validateScheduleSave({ version: 1, name: "A", blocks: [], sections: [{ classNumber: "1", meetings: r.meetings }] })).toEqual({})
    }
  })
})

describe("a room with the period", () => {
  const fill = { table: "fall-spring" as const, kind: "lecture" as const, days: ["MON" as const, "WED" as const], from: "4", location: " CSE E119 " }

  it("goes on every meeting it adds", () => {
    const r = addPeriodMeetings([], fill)
    expect(r.ok && r.meetings.map((m) => `${m.day} ${m.location}`)).toEqual(["MON CSE E119", "WED CSE E119"])
  })

  it("fills in the room of a time already listed, without adding it twice", () => {
    const first = addPeriodMeetings([], { ...fill, location: "" })
    const r = first.ok ? addPeriodMeetings(first.meetings, fill) : first
    expect(r.ok && r.meetings.map((m) => m.location)).toEqual(["CSE E119", "CSE E119"])
  })
})
