import { cn } from "cn"
import type { ScheduleMeeting, Weekday } from "@/lib/api/types"
import { type CalendarDay, type ClassFlag, meetingsOn } from "@/lib/schedule"
import { CalendarEvent, OpenClass } from "./calendar-event"

/** The list alternative to the grid (#21), and the only view on phones. Empty days stay visible. */
export function AgendaList({ days, meetings, today, onSelect, flags }: { days: CalendarDay[]; meetings: ScheduleMeeting[]; today?: Weekday | null; onSelect?: (m: ScheduleMeeting) => void; flags?: Map<string, ClassFlag> }) {
  return (
    <ol className="flex flex-col gap-5">
      {days.map((day) => {
        const dayMeetings = meetingsOn(day.weekday, meetings)
        const isToday = day.weekday === today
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
                {dayMeetings.map((m) => (
                  <li key={m.id} className="relative">
                    <CalendarEvent meeting={m} flag={flags?.get(m.id)} className="text-[15px]" />
                    {onSelect && <OpenClass meeting={m} onSelect={onSelect} />}
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}
