"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { PlanSettings } from "@/components/plan/plan-settings"
import { PlanSummary } from "@/components/plan/plan-summary"
import { PlanYears, type CourseActions } from "@/components/plan/plan-years"
import { PlanChecks } from "@/components/plan/plan-checks"
import { AddCourseDialog, CourseDetailsDialog, MoveDialog, SwapDialog } from "@/components/plan/plan-dialogs"
import { ProgramFit } from "@/components/plan/program-fit"
import { PlanTabs, type TabActions } from "@/components/plan/plan-tabs"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, PlanCourse, PlanRequest, PlanResponse } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatCourseCode } from "@/lib/format"

/** How long to wait after a change before saving, so a few quick clicks save once. */
const SAVE_DELAY_MS = 400

export function PlanView() {
  const api = useApi()
  // Which tab is open; undefined is the main plan. A response from creating or changing plans is shown as is.
  const [open, setOpen] = React.useState<{ id?: string; data?: PlanResponse; nonce: number }>({ nonce: 0 })
  const fetcher = React.useCallback(
    () => (open.data ? Promise.resolve({ ok: true as const, data: open.data }) : api.getPlan(open.id)),
    [api, open]
  )
  const { state, retry } = useLoad<PlanResponse>(fetcher)
  const show = React.useCallback((id?: string, data?: PlanResponse) => setOpen((o) => ({ id, data, nonce: o.nonce + 1 })), [])

  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") {
    if (state.error.code === "NOT_FOUND" && open.id) return <LoadFailed error={state.error} onRetry={() => show()} />
    if (state.error.code === "NOT_FOUND") return <EmptyState size="lg" title="A plan needs your major" description={state.error.message} />
    return <LoadFailed error={state.error} onRetry={retry} />
  }
  return <Planner key={`${state.data.saved?.id ?? "new"}-${open.nonce}`} initial={state.data} onReload={retry} onShow={show} />
}

export type SaveStatus = "saving" | "saved" | "failed"

type Dialog =
  | { kind: "add"; term: string; forHours?: { group: string; name: string } }
  | { kind: "move" | "swap" | "details"; course: PlanCourse; term: string }
  | null

/**
 * Every change rebuilds the plan on the server and saves it. Saves run one at
 * a time; changes made while one is running are saved together after it.
 */
function Planner({ initial, onReload, onShow }: { initial: PlanResponse; onReload: () => void; onShow: (id?: string, data?: PlanResponse) => void }) {
  const api = useApi()
  const [plans, setPlans] = React.useState(initial.plans)
  const [activeId, setActiveId] = React.useState(initial.saved?.id ?? null)
  const planId = React.useRef(initial.saved?.id)
  const [tabBusy, setTabBusy] = React.useState(false)
  const [request, setRequest] = React.useState<PlanRequest>(initial.saved?.request ?? initial.defaults)
  const [plan, setPlan] = React.useState(initial.plan)
  const [status, setStatus] = React.useState<SaveStatus>(initial.saved && !initial.saved.stale ? "saved" : "saving")
  const [error, setError] = React.useState<ApiError | null>(null)
  const [announce, setAnnounce] = React.useState("")
  const [dialog, setDialog] = React.useState<Dialog>(null)

  const version = React.useRef(initial.saved?.version ?? 0)
  const [lastSaved, setLastSaved] = React.useState<PlanRequest | null>(initial.saved?.request ?? null)
  const queued = React.useRef<PlanRequest | null>(null)
  const running = React.useRef(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const flush = React.useCallback(async () => {
    if (running.current) return
    running.current = true
    try {
      while (queued.current) {
        const next = queued.current
        queued.current = null
        setStatus("saving")
        const result = await api.savePlan(version.current, next, planId.current)
        if (!result.ok) {
          setError(result.error)
          setStatus("failed")
          return
        }
        version.current = result.data.saved?.version ?? version.current
        planId.current = result.data.saved?.id ?? planId.current
        setActiveId(planId.current ?? null)
        setPlans(result.data.plans)
        setLastSaved(next)
        if (queued.current) continue
        setError(null)
        setPlan(result.data.plan)
        setStatus("saved")
      }
    } finally {
      running.current = false
    }
  }, [api])

  const save = React.useCallback(
    (next: PlanRequest, wait = SAVE_DELAY_MS) => {
      queued.current = next
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), wait)
    },
    [flush]
  )

  // A first visit, or a plan made before the student's courses changed, is built and saved straight away.
  React.useEffect(() => {
    if (!initial.saved || initial.saved.stale) save(initial.saved?.request ?? initial.defaults, 0)
    return () => clearTimeout(timer.current)
  }, [initial, save])

  function change(next: PlanRequest, message: string) {
    setRequest(next)
    setAnnounce(message)
    setStatus("saving")
    save(next)
  }

  function undo() {
    if (!lastSaved) return
    setError(null)
    change(lastSaved, "Back to your last saved plan.")
  }

  // Moving a course chosen for credits to choose keeps it counted for them.
  const withLock = (r: PlanRequest, courseCode: string, term: string, forHours?: string): PlanRequest => {
    const kept = forHours ?? r.locks.find((l) => l.courseCode === courseCode)?.forHours
    return { ...r, locks: [...r.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term, ...(kept && { forHours: kept }) }] }
  }

  const actions: CourseActions = {
    onAdd: (term, forHours) => setDialog({ kind: "add", term, forHours }),
    onMove: (course, term) => setDialog({ kind: "move", course, term }),
    onSwap: (course, term) => setDialog({ kind: "swap", course, term }),
    onDetails: (course, term) => setDialog({ kind: "details", course, term }),
    onUnpin: (code) => change({ ...request, locks: request.locks.filter((l) => l.courseCode !== code) }, `The planner will place ${formatCourseCode(code)}.`),
    onRemove: (course) => {
      const code = course.courseCode!
      const locks = request.locks.filter((l) => l.courseCode !== code)
      if (course.removable) return change({ ...request, locks }, `${formatCourseCode(code)} removed from your plan.`)
      const prefer = (request.prefer ?? []).filter((c) => c !== code)
      change({ ...request, locks, prefer, avoid: [...new Set([...(request.avoid ?? []), code])] }, `${formatCourseCode(code)} removed. Another course fills ${course.requirement ?? "its requirement"}.`)
    },
  }

  // Tab actions wait for pending saves: switching away mid-save would drop that change.
  const pending = () => !!queued.current || running.current
  async function tabAction(run: () => Promise<{ ok: true; data: PlanResponse } | { ok: false; error: ApiError }>, message: string) {
    if (pending()) return setAnnounce("Wait for your plan to save, then try again.")
    setTabBusy(true)
    const result = await run()
    setTabBusy(false)
    if (!result.ok) return setError(result.error)
    setAnnounce(message)
    onShow(result.data.saved?.id, result.data)
  }

  const tabActions: TabActions = {
    onOpen: (id) => {
      if (pending()) return setAnnounce("Wait for your plan to save, then try again.")
      onShow(id)
    },
    onNew: () => tabAction(() => api.createPlan({ copyFrom: planId.current }), "New plan made from this one."),
    onRename: (id, name) => tabAction(() => api.updatePlan(id, { name }), `Plan renamed to ${name}.`),
    onMakeMain: (id) => tabAction(() => api.updatePlan(id, { primary: true }), "This is now your main plan."),
    onDelete: (id) => tabAction(() => api.deletePlan(id), "Plan deleted."),
  }

  const updating = status === "saving"
  const termOptions = initial.termOptions

  return (
    <div className="flex flex-col gap-10">
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <PlanTabs plans={plans} active={activeId} busy={tabBusy} actions={tabActions} />

      {plan ? (
        <PlanSummary plan={plan} request={request} status={status} onChange={change} />
      ) : (
        <LoadingBlock />
      )}

      <PlanSettings request={request} plan={plan} termOptions={termOptions} onChange={change} />

      {error && <SaveError error={error} onRetry={() => save(request, 0)} onUndo={lastSaved ? undo : null} onReload={onReload} />}

      {plan && (
        <>
          <section aria-labelledby="plan-terms" className={updating ? "opacity-60 transition-opacity motion-reduce:transition-none" : undefined} aria-busy={updating}>
            <h2 id="plan-terms" className="sr-only">
              Your terms
            </h2>
            <PlanYears plan={plan} actions={actions} />
          </section>

          {(request.avoid ?? []).length > 0 && (
            <section aria-labelledby="plan-removed" className="flex flex-col gap-2">
              <h2 id="plan-removed" className="text-base font-semibold">
                Courses you removed
              </h2>
              <p className="text-sm text-muted-foreground">The planner fills their requirements with other courses. Put one back to let it be chosen again.</p>
              <ul className="flex flex-wrap gap-2">
                {request.avoid!.map((code) => (
                  <li key={code}>
                    <Button
                      variant="outline"
                      onClick={() => change({ ...request, avoid: request.avoid!.filter((c) => c !== code) }, `${formatCourseCode(code)} can be chosen again.`)}
                    >
                      Put back {formatCourseCode(code)}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <PlanChecks plan={plan} />

          <ProgramFit
            request={request}
            onChange={change}
            onNewPlan={(programId) =>
              tabAction(() => api.createPlan({ copyFrom: planId.current, addProgram: programId }), "New plan made with that program added.")
            }
          />

          <p className="text-sm text-muted-foreground">
            <Link href="/audit" className="text-brand-orange-text underline-offset-4 hover:underline">
              See what&apos;s still open in your degree audit
            </Link>
          </p>
        </>
      )}

      {dialog?.kind === "add" && (
        <AddCourseDialog
          term={dialog.term}
          forHours={dialog.forHours}
          request={request}
          plan={plan}
          onClose={() => setDialog(null)}
          onAdd={(code) => {
            setDialog(null)
            const forName = dialog.forHours ? ` for ${dialog.forHours.name}` : ""
            change(withLock(request, code, dialog.term, dialog.forHours?.group), `${formatCourseCode(code)} added to ${dialog.term}${forName}.`)
          }}
        />
      )}
      {dialog?.kind === "move" && (
        <MoveDialog
          course={dialog.course}
          from={dialog.term}
          request={request}
          onClose={() => setDialog(null)}
          onMove={(term) => {
            setDialog(null)
            change(withLock(request, dialog.course.courseCode!, term), `${formatCourseCode(dialog.course.courseCode!)} moved to ${term}.`)
          }}
        />
      )}
      {dialog?.kind === "swap" && (
        <SwapDialog
          course={dialog.course}
          onClose={() => setDialog(null)}
          onSwap={(code) => {
            setDialog(null)
            const old = dialog.course.courseCode!
            const prefer = [code, ...(request.prefer ?? []).filter((c) => c !== code && c !== old)]
            change(
              { ...request, prefer, locks: request.locks.filter((l) => l.courseCode !== old) },
              `${formatCourseCode(code)} instead of ${formatCourseCode(old)}.`
            )
          }}
        />
      )}
      {dialog?.kind === "details" && <CourseDetailsDialog course={dialog.course} term={dialog.term} onClose={() => setDialog(null)} />}
    </div>
  )
}

function SaveError({ error, onRetry, onUndo, onReload }: { error: ApiError; onRetry: () => void; onUndo: (() => void) | null; onReload: () => void }) {
  if (error.code === "STALE_WRITE")
    return (
      <Alert>
        <AlertTitle>Your plan changed somewhere else</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          <p>It was saved from another tab or device. Load that version to keep going.</p>
          <Button variant="outline" onClick={onReload}>
            Load the latest plan
          </Button>
        </AlertDescription>
      </Alert>
    )
  const fields = Object.values(error.fieldErrors ?? {}).flatMap((m) => m ?? [])
  if (fields.length)
    return (
      <Alert variant="destructive">
        <AlertTitle>That change wasn&apos;t saved</AlertTitle>
        <AlertDescription className="flex flex-col items-start gap-2">
          <ul className="list-disc pl-5">
            {fields.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          {onUndo && (
            <Button variant="outline" onClick={onUndo}>
              Undo the change
            </Button>
          )}
        </AlertDescription>
      </Alert>
    )
  return (
    <div className="flex flex-col items-start gap-2">
      <ErrorPanel {...toErrorPanel(error)} />
      <Button variant="outline" onClick={onRetry}>
        Try saving again
      </Button>
    </div>
  )
}
