"use client"

import * as React from "react"
import Link from "next/link"
import { CalendarDaysIcon, PlusIcon, StarIcon } from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { formatCredits } from "@/components/courses/labels"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ClassDetail, PlanResponse, SavedSchedule, ScheduleList } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { MAX_SCHEDULES } from "@/lib/schedules"
import { CompareSchedules } from "./compare"
import { ScheduleEditor } from "./schedule-editor"

export function ScheduleBuilder() {
  const api = useApi()
  const [term, setTerm] = React.useState<string | undefined>()
  const fetcher = React.useCallback(() => api.getSchedules(term), [api, term])
  const { state, retry } = useLoad<ScheduleList>(fetcher)
  // The main plan's courses for a term, offered first when adding a class. Without a plan the builder works as before.
  const plan = useLoad<PlanResponse>(React.useCallback(() => api.getPlan(), [api]))
  const plannedFor = React.useCallback(
    (termName: string): PlannedCourse[] =>
      plan.state.kind === "ok"
        ? (plan.state.data.plan?.terms.find((t) => t.term === termName)?.courses ?? []).flatMap((c) => (c.courseCode ? [{ courseCode: c.courseCode, title: c.title, credits: c.credits }] : []))
        : [],
    [plan.state]
  )

  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") return <LoadFailed error={state.error} onRetry={retry} />
  return <Builder key={state.data.term.code} initial={state.data} planned={plannedFor(state.data.term.name)} onTerm={setTerm} onReload={retry} />
}

export type PlannedCourse = { courseCode: string; title: string | null; credits: number }

function Builder({ initial, planned, onTerm, onReload }: { initial: ScheduleList; planned: PlannedCourse[]; onTerm: (code: string) => void; onReload: () => void }) {
  const api = useApi()
  const [list, setList] = React.useState(initial)
  const [selectedId, setSelectedId] = React.useState<string | null>(() => (initial.schedules.find((s) => s.isPrimary) ?? initial.schedules[0])?.id ?? null)
  const [dirty, setDirty] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [announce, setAnnounce] = React.useState("")

  const { term, schedules } = list
  const selected = schedules.find((s) => s.id === selectedId) ?? null

  // What's been entered about this term's classes; saving a schedule updates it.
  const [details, setDetails] = React.useState<ClassDetail[]>([])
  const refreshDetails = React.useCallback(async () => {
    const r = await api.getClassDetails(term.code)
    if (r.ok) setDetails(r.data.details)
  }, [api, term.code])
  React.useEffect(() => {
    let live = true
    void api.getClassDetails(term.code).then((r) => live && r.ok && setDetails(r.data.details))
    return () => {
      live = false
    }
  }, [api, term.code])

  async function create(copyFrom?: SavedSchedule) {
    setBusy(true)
    setError(null)
    const name = copyFrom ? `Copy of ${copyFrom.name}`.slice(0, 60) : `Schedule ${schedules.length + 1}`
    const r = await api.createSchedule({ term: term.code, name, copyFrom: copyFrom?.id })
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setList((l) => ({ ...l, schedules: [...l.schedules, r.data] }))
    setSelectedId(r.data.id)
    setAnnounce(`Created ${r.data.name}.`)
    requestAnimationFrame(() => document.getElementById("name")?.focus())
  }

  async function replaceList(call: Promise<{ ok: true; data: ScheduleList } | { ok: false; error: ApiError }>, done: (l: ScheduleList) => string) {
    setBusy(true)
    setError(null)
    const r = await call
    setBusy(false)
    if (!r.ok) return r.error
    setList(r.data)
    setAnnounce(done(r.data))
    return null
  }

  const saved = React.useCallback(
    (s: SavedSchedule) => {
      setList((l) => ({ ...l, schedules: l.schedules.map((x) => (x.id === s.id ? s : x)) }))
      void refreshDetails()
    },
    [refreshDetails]
  )

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-4 lg:px-6 lg:py-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-prose">
            <h2 className="text-base font-semibold lg:text-lg">Build and compare schedules</h2>
            <p className="text-sm text-muted-foreground">
              Pick sections from UF&apos;s published schedule and enter their meeting times from ONE.UF (the public data has none). Your primary
              schedule is the one on your week calendar. GatorAdvisor doesn&apos;t check for time conflicts, seats or registration problems yet.
            </p>
          </div>
          <Link href="/schedule" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
            <CalendarDaysIcon aria-hidden="true" />
            Week calendar
          </Link>
        </div>
        <div className="flex flex-col gap-1.5 sm:max-w-xs">
          <Label htmlFor="builder-term">Term</Label>
          <NativeSelect id="builder-term" value={term.code} disabled={dirty || busy} onChange={(e) => onTerm(e.target.value)}>
            {list.terms.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <section aria-labelledby="schedules-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="schedules-heading" className="text-base font-semibold lg:text-lg">
            Your {term.name} schedules
          </h2>
          {dirty && <p className="text-sm text-muted-foreground">Save or discard your changes to switch schedules.</p>}
        </div>
        {error && <ErrorPanel {...toErrorPanel(error)} />}
        {schedules.length === 0 ? (
          <EmptyState size="lg" title={`No schedules for ${term.name} yet`} description="Create one, then add classes. You can make several and compare them." />
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Schedules">
            {schedules.map((s) => (
              <li key={s.id}>
                <Button
                  variant="outline"
                  aria-pressed={s.id === selectedId}
                  disabled={dirty && s.id !== selectedId}
                  onClick={() => setSelectedId(s.id)}
                  className={cn("h-auto min-h-10 flex-col items-start gap-0 px-4 py-2 text-left", s.id === selectedId && "border-brand-blue bg-brand-blue/5")}
                >
                  <span className="flex items-center gap-1.5 font-semibold">
                    {s.isPrimary && <StarIcon aria-hidden="true" className="size-4 fill-current text-brand-orange" />}
                    {s.name}
                    {s.isPrimary && <span className="sr-only"> (primary)</span>}
                  </span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {s.sections.length} {s.sections.length === 1 ? "class" : "classes"} · {formatCredits(s.credits)}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {schedules.length < MAX_SCHEDULES ? (
          <Button variant={schedules.length ? "outline" : "default"} className="h-10 self-start" disabled={busy || dirty} onClick={() => create()}>
            <PlusIcon aria-hidden="true" />
            New schedule
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">You have {MAX_SCHEDULES} schedules for this term, the most allowed. Delete one to add another.</p>
        )}
      </section>

      {selected && (
        <ScheduleEditor
          key={selected.id}
          schedule={selected}
          term={term}
          planned={planned}
          details={details}
          busy={busy}
          onSaved={saved}
          onDirty={setDirty}
          onDuplicate={() => create(selected)}
          onMakePrimary={() =>
            replaceList(api.makePrimarySchedule(selected.id), () => `${selected.name} is now your primary schedule.`).then((e) => e && setError(e))
          }
          onDelete={async () => {
            const e = await replaceList(api.deleteSchedule(selected.id), () => `Deleted ${selected.name}.`)
            if (!e) {
              setDirty(false)
              setSelectedId(null)
            }
            return e
          }}
          onReload={onReload}
        />
      )}

      {schedules.length >= 2 && <CompareSchedules schedules={schedules} />}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </div>
  )
}
