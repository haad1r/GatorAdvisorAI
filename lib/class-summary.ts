import type { MeetingEntry } from "@/lib/api/types"
import { formatTimeRange, KIND_LABEL } from "@/lib/schedule"
import { DAY_LETTERS } from "@/lib/uf-periods"

/* A class's meeting times and rooms as a few short chips: "MWF 10:40–11:30 AM", "CSE E119". */

/** Weekly meetings with the same kind and times become one line with their days together. Exams are left out. */
export function timeSummaries(meetings: MeetingEntry[]): string[] {
  const groups = new Map<string, { kind: MeetingEntry["kind"]; start: string; end: string; days: Set<string> }>()
  for (const m of meetings) {
    if (m.kind === "exam" || !m.day || !m.start || !m.end) continue
    const key = `${m.kind}|${m.start}|${m.end}`
    const group = groups.get(key) ?? { kind: m.kind, start: m.start, end: m.end, days: new Set<string>() }
    group.days.add(m.day)
    groups.set(key, group)
  }
  return [...groups.values()].map((g) => {
    const days = DAY_LETTERS.filter((d) => g.days.has(d.day)).map((d) => d.letter).join("")
    const kind = g.kind === "lecture" ? "" : `${KIND_LABEL[g.kind]} `
    return `${kind}${days} ${formatTimeRange(g.start, g.end)}`
  })
}

export function roomSummaries(meetings: MeetingEntry[]): string[] {
  const rooms = meetings.filter((m) => m.kind !== "exam").map((m) => (m.online ? "Online" : (m.location?.trim() ?? ""))).filter(Boolean)
  return [...new Set(rooms)]
}
