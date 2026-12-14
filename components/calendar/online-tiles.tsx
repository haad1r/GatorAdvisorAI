import { cn } from "cn"
import type { ScheduleMeeting } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { type CheckMarks, dayName, formatTimeRange, meetingLabel } from "@/lib/schedule"
import { sameClass } from "./class-peek"
import { IssueButton } from "./issue-button"

/**
 * Classes with no place on the grid (online, to be announced, weekends), as
 * small tiles above the calendar's top-left corner. One per class.
 */
export function OnlineTiles({ meetings, onSelect, marks }: { meetings: ScheduleMeeting[]; onSelect: (m: ScheduleMeeting) => void; marks?: CheckMarks }) {
  const tiles = meetings.filter((m, i) => meetings.findIndex((x) => sameClass(x, m) && !x.time === !m.time) === i)
  if (tiles.length === 0) return null
  return (
    <ul className="flex shrink-0 flex-wrap gap-2" aria-label="Not on the calendar">
      {tiles.map((m) => {
        const flag = marks?.flags.get(m.id)
        return (
          <li key={m.id} className="relative">
            <button
              type="button"
              onClick={() => onSelect(m)}
              title={meetingLabel(m)}
              className={cn(
                "flex min-h-11 flex-col items-start justify-center rounded-md border border-border bg-card px-3 py-1 text-left outline-none hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring",
                flag?.severity === "error" && "border-destructive",
                flag?.severity === "unknown" && "border-brand-orange",
                flag && "pr-10"
              )}
            >
              <span className="text-sm font-semibold">{formatCourseCode(m.courseCode)}</span>
              <span className="text-xs text-muted-foreground">
                {m.time ? `${dayName(m.time.day)} ${formatTimeRange(m.time.start, m.time.end)}` : m.online ? "Online" : "Time TBA"}
              </span>
            </button>
            {flag && <IssueButton {...flag} about={formatCourseCode(m.courseCode)} className="absolute top-1/2 right-2 -translate-y-1/2" />}
          </li>
        )
      })}
    </ul>
  )
}
