"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { cn } from "cn"
import { WrenchIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { PlanSettings } from "@/components/plan/plan-settings"
import { PlanSummary } from "@/components/plan/plan-summary"
import { PlanYears, type CourseActions, type MoveMode } from "@/components/plan/plan-years"
import { ClassDetailsDialog } from "@/components/classes/class-details-dialog"
import { PlanChecks } from "@/components/plan/plan-checks"
import { PlanBreakdownView } from "@/components/plan/plan-breakdown"
import { AddCourseDialog, CourseDetailsDialog, MoveConfirmDialog, SwapDialog } from "@/components/plan/plan-dialogs"
import { ProgramFit } from "@/components/plan/program-fit"
import { PlanTabs, type TabActions } from "@/components/plan/plan-tabs"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, PlanCourse, PlanHistoryTerm, PlanMoveChoices, PlanRequest, PlanResponse, PlanView as PlanData } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatCourseCode } from "@/lib/format"
import { dropCard, holdOf, moveAll, withSummer, withoutSummer } from "@/lib/plan-optimistic"
import { fixRequest } from "@/lib/plan-fix"
import { drainSaves } from "@/lib/plan-saves"

/** How long to wait after a change before saving, so a few quick clicks save once. */
const SAVE_DELAY_MS = 400

export function PlanView() {
  const api = useApi()
  // Which tab is open; undefined is the main plan. A response from creating or changing plans is shown as is.
  // "/plan?plan=<id>" (from New plan) opens that tab; the address then goes back to plain /plan.
  const asked = useSearchParams().get("plan") ?? undefined
  const [open, setOpen] = React.useState<{ id?: string; data?: PlanResponse; nonce: number }>(() => ({ id: asked, nonce: 0 }))
  React.useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.searchParams.has("plan")) return
    url.searchParams.delete("plan")
    window.history.replaceState(null, "", `${url.pathname}${url.search}`)
  }, [])
  const fetcher = React.useCallback(async () => {
    if (open.data) return { ok: true as const, data: open.data }
    const asked = await api.getPlan(open.id)
    // A plan deleted since (in another tab, or the link it was opened from) opens the main plan instead.
    return !asked.ok && asked.error.code === "NOT_FOUND" && open.id ? api.getPlan() : asked
  }, [api, open])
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
const EDITING_KEY = "plan-editing"
type View = "schedule" | "breakdown"

type Dialog =
  | { kind: "class"; course: PlanCourse; term: { code: string; name: string } }
  | { kind: "add"; term: string; forHours?: { group: string; name: string } }
  | { kind: "swap" | "details"; course: PlanCourse; term: string }
  | { kind: "taken"; course: PlanHistoryTerm["courses"][number]; term: PlanHistoryTerm }
  | { kind: "confirm"; title: string; issues: string[]; verb: string; locks: Lock[]; message: string }
  | null

type Lock = { courseCode: string; term: string }

/**
 * Every change saves the plan on the server. Moving, swapping, adding or
 * removing a class keeps every other class where it is (`hold`); settings and
 * Fix plan plan again from scratch. Saves run one at a time; changes made while
 * one is running are saved together after it.
 */
function Planner({ initial, onReload, onShow }: { initial: PlanResponse; onReload: () => void; onShow: (id?: string, data?: PlanResponse) => void }) {
  const api = useApi()
  const [plans, setPlans] = React.useState(initial.plans)
  const [activeId, setActiveId] = React.useState(initial.saved?.id ?? null)
  const planId = React.useRef(initial.saved?.id)
  const [tabBusy, setTabBusy] = React.useState(false)
  const [request, setRequest] = React.useState<PlanRequest>(initial.saved?.request ?? initial.defaults)
  const [plan, setPlan] = React.useState(initial.plan)
  // The last plan the server sent. Changes show at once and go back to this if the save fails.
  const confirmed = React.useRef(initial.plan)
  const preview = (edit: (p: PlanData) => PlanData) => setPlan((now) => now && edit(now))
  const [status, setStatus] = React.useState<SaveStatus>(initial.saved && !initial.saved.stale ? "saved" : "saving")
  const [error, setError] = React.useState<ApiError | null>(null)
  const [announce, setAnnounce] = React.useState("")
  const [dialog, setDialog] = React.useState<Dialog>(null)
  const graded = React.useRef(false)
  const grading = React.useRef<Promise<unknown> | null>(null)
  // Mounted only after the plan loads in the browser, so the address bar can be read here.
  // Settings and the longer summary only show while editing; the choice is kept on this device.
  const [editing, setEditingState] = React.useState(() => {
    // Storage can be blocked or full; the choice is only a convenience.
    try {
      return window.localStorage.getItem(EDITING_KEY) === "true"
    } catch {
      return false
    }
  })
  const setEditing = React.useCallback((on: boolean) => {
    setEditingState(on)
    try {
      window.localStorage.setItem(EDITING_KEY, String(on))
    } catch {}
  }, [])
  const [view, setView] = React.useState<View>(() => (new URLSearchParams(window.location.search).get("view") === "breakdown" ? "breakdown" : "schedule"))
  const [justRemoved, setJustRemoved] = React.useState<{ code: string; unlocks: number; registeredIn: string | null } | null>(null)
  // A registered course moved or swapped in the plan: the registration itself is changed in ONE.UF.
  const [registration, setRegistration] = React.useState<string | null>(null)
  const [moving, setMoving] = React.useState<{ course: PlanCourse; term: string; choices: PlanMoveChoices | null } | null>(null)
  // The last move, swap or fix, with the plan before it, so it can be undone.
  const [undoable, setUndoable] = React.useState<{ message: string; before: PlanRequest } | null>(null)

  const version = React.useRef(initial.saved?.version ?? 0)
  const [rebuilt, setRebuilt] = React.useState(!!initial.saved?.stale)
  const savedRequest = React.useRef<PlanRequest | null>(initial.saved?.request ?? null)
  const unsaved = React.useRef<PlanRequest | null>(null)
  const queued = React.useRef<PlanRequest | null>(null)
  const running = React.useRef(false)
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const flush = React.useCallback(async () => {
    if (running.current) return
    running.current = true
    try {
      await drainSaves<PlanRequest, PlanResponse>({
        take: () => {
          const next = queued.current
          queued.current = null
          if (next) setStatus("saving")
          return next
        },
        send: (next) => api.savePlan(version.current, next, planId.current),
        confirm: (next, data) => {
          version.current = data.saved?.version ?? version.current
          planId.current = data.saved?.id ?? planId.current
          setActiveId(planId.current ?? null)
          setPlans(data.plans)
          confirmed.current = data.plan
          savedRequest.current = next
          unsaved.current = null
        },
        done: (data) => {
          setError(null)
          setPlan(data.plan)
          setStatus("saved")
        },
        // Show what the server has again, settings included; "Try saving again" resends the change.
        fail: (next, failure) => {
          unsaved.current = queued.current ?? next
          // Nothing below still describes what's on screen.
          setUndoable(null)
          setJustRemoved(null)
          setRegistration(null)
          queued.current = null
          clearTimeout(timer.current)
          setError(failure)
          setStatus("failed")
          setPlan(confirmed.current)
          setRequest(savedRequest.current ?? initial.defaults)
        },
      })
    } finally {
      running.current = false
    }
  }, [api, initial])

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
    // Courses changed since this was saved: plan it again rather than hold classes in place.
    if (!initial.saved || initial.saved.stale) save({ ...(initial.saved?.request ?? initial.defaults), hold: undefined }, 0)
    return () => clearTimeout(timer.current)
  }, [initial, save])

  function chooseView(next: View) {
    setView(next)
    const url = new URL(window.location.href)
    if (next === "breakdown") url.searchParams.set("view", "breakdown")
    else url.searchParams.delete("view")
    window.history.replaceState(null, "", `${url.pathname}${url.search}`)
  }

  function change(next: PlanRequest, message: string) {
    setJustRemoved(null)
    setRegistration(null)
    setUndoable(null)
    setRequest(next)
    setAnnounce(message)
    setStatus("saving")
    save(next)
  }

  /** A change to one class: everything else stays where it is. */
  const keep = (next: PlanRequest, changed: string[], message: string, also: Lock[] = []) =>
    change({ ...next, hold: plan ? [...holdOf(plan, next, changed), ...also] : next.hold }, message)
  /** A setting: plan again from scratch around the student's own choices. */
  const replan = (next: PlanRequest, message: string) => change({ ...next, hold: undefined }, message)

  /** Pin these classes where they go, keep the rest in place, and show it at once. */
  function place(locks: Lock[], message: string, course: PlanCourse, from: string) {
    const before = request
    const placed = locks.reduce((r, l) => withSummer(withLock(r, l.courseCode, l.term), l.term), request)
    const next = plan ? withoutSummer(placed, moveAll(plan, locks), from) : placed
    keep(next, locks.map((l) => l.courseCode), message)
    preview((p) => moveAll(p, locks))
    setMoving(null)
    setUndoable({ message, before })
    const code = formatCourseCode(course.courseCode!)
    const to = locks.find((l) => l.courseCode === course.courseCode)?.term
    if (course.registered && to) setRegistration(`${code} is now in ${to} in this plan. You're still registered for it in ${from}: change that in ONE.UF.`)
  }

  function startMoving(course: PlanCourse, term: string) {
    setMoving({ course, term, choices: null })
    setAnnounce(`Moving ${formatCourseCode(course.courseCode!)}. Pick a class to swap with, or Add here in a term.`)
    void api.planMoveOptions(request, course.courseCode!).then((result) => {
      if (!result.ok) {
        setMoving(null)
        setError(result.error)
        return
      }
      setMoving((now) => (now && now.course.courseCode === course.courseCode ? { ...now, choices: result.data } : now))
    })
  }

  const moveMode: MoveMode | undefined = moving
    ? {
        courseCode: moving.course.courseCode!,
        from: moving.term,
        terms: moving.choices && new Map(moving.choices.options.map((o) => [o.term, o])),
        swaps: moving.choices && new Map(moving.choices.swaps.map((o) => [o.courseCode, o])),
        onAdd: (option) => {
          const code = formatCourseCode(moving.course.courseCode!)
          const message = `${code} moved to ${option.term}.`
          if (option.ok) return place(option.locks, message, moving.course, moving.term)
          setDialog({ kind: "confirm", title: `Move ${code} to ${option.term}?`, issues: option.issues, verb: "Move", locks: option.locks, message })
        },
        onSwap: (option) => {
          const code = formatCourseCode(moving.course.courseCode!)
          const other = formatCourseCode(option.courseCode)
          const message = `${code} and ${other} swapped.`
          if (option.ok) return place(option.locks, message, moving.course, moving.term)
          setDialog({ kind: "confirm", title: `Swap ${code} and ${other}?`, issues: option.issues, verb: "Swap", locks: option.locks, message })
        },
      }
    : undefined

  const banner = React.useRef<HTMLDivElement>(null)
  const movingCode = moving?.course.courseCode
  React.useEffect(() => {
    // After the menu that started the move has put focus back on its button.
    if (movingCode) requestAnimationFrame(() => banner.current?.focus())
  }, [movingCode])
  const stopMoving = React.useCallback(() => {
    if (!movingCode) return
    setMoving(null)
    const label = `Change ${formatCourseCode(movingCode)}`
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)?.focus())
  }, [movingCode])

  // Esc leaves move mode, unless a dialog is open (it closes first).
  React.useEffect(() => {
    if (!moving) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !dialog) stopMoving()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [moving, dialog, stopMoving])

  const fix = plan ? fixRequest(request, plan) : null
  function runFix() {
    if (!fix) return
    const before = request
    change(fix.request, fix.message)
    setUndoable({ message: fix.message, before })
  }

  function retry() {
    // No unsaved change: the error came from loading where a class could move.
    const next = unsaved.current ?? request
    setError(null)
    setRequest(next)
    setStatus("saving")
    save(next, 0)
  }

  // Moving a course chosen for credits to choose keeps it counted for them.
  const withLock = (r: PlanRequest, courseCode: string, term: string, forHours?: string): PlanRequest => {
    const kept = forHours ?? r.locks.find((l) => l.courseCode === courseCode)?.forHours
    return { ...r, locks: [...r.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term, ...(kept && { forHours: kept }) }] }
  }

  const actions: CourseActions = {
    onAdd: (term, forHours) => setDialog({ kind: "add", term, forHours }),
    onMove: (course, term) => startMoving(course, term),
    onUnpin: (code) => keep({ ...request, locks: request.locks.filter((l) => l.courseCode !== code) }, [code], `The planner will place ${formatCourseCode(code)}.`),
    onSwap: (course, term) => setDialog({ kind: "swap", course, term }),
    onDetails: (course, term) => setDialog({ kind: "details", course, term }),
    onTaken: (course, term) => setDialog({ kind: "taken", course, term }),
    onClass: (course, term) => setDialog({ kind: "class", course, term: { code: term.code!, name: term.term } }),
    onRemove: (course, term) => {
      const code = course.courseCode!
      const locks = request.locks.filter((l) => l.courseCode !== code)
      const prefer = (request.prefer ?? []).filter((c) => c !== code)
      // A course the student added fills nothing, so it just goes; anything else leaves a gap to see.
      const added = course.locked && course.requirement === "Your pick"
      const removed = added ? (request.removed ?? []) : [...new Set([...(request.removed ?? []), code])]
      const needs = course.unlocks ? ` ${course.unlocks} later ${course.unlocks === 1 ? "course needs" : "courses need"} it first.` : ""
      const next = plan ? withoutSummer({ ...request, locks, prefer, removed }, dropCard(plan, code), term) : { ...request, locks, prefer, removed }
      keep(next, [code], `${formatCourseCode(code)} removed.${needs}`)
      preview((p) => dropCard(p, code))
      if (!added) setJustRemoved({ code, unlocks: course.unlocks, registeredIn: course.registered ? term : null })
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
    onDuplicate: () => tabAction(() => api.createPlan({ copyFrom: planId.current }), "A copy of this plan is open."),
    onRename: (id, name) => tabAction(() => api.updatePlan(id, { name }), `Plan renamed to ${name}.`),
    onMakeMain: (id) => tabAction(() => api.updatePlan(id, { primary: true }), "This is now your main plan."),
    onDelete: (id) => tabAction(() => api.deletePlan(id), "Plan deleted."),
  }

  const putBack = (code: string) => keep({ ...request, removed: (request.removed ?? []).filter((c) => c !== code) }, [code], `${formatCourseCode(code)} is back in your plan.`)
  const updating = status === "saving"
  const termOptions = initial.termOptions

  return (
    <div className="flex flex-col gap-10">
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      <PlanTabs plans={plans} active={activeId} busy={tabBusy} actions={tabActions} editing={editing} onEditing={setEditing} />

      {plan ? (
        <PlanSummary plan={plan} request={request} status={status} onChange={replan} editing={editing} />
      ) : (
        <LoadingBlock />
      )}

      {error && <SaveError error={error} onRetry={retry} onDismiss={() => setError(null)} onReload={onReload} />}
      {rebuilt && !error && (
        <Alert>
          <AlertTitle>Your plan was out of date, so it was planned again</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            <p>Classes you placed yourself stayed. Check where the others landed.</p>
            <Button variant="outline" onClick={() => setRebuilt(false)}>
              Dismiss
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {plan && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ViewSwitch view={view} onChange={chooseView} />
            {fix && !moving && (
              <Button variant="outline" className="h-10" onClick={runFix} disabled={updating}>
                <WrenchIcon aria-hidden="true" />
                Fix plan
              </Button>
            )}
          </div>

          {undoable && (
            <div role="status" className="-mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-muted px-5 py-3 text-sm">
              <p className="flex-1 font-medium">{undoable.message}</p>
              <Button variant="outline" className="h-10" onClick={() => change(undoable.before, "Undone.")}>
                Undo
              </Button>
            </div>
          )}

          {justRemoved && (
            <div className="-mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-destructive/30 bg-destructive/5 px-5 py-3 text-sm">
              <p className="flex-1">
                <span className="font-semibold">{formatCourseCode(justRemoved.code)} removed from this plan.</span>{" "}
                {justRemoved.registeredIn ? (
                  <>
                    You&apos;re still registered for it in {justRemoved.registeredIn}: drop it in ONE.UF, and remove it on the{" "}
                    <Link href="/import" className="font-medium underline underline-offset-4">
                      Import page
                    </Link>{" "}
                    so your audit stops counting it.
                  </>
                ) : justRemoved.unlocks ? (
                  `${justRemoved.unlocks} later ${justRemoved.unlocks === 1 ? "course needs" : "courses need"} it first; they're marked in red.`
                ) : (
                  "Its requirement now shows the gap in Breakdown."
                )}
              </p>
              <Button variant="outline" className="h-10" onClick={() => putBack(justRemoved.code)}>
                Put it back
              </Button>
            </div>
          )}

          {registration && (
            <p role="status" className="-mt-4 rounded-xl border border-border bg-attention px-5 py-3 text-sm text-attention-foreground">
              {registration}
            </p>
          )}

          {view === "schedule" ? (
            <>
              {editing && <PlanSettings request={request} plan={plan} termOptions={termOptions} firstTerm={initial.firstTerm} onChange={replan} />}
              {moving && (
                <div ref={banner} tabIndex={-1} className="outline-none focus-visible:ring-3 focus-visible:ring-ring sticky top-[4.5rem] z-30 -mb-4 flex items-center gap-3 rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-md lg:top-2">
                  <p className="flex-1">
                    <span className="font-semibold">Moving {formatCourseCode(moving.course.courseCode!)}.</span>{" "}
                    {moving.choices ? "Tap a class to swap, or Add here. Outlined spots break nothing." : "Finding good spots…"}
                  </p>
                  <Button variant="secondary" className="h-10" onClick={stopMoving}>
                    <XIcon aria-hidden="true" />
                    Cancel
                  </Button>
                </div>
              )}
              <section aria-labelledby="plan-terms" className={updating ? "opacity-60 transition-opacity motion-reduce:transition-none" : undefined} aria-busy={updating}>
                <h2 id="plan-terms" className="sr-only">
                  Your terms
                </h2>
                <PlanYears plan={plan} actions={actions} editing={editing} moving={moveMode} />
              </section>
              <PlanChecks plan={plan} problemsOnly />
            </>
          ) : (
            <div id="plan-breakdown" className={updating ? "opacity-60 transition-opacity motion-reduce:transition-none" : undefined} aria-busy={updating}>
              <PlanBreakdownView breakdown={plan.breakdown} onPutBack={putBack} />
            </div>
          )}

          {view === "breakdown" && (
            <>
              <PlanChecks plan={plan} />
              <ProgramFit
                request={request}
                onChange={replan}
                onNewPlan={(programId) =>
                  tabAction(() => api.createPlan({ copyFrom: planId.current, addProgram: programId }), "New plan made with that program added.")
                }
              />
            </>
          )}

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
            keep(withLock(request, code, dialog.term, dialog.forHours?.group), [code], `${formatCourseCode(code)} added to ${dialog.term}${forName}.`)
          }}
        />
      )}
      {dialog?.kind === "confirm" && moving && (
        <MoveConfirmDialog
          title={dialog.title}
          issues={dialog.issues}
          verb={dialog.verb}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null)
            place(dialog.locks, dialog.message, moving.course, moving.term)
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
            // A registration is pinned to its term, so swapping it out also takes it out of the plan.
            const removed = dialog.course.registered ? [...new Set([...(request.removed ?? []), old])] : request.removed
            keep(
              { ...request, prefer, removed, locks: request.locks.filter((l) => l.courseCode !== old) },
              [old, code],
              `${formatCourseCode(code)} instead of ${formatCourseCode(old)}.`,
              // The new course takes the old one's place.
              dialog.course.registered ? [] : [{ courseCode: code, term: dialog.term }]
            )
            if (dialog.course.registered)
              setRegistration(`${formatCourseCode(code)} replaces ${formatCourseCode(old)} in this plan. You're still registered for ${formatCourseCode(old)} in ${dialog.term}: change that in ONE.UF.`)
          }}
        />
      )}
      {dialog?.kind === "class" && (
        <ClassDetailsDialog
          courseCode={dialog.course.courseCode!}
          title={dialog.course.title}
          term={dialog.term}
          detail={dialog.course.details}
          onClose={() => setDialog(null)}
          onSaved={(detail) => {
            const code = dialog.course.courseCode!
            setDialog(null)
            const withDetail = (p: PlanData) => ({ ...p, terms: p.terms.map((t) => (t.code === dialog.term.code ? { ...t, courses: t.courses.map((c) => (c.courseCode === code ? { ...c, details: detail } : c)) } : t)) })
            preview(withDetail)
            if (confirmed.current) confirmed.current = withDetail(confirmed.current)
            setAnnounce(detail ? `${formatCourseCode(code)} saved.` : `${formatCourseCode(code)} cleared.`)
          }}
        />
      )}
      {dialog?.kind === "details" && <CourseDetailsDialog course={dialog.course} term={dialog.term} onClose={() => setDialog(null)} />}
      {dialog?.kind === "taken" && (
        <ClassDetailsDialog
          courseCode={dialog.course.courseCode}
          title={dialog.course.title}
          term={{ code: dialog.term.code, name: dialog.term.term }}
          detail={dialog.course.details}
          published={dialog.term.published}
          grade={{
            value: dialog.course.grade,
            // Transfer credit has no UF grade to change.
            save: !dialog.course.transfer
              ? (grade) => {
                  const run = api.saveGrade({ term: dialog.term.term, courseCode: dialog.course.courseCode, grade }).then((result) => {
                    if (result.ok) graded.current = true
                    return result
                  })
                  grading.current = run
                  return run
                }
              : undefined,
          }}
          onClose={() => {
            setDialog(null)
            // A new grade changes the record, so the plan comes back from the server with it, once any save in flight is done.
            void (grading.current ?? Promise.resolve()).then(() => {
              grading.current = null
              if (!graded.current) return
              graded.current = false
              tabAction(() => api.getPlan(planId.current), `${formatCourseCode(dialog.course.courseCode)} grade saved.`)
            })
          }}
          onSaved={(detail) => {
            const { course, term } = dialog
            setDialog(null)
            const withDetail = (p: PlanData) => ({ ...p, history: p.history.map((t) => (t.term === term.term ? { ...t, courses: t.courses.map((c) => (c.courseCode === course.courseCode ? { ...c, details: detail } : c)) } : t)) })
            preview(withDetail)
            if (confirmed.current) confirmed.current = withDetail(confirmed.current)
            // A new grade changes the record, so the plan comes back from the server with it.
            if (graded.current) {
              graded.current = false
              tabAction(() => api.getPlan(planId.current), `${formatCourseCode(course.courseCode)} saved.`)
            } else setAnnounce(`${formatCourseCode(course.courseCode)} saved.`)
          }}
        />
      )}
    </div>
  )
}

/** Two ways to read one plan: term by term, or by requirement. */
function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const options: [View, string][] = [
    ["schedule", "Schedule"],
    ["breakdown", "Breakdown"],
  ]
  return (
    <div role="group" aria-label="Show the plan as" className="flex self-start rounded-full bg-muted p-1">
      {options.map(([value, label]) => (
        <Button
          key={value}
          variant="ghost"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
          className={cn(
            "h-10 rounded-full px-5 text-[15px]",
            view === value ? "bg-background font-semibold text-foreground shadow-sm hover:bg-background" : "text-muted-foreground"
          )}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

function SaveError({ error, onRetry, onDismiss, onReload }: { error: ApiError; onRetry: () => void; onDismiss: () => void; onReload: () => void }) {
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
          <Button variant="outline" onClick={onDismiss}>
            Dismiss
          </Button>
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
