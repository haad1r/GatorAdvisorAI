"use client"

import * as React from "react"
import Link from "next/link"
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon, ListIcon, PencilIcon } from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ScheduleMeeting, WeekSchedule } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { addDays, daysToShow, formatWeekRange, mondayOf, todayInGainesville, unscheduled } from "@/lib/schedule"
import { AgendaList } from "./agenda-list"
import { InstructorsDialog } from "./instructors-dialog"
import { ClassPeek } from "./class-peek"
import { OnlineTiles } from "./online-tiles"
import { WeekGrid } from "./week-grid"

type State =
  | { kind: "loading" }
  | { kind: "ok"; data: WeekSchedule }
  | { kind: "error"; error: ApiError }

export function ScheduleView() {
  const api = useApi()
  const [today] = React.useState(() => todayInGainesville())
  const thisWeek = mondayOf(today)
  const [weekStart, setWeekStart] = React.useState(thisWeek)
  const [view, setView] = React.useState<"grid" | "list">("grid")
  const [state, setState] = React.useState<State>({ kind: "loading" })
  const [attempt, setAttempt] = React.useState(0)
  const [open, setOpen] = React.useState<ScheduleMeeting | null>(null)

  React.useEffect(() => {
    let live = true
    api.getSchedule(weekStart).then((result) => {
      if (!live) return
      setState(result.ok ? { kind: "ok", data: result.data } : { kind: "error", error: result.error })
    })
    return () => {
      live = false
    }
  }, [api, weekStart, attempt])

  function goTo(week: string) {
    setState({ kind: "loading" })
    setWeekStart(week)
  }

  const meetings = state.kind === "ok" ? state.data.meetings : []
  const days = daysToShow(weekStart)
  const timed = meetings.filter((m) => m.time)

  return (
    /*
     * data-wide widens AppShell's content to 100rem. On desktop the view is
     * exactly the space left inside the content sheet (sheet margins, title
     * block, main padding, footer: 17.2rem, measured), so the page never
     * scrolls; the grid shrinks to fit and scrolls inside itself if it must.
     */
    <div data-wide className="flex flex-col gap-4 lg:h-[calc(100dvh-17.2rem)] lg:min-h-[32rem]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="icon"
            className="size-10 rounded-full [&_svg]:size-5"
            aria-label="Previous week"
            onClick={() => goTo(addDays(weekStart, -7))}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            className="size-10 rounded-full [&_svg]:size-5"
            aria-label="Next week"
            onClick={() => goTo(addDays(weekStart, 7))}
          >
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
        <h2 aria-live="polite" className="min-w-0 text-lg font-semibold tracking-tight">
          {formatWeekRange(weekStart)}{" "}
          {state.kind === "ok" && <span className="ml-2 text-base font-normal tracking-normal text-muted-foreground">{state.data.term}</span>}
        </h2>
        <Button
          variant="ghost"
          className="h-10 rounded-full px-4 text-[15px] text-brand-orange-text"
          disabled={weekStart === thisWeek}
          onClick={() => goTo(thisWeek)}
        >
          This week
        </Button>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Link href="/schedule/build" className={cn(buttonVariants({ variant: "outline" }), "h-10 rounded-full px-4 text-[15px]")}>
            <PencilIcon aria-hidden="true" />
            Build schedules
          </Link>
          {state.kind === "ok" && meetings.length > 0 && <InstructorsDialog meetings={meetings} />}
          <div role="group" aria-label="View" className="hidden gap-0.5 rounded-full bg-muted p-1 lg:flex">
            {(
              [
                ["grid", "Week", CalendarDaysIcon],
                ["list", "List", ListIcon],
              ] as const
            ).map(([value, label, Icon]) => (
              <Button
                key={value}
                variant="ghost"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "h-9 gap-2 rounded-full px-4 text-[15px] text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent",
                  view === value && "bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(14,21,37,0.08)] hover:bg-background dark:hover:bg-background"
                )}
              >
                <Icon aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {state.kind === "loading" && <LoadingBlock />}

      {state.kind === "error" && (
        <div className="flex flex-col items-start gap-3">
          <ErrorPanel {...toErrorPanel(state.error)} />
          <Button variant="outline" onClick={() => { setState({ kind: "loading" }); setAttempt((n) => n + 1) }}>
            Try again
          </Button>
        </div>
      )}

      {state.kind === "ok" && meetings.length === 0 && (
        <EmptyState size="lg" title="No classes this week" description="Build a schedule and make it primary, and its classes show here." />
      )}

      {state.kind === "ok" && meetings.length > 0 && (
        <>
          <OnlineTiles meetings={unscheduled(meetings)} onSelect={setOpen} />
          {timed.length > 0 && (
            <>
              {/* Phones and tablets always get the list; desktop gets the chosen view. */}
              <div className={cn(view === "grid" ? "lg:hidden" : "lg:min-h-0 lg:flex-1 lg:overflow-y-auto")}>
                <AgendaList days={days} meetings={meetings} today={today} onSelect={setOpen} />
              </div>
              {view === "grid" && (
                <WeekGrid days={days} meetings={meetings} today={today} onSelect={setOpen} className="hidden min-h-0 flex-1 lg:block" />
              )}
            </>
          )}
        </>
      )}
      {open && state.kind === "ok" && state.data.termCode && (
        <ClassPeek
          meeting={open}
          meetings={meetings}
          term={{ code: state.data.termCode, name: state.data.term }}
          onClose={() => setOpen(null)}
          onSaved={() => setAttempt((n) => n + 1)}
        />
      )}
    </div>
  )
}
