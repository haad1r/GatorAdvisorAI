import type { ScheduleExam } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { formatDay, formatTimeRange } from "@/lib/schedule"

const TAG = "rounded-full px-2 py-0.5 text-xs font-semibold"

/**
 * The semester's one-off dates. A weekly pattern can't show them, so they are
 * always listed here, past ones included.
 */
export function ExamList({ exams, today, onSelect }: { exams: ScheduleExam[]; today: string; onSelect?: (e: ScheduleExam) => void }) {
  if (exams.length === 0) return null
  return (
    <section aria-labelledby="exam-dates" className="flex flex-col gap-2">
      <h2 id="exam-dates" className="text-base font-semibold">
        Exam dates
      </h2>
      <ul className="border-t border-border">
        {exams.map((e) => {
          const code = formatCourseCode(e.courseCode)
          const date = e.date ? formatDay(e.date) : "Date to be announced"
          const time = e.time ? formatTimeRange(e.time.start, e.time.end) : "Time TBA"
          const room = e.location ?? (e.online ? "Online" : "Room TBA")
          const past = !!e.date && e.date < today
          const isToday = e.date === today
          return (
            <li key={e.id} className="relative grid gap-x-4 gap-y-0.5 border-b border-border px-1 py-3 text-[15px] sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-baseline">
              <p className="flex flex-wrap items-baseline gap-2 font-semibold">
                {date}
                {isToday && <span className={`${TAG} bg-primary text-primary-foreground`}>Today</span>}
                {past && <span className={`${TAG} bg-muted text-muted-foreground`}>Past</span>}
              </p>
              <p className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                <span className="font-mono font-medium">{code}</span>
                <span className="text-muted-foreground">
                  {time} · {room}
                </span>
              </p>
              {onSelect && (
                <button
                  type="button"
                  onClick={() => onSelect(e)}
                  className="absolute inset-0 cursor-pointer rounded-md outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <span className="sr-only">
                    Open {code} exam, {date}, {time}, {room}
                  </span>
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
