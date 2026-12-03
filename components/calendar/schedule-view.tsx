"use client"

import * as React from "react"
import Link from "next/link"
import { CalendarDaysIcon, ListIcon, PencilIcon } from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ScheduleMeeting, ScheduleTerm, TermSchedule } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { WEEK, todayInGainesville, unscheduled } from "@/lib/schedule"
import { weekdayOf } from "@/lib/schedules"
import { codeOfTerm, termForDate } from "@/lib/terms"
import { AgendaList } from "./agenda-list"
import { ExamList } from "./exam-list"
import { InstructorsDialog } from "./instructors-dialog"
import { ClassPeek } from "./class-peek"
import { OnlineTiles } from "./online-tiles"
import { WeekGrid } from "./week-grid"

type State =
  | { kind: "loading" }
  | { kind: "ok"; data: TermSchedule }
  | { kind: "error"; error: ApiError }

export function ScheduleView() {
  const api = useApi()
  const [today] = React.useState(() => todayInGainesville())
  /* undefined until a semester is chosen: the API then picks the current one. */
  const [term, setTerm] = React.useState<string>()
  /* Kept across loads, so the semester switch stays put while another one loads or fails. */
  const [switcher, setSwitcher] = React.useState<{ terms: ScheduleTerm[]; first: string } | null>(null)
  const [view, setView] = React.useState<"grid" | "list">("grid")
  const [state, setState] = React.useState<State>({ kind: "loading" })
  const [attempt, setAttempt] = React.useState(0)
  const [open, setOpen] = React.useState<ScheduleMeeting | null>(null)

  React.useEffect(() => {
    let live = true
    api.getSchedule(term).then((result) => {
      if (!live) return
      if (result.ok) setSwitcher({ terms: result.data.terms, first: result.data.termCode })
      setState(result.ok ? { kind: "ok", data: result.data } : { kind: "error", error: result.error })
    })
    return () => {
      live = false
    }
  }, [api, term, attempt])

  function goTo(code: string) {
    setState({ kind: "loading" })
    setTerm(code)
  }

  const data = state.kind === "ok" ? state.data : null
  const meetings = data?.meetings ?? []
  const exams = data?.exams ?? []
  const everything = [...meetings, ...exams]
  const timed = meetings.filter((m) => m.time)
  const todayColumn = data?.termCode === codeOfTerm(termForDate(today)) ? weekdayOf(today) : null

  return (
    /*
     * data-wide widens AppShell's content to 100rem. On desktop the calendar
     * is exactly the space left inside the content sheet (sheet margins, title
     * block, main padding, footer: 17.2rem, measured); the grid shrinks to fit
     * and scrolls inside itself if it must. The list takes its own height.
     * Exam dates follow either one.
     */
    <div data-wide className="flex flex-col gap-8">
      <div className={cn("flex flex-col gap-4", view === "grid" && timed.length > 0 && "lg:h-[calc(100dvh-17.2rem)] lg:min-h-[32rem]")}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {switcher && (
            <div className="flex items-center gap-2">
              <Label htmlFor="schedule-term">Semester</Label>
              <NativeSelect id="schedule-term" className="w-36 sm:w-44" value={term ?? switcher.first} onChange={(e) => goTo(e.target.value)}>
                {switcher.terms.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <p aria-live="polite" className="sr-only">
            {data ? `Showing ${data.term}` : ""}
          </p>
          {exams.length > 0 && (
            <a
              href="#exam-dates"
              className="relative rounded-sm text-sm font-semibold text-brand-orange-text underline-offset-4 outline-none after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:underline focus-visible:ring-3 focus-visible:ring-ring"
            >
              {exams.length === 1 ? "1 exam date" : `${exams.length} exam dates`}
            </a>
          )}

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto sm:justify-end">
            <Link href="/schedule/build" className={cn(buttonVariants({ variant: "outline" }), "h-10 rounded-full px-4 text-[15px]")}>
              <PencilIcon aria-hidden="true" />
              Build schedules
            </Link>
            {everything.length > 0 && <InstructorsDialog meetings={everything} />}
            <div role="group" aria-label="View" className="hidden gap-0.5 rounded-full bg-muted p-1 lg:flex">
              {(
                [
                  ["grid", "Calendar", CalendarDaysIcon],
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

        {data?.termCode.endsWith("5") && meetings.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Summer A, B and C classes show together: UF&apos;s public data doesn&apos;t say which part of summer a class meets in.
          </p>
        )}

        {data && everything.length === 0 && (
          <EmptyState size="lg" title={`No classes in ${data.term}`} description="Build a schedule and make it primary, and its classes show here." />
        )}

        {data && meetings.length > 0 && (
          <>
            <OnlineTiles meetings={unscheduled(meetings)} onSelect={setOpen} />
            {timed.length > 0 && (
              <>
                {/* Phones and tablets always get the list; desktop gets the chosen view. */}
                <div className={cn(view === "grid" && "lg:hidden")}>
                  <AgendaList days={WEEK} meetings={meetings} today={todayColumn} onSelect={setOpen} />
                </div>
                {view === "grid" && (
                  <WeekGrid days={WEEK} meetings={meetings} today={todayColumn} onSelect={setOpen} className="hidden min-h-0 flex-1 lg:block" />
                )}
              </>
            )}
          </>
        )}
      </div>

      <ExamList exams={exams} today={today} onSelect={setOpen} />

      {open && data && (
        <ClassPeek
          meeting={open}
          meetings={everything}
          term={{ code: data.termCode, name: data.term }}
          onClose={() => setOpen(null)}
          onSaved={() => setAttempt((n) => n + 1)}
        />
      )}
    </div>
  )
}
