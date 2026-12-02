import type { ScheduleMeeting } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { dayName, formatTimeRange, meetingLabel } from "@/lib/schedule"
import { sameClass } from "./class-peek"

/**
 * Classes with no place on the grid (online, to be announced, weekends), as
 * small tiles above the calendar's top-left corner. One per class.
 */
export function OnlineTiles({ meetings, onSelect }: { meetings: ScheduleMeeting[]; onSelect: (m: ScheduleMeeting) => void }) {
  const tiles = meetings.filter((m, i) => meetings.findIndex((x) => sameClass(x, m) && !x.time === !m.time) === i)
  if (tiles.length === 0) return null
  return (
    <ul className="flex shrink-0 flex-wrap gap-2" aria-label="Not on the calendar">
      {tiles.map((m) => (
        <li key={m.id}>
          <button
            type="button"
            onClick={() => onSelect(m)}
            title={meetingLabel(m)}
            className="flex min-h-11 flex-col items-start justify-center rounded-md border border-border bg-card px-3 py-1 text-left outline-none hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span className="text-sm font-semibold">{formatCourseCode(m.courseCode)}</span>
            <span className="text-xs text-muted-foreground">
              {m.time ? `${dayName(m.time.day)} ${formatTimeRange(m.time.start, m.time.end)}` : m.online ? "Online" : "Time TBA"}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
