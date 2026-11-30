import { describe, expect, it } from "vitest"
import type { MeetingEntry, SavedSection, ScheduleSave } from "@/lib/api/types"
import { emptyMeeting, scheduleFacts, termOfCode, toEngineMeeting, validateScheduleSave, weekdayOf, weeklyMeetings } from "./schedules"

const meeting = (patch: Partial<MeetingEntry>): MeetingEntry => ({ ...emptyMeeting(), ...patch })
const save = (patch: Partial<ScheduleSave> = {}): ScheduleSave => ({ version: 1, name: "Plan A", sections: [], blocks: [], ...patch })
const one = (...meetings: MeetingEntry[]) => save({ sections: [{ classNumber: "12345", meetings }] })

describe("validateScheduleSave", () => {
  it("accepts weekly, TBA, online and exam meetings", () => {
    expect(
      validateScheduleSave(
        one(
          meeting({ day: "MON", start: "10:40", end: "11:30", location: "CSE A101" }),
          meeting({ kind: "discussion" }),
          meeting({ online: true }),
          meeting({ kind: "exam", examDate: "2027-02-17", start: "20:20", end: "22:10" }),
          meeting({ kind: "exam", examDate: "2027-03-01" })
        )
      )
    ).toEqual({})
  })

  it("needs a name", () => {
    expect(validateScheduleSave(save({ name: "  " })).name).toEqual(["Give the schedule a name."])
  })

  it("asks for both times, in order, with a day", () => {
    expect(validateScheduleSave(one(meeting({ day: "MON", start: "10:40" })))).toEqual({
      "sections.0.meetings.0.end": ["Enter both the start and end time, or neither."],
    })
    expect(validateScheduleSave(one(meeting({ day: "MON", start: "11:30", end: "10:40" })))["sections.0.meetings.0.end"]).toEqual(["End after the start time."])
    expect(validateScheduleSave(one(meeting({ start: "10:40", end: "11:30" })))["sections.0.meetings.0.day"]).toEqual(["Choose the day it meets."])
    expect(validateScheduleSave(one(meeting({ day: "TUE" })))["sections.0.meetings.0.start"]).toBeDefined()
    expect(validateScheduleSave(one(meeting({ day: "MON", start: "9:35", end: "10:25" })))["sections.0.meetings.0.start"]).toEqual(["Use a time like 09:35."])
  })

  it("keeps exam dates on exams only, and real dates", () => {
    expect(validateScheduleSave(one(meeting({ kind: "exam" })))["sections.0.meetings.0.examDate"]).toEqual(["Enter the exam date."])
    expect(validateScheduleSave(one(meeting({ kind: "exam", examDate: "2027-02-30" })))["sections.0.meetings.0.examDate"]).toBeDefined()
    expect(validateScheduleSave(one(meeting({ examDate: "2027-02-17" })))["sections.0.meetings.0.examDate"]).toEqual(["Only exams have a date."])
  })

  it("refuses the same section twice and bad class numbers", () => {
    const errors = validateScheduleSave(
      save({ sections: [{ classNumber: "12345", meetings: [] }, { classNumber: "12345", meetings: [] }, { classNumber: "abc", meetings: [] }] })
    )
    expect(Object.keys(errors)).toEqual(["sections.1.classNumber", "sections.2.classNumber"])
  })

  it("checks blocked times", () => {
    const errors = validateScheduleSave(save({ blocks: [{ label: "Work", day: "TUE", start: "", end: "" }, { label: "x".repeat(41), day: "MON", start: "13:00", end: "12:00" }] }))
    expect(errors["blocks.0.start"]).toEqual(["Enter the start time."])
    expect(errors["blocks.1.label"]).toBeDefined()
    expect(errors["blocks.1.end"]).toEqual(["End after the start time."])
  })

  it("survives a malformed body", () => {
    expect(validateScheduleSave({ version: 1, name: "x" } as unknown as ScheduleSave).sections).toBeDefined()
    expect(validateScheduleSave(save({ sections: [{ classNumber: "1", meetings: [{ kind: "nap" } as unknown as MeetingEntry] }] }))["sections.0.meetings.0.kind"]).toBeDefined()
  })
})

describe("display helpers", () => {
  const section = (classNumber: string, meetings: MeetingEntry[]): SavedSection => ({
    classNumber,
    courseCode: "COP3502C",
    section: "1146",
    title: "Programming Fundamentals 1",
    credits: { min: 4, max: 4 },
    delivery: "PC",
    instructors: [],
    meetings,
  })

  it("gives the weekday of a date", () => {
    expect(weekdayOf("2027-02-17")).toBe("WED")
    expect(weekdayOf("2027-02-21")).toBe("SUN")
  })

  it("leaves exams out of the week and keeps TBA meetings untimed", () => {
    const s = {
      sections: [
        section("1", [meeting({ day: "MON", start: "10:40", end: "11:30" }), meeting({ kind: "exam", examDate: "2027-02-17", start: "20:20", end: "22:10" }), meeting({})]),
      ],
      blocks: [],
    }
    const week = weeklyMeetings(s)
    expect(week.map((m) => m.time)).toEqual([{ day: "MON", start: "10:40", end: "11:30" }, null])
    expect(scheduleFacts(s)).toEqual({ classes: 1, days: ["MON"], earliest: "10:40", latest: "11:30", minutes: 50, untimed: 1, blocks: 0 })
  })
})

describe("engine inputs", () => {
  it("reads term codes", () => {
    expect(termOfCode("2271")).toEqual({ season: "spring", year: 2027 })
    expect(termOfCode("2265")).toEqual({ season: "summer", year: 2026 })
    expect(termOfCode("2268")).toEqual({ season: "fall", year: 2026 })
  })
  it("gives an exam its date's weekday, and leaves a TBA meeting without a time", () => {
    expect(toEngineMeeting(meeting({ kind: "exam", examDate: "2027-02-17", start: "20:20", end: "22:10" }))).toMatchObject({
      time: { day: "WED", start: "20:20", end: "22:10" },
      examDate: "2027-02-17",
    })
    expect(toEngineMeeting(meeting({ online: true })).time).toBeNull()
    expect(toEngineMeeting(meeting({ day: "MON", start: "10:40", end: "11:30" }))).not.toHaveProperty("examDate")
  })
})
