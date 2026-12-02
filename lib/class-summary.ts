import type { MeetingEntry } from "@/lib/api/types"
import { formatTimeRange, KIND_LABEL } from "@/lib/schedule"
import { DAY_LETTERS } from "@/lib/uf-periods"

export type TimeRow = { days: string; time: string; room: string; kind: string }

/**
 * Weekly meetings as rows: days with the same kind, time and room together,
 * so each time keeps its own room. Exams are left out.
 */
export function timeRows(meetings: MeetingEntry[]): TimeRow[] {
  const groups = new Map<string, { kind: MeetingEntry["kind"]; start: string; end: string; room: string; days: Set<string> }>()
  for (const m of meetings) {
    if (m.kind === "exam" || !m.day || !m.start || !m.end) continue
    const room = m.online ? "Online" : (m.location?.trim() ?? "")
    const key = `${m.kind}|${m.start}|${m.end}|${room}`
    const group = groups.get(key) ?? { kind: m.kind, start: m.start, end: m.end, room, days: new Set<string>() }
    group.days.add(m.day)
    groups.set(key, group)
  }
  return [...groups.values()].map((g) => ({
    days: DAY_LETTERS.filter((d) => g.days.has(d.day)).map((d) => d.letter).join(""),
    time: formatTimeRange(g.start, g.end),
    room: g.room,
    kind: g.kind === "lecture" ? "" : KIND_LABEL[g.kind],
  }))
}

/** "Tavassoli, Ana" or "Ana Tavassoli" as "Tavassoli". */
export function lastName(name: string) {
  const trimmed = name.trim()
  if (trimmed.includes(",")) return trimmed.split(",")[0].trim()
  return trimmed.split(/\s+/).at(-1) ?? trimmed
}
