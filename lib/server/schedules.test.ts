import { describe, expect, it, vi } from "vitest"
import type { ScheduleSave } from "@/lib/api/types"
import { validateScheduleSave } from "@/lib/schedules"

vi.mock("@/lib/server/db", () => ({ db: () => ({}) }))
const { toRpcSections } = await import("./schedules")

describe("a meeting with empty times", () => {
  const save = {
    version: 1,
    name: "Plan A",
    blocks: [],
    sections: [{ classNumber: "12345", meetings: [{ kind: "lecture", day: null, start: "", end: "", examDate: null, location: "", online: true }] }],
  } as unknown as ScheduleSave

  it("passes validation as to be announced", () => {
    expect(validateScheduleSave(save)).toEqual({})
  })

  it("reaches the database as null times, not empty strings that fail the time cast", () => {
    const [meeting] = toRpcSections(save)[0].meetings
    expect(meeting.start_time).toBeNull()
    expect(meeting.end_time).toBeNull()
  })
})
