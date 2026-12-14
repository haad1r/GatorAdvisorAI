import { cn } from "cn"
import type { ScheduleMeeting, Weekday } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { type CalendarDay, type CheckMarks, meetingsOn } from "@/lib/schedule"
import { CalendarEvent, OpenClass } from "./calendar-event"
import { IssueButton } from "./issue-button"

/** The list alternative to the grid (#21), and the only view on phones. Empty days stay visible. */
export function AgendaList({ days, meetings, today, onSelect, marks }: { days: CalendarDay[]; meetings: ScheduleMeeting[]; today?: Weekday | null; onSelect?: (m: ScheduleMeeting) => void; marks?: CheckMarks }) {
  const item = (m: ScheduleMeeting) => {
    const flag = marks?.flags.get(m.id)
    return (
      <li key={m.id} className="relative">
        <CalendarEvent meeting={m} flag={flag?.severity} className="text-[15px]" />
        {onSelect && <OpenClass meeting={m} onSelect={onSelect} />}
        {flag && <IssueButton {...flag} about={formatCourseCode(m.courseCode)} className="absolute top-2 right-2 z-10" />}
      </li>
    )
  }
  return (
    <ol className="flex flex-col gap-5">
      {days.map((day) => {
        const dayMeetings = meetingsOn(day.weekday, meetings)
        const isToday = day.weekday === today
        const boxes = marks?.conflicts.filter((c) => c.day === day.weekday) ?? []
        return (
          <li key={day.weekday} aria-current={isToday ? "date" : undefined}>
            <h3 className="mb-2 flex items-baseline gap-2 text-base">
              <span className={cn("font-semibold", isToday && "text-brand-orange-text")}>{day.name}</span>
              {isToday && (
                <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">Today</span>
              )}
            </h3>
            {dayMeetings.length === 0 ? (
              <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">No classes</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {dayMeetings.map((m) => {
                  const box = boxes.find((c) => c.meetingIds.includes(m.id))
                  if (!box) return item(m)
                  const inBox = dayMeetings.filter((x) => box.meetingIds.includes(x.id))
                  // Overlapping classes are one box, listed once at the first of them.
                  if (inBox[0].id !== m.id) return null
                  return (
                    <li key={box.id} className="flex flex-col gap-2 rounded-lg bg-destructive/10 p-2 pt-1 ring-1 ring-destructive/50">
                      <IssueButton
                        severity="error"
                        items={box.items}
                        about={`${[...new Set(inBox.map((x) => formatCourseCode(x.courseCode)))].join(" and ")} overlap`}
                        className="self-end"
                      />
                      <ul className="flex flex-col gap-2">{inBox.map(item)}</ul>
                    </li>
                  )
                })}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}
