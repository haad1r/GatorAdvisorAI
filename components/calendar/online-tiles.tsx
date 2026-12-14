import { cn } from "cn"
import { AlertTriangleIcon, HelpCircleIcon } from "lucide-react"
import type { ScheduleMeeting } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { type ClassFlag, dayName, formatTimeRange, meetingLabel } from "@/lib/schedule"
import { sameClass } from "./class-peek"

/**
 * Classes with no place on the grid (online, to be announced, weekends), as
 * small tiles above the calendar's top-left corner. One per class.
 */
export function OnlineTiles({ meetings, onSelect, flags }: { meetings: ScheduleMeeting[]; onSelect: (m: ScheduleMeeting) => void; flags?: Map<string, ClassFlag> }) {
  const tiles = meetings.filter((m, i) => meetings.findIndex((x) => sameClass(x, m) && !x.time === !m.time) === i)
  if (tiles.length === 0) return null
  return (
    <ul className="flex shrink-0 flex-wrap gap-2" aria-label="Not on the calendar">
      {tiles.map((m) => {
        const flag = flags?.get(m.id)
        const Icon = flag?.severity === "error" ? AlertTriangleIcon : HelpCircleIcon
        const label = flag ? `${meetingLabel(m)}. ${flag.messages.join(" ")}` : meetingLabel(m)
        return (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => onSelect(m)}
              title={label}
              aria-label={label}
              className={cn(
                "flex min-h-11 flex-col items-start justify-center rounded-md border border-border bg-card px-3 py-1 text-left outline-none hover:border-foreground/30 focus-visible:ring-3 focus-visible:ring-ring",
                flag && (flag.severity === "error" ? "border-destructive" : "border-brand-orange")
              )}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                {formatCourseCode(m.courseCode)}
                {flag && (
                  <span className={cn("flex items-center gap-1 text-xs", flag.severity === "error" ? "text-destructive" : "text-brand-orange-text")}>
                    <Icon aria-hidden="true" className="size-3.5" />
                    {flag.label}
                  </span>
                )}
              </span>
              <span className="text-xs text-muted-foreground">
                {m.time ? `${dayName(m.time.day)} ${formatTimeRange(m.time.start, m.time.end)}` : m.online ? "Online" : "Time TBA"}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
