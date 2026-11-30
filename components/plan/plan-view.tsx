"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, CheckIcon, HelpCircleIcon, LockIcon, LockOpenIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { WhatIf } from "@/components/plan/what-if"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, PlanCourse, PlanOffering, PlanRequest, PlanResponse, PlanView as Plan, PlanWhy } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatCourseCode } from "@/lib/format"
import { MAX_CREDIT_CAP, termIndex } from "@/lib/plan"

const WHY: Record<PlanWhy, string> = {
  requirement: "Requirement",
  prerequisite: "Prerequisite",
  corequisite: "Corequisite",
  tracking: "Critical Tracking",
  locked: "Your choice",
  placeholder: "Hours to choose",
}

/* Words and an icon, never color alone: an offering nobody confirmed must never look confirmed. */
const OFFERING: Record<PlanOffering, { label: string; icon: typeof CheckIcon }> = {
  confirmed: { label: "In that term's schedule", icon: CheckIcon },
  historical: { label: "Offered in past terms, not yet scheduled", icon: HelpCircleIcon },
  unconfirmed: { label: "Offering unknown", icon: HelpCircleIcon },
}

export function PlanView() {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getPlan(), [api])
  const { state, retry } = useLoad<PlanResponse>(fetcher)

  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") {
    if (state.error.code === "NOT_FOUND")
      return <EmptyState size="lg" title="A plan needs your major" description={state.error.message} />
    return <LoadFailed error={state.error} onRetry={retry} />
  }
  return <Planner key={state.data.saved?.version ?? 0} initial={state.data} onReload={retry} />
}

function Planner({ initial, onReload }: { initial: PlanResponse; onReload: () => void }) {
  const api = useApi()
  const [saved, setSaved] = React.useState(initial.saved)
  const [request, setRequest] = React.useState<PlanRequest>(initial.saved?.request ?? initial.defaults)
  const [plan, setPlan] = React.useState(initial.plan)
  /** The choices the shown plan was built from. */
  const [built, setBuilt] = React.useState<PlanRequest | null>(initial.saved?.request ?? null)
  const [pending, setPending] = React.useState<"build" | "save" | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [announce, setAnnounce] = React.useState("")

  const outdated = built !== null && JSON.stringify(built) !== JSON.stringify(request)
  const unsaved = plan !== null && (saved === null || saved.stale || JSON.stringify(saved.request) !== JSON.stringify(request))
  const targets = initial.termOptions.includes(request.targetTerm) ? initial.termOptions : [...initial.termOptions, request.targetTerm].sort((a, b) => termIndex(a) - termIndex(b))

  async function build(next: PlanRequest, done: string) {
    setRequest(next)
    setError(null)
    setPending("build")
    const result = await api.generatePlan(next)
    setPending(null)
    if (!result.ok) return setError(result.error)
    setPlan(result.data)
    setBuilt(next)
    setAnnounce(done)
  }

  async function save() {
    setError(null)
    setPending("save")
    const result = await api.savePlan(saved?.version ?? 0, request)
    setPending(null)
    if (!result.ok) return setError(result.error)
    setSaved(result.data.saved)
    setPlan(result.data.plan)
    setBuilt(request)
    setAnnounce("Plan saved.")
  }

  const lock = (courseCode: string, term: string) =>
    build({ ...request, locks: [...request.locks.filter((l) => l.courseCode !== courseCode), { courseCode, term }] }, `${formatCourseCode(courseCode)} locked to ${term}.`)
  const unlock = (courseCode: string) =>
    build({ ...request, locks: request.locks.filter((l) => l.courseCode !== courseCode) }, `${formatCourseCode(courseCode)} unlocked.`)

  const fieldErrors = Object.values(error?.fieldErrors ?? {}).flatMap((m) => m ?? [])

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="plan-choices" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-4 lg:px-6 lg:py-5">
        <h2 id="plan-choices" className="text-base font-semibold lg:text-lg">
          Your choices
        </h2>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            build(request, "Plan updated.")
          }}
          className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="plan-target">Graduate by</Label>
            <NativeSelect id="plan-target" value={request.targetTerm} onChange={(e) => setRequest({ ...request, targetTerm: e.target.value })}>
              {targets.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="plan-cap">Most credits per term</Label>
            <NativeSelect id="plan-cap" value={String(request.creditCap)} aria-describedby="plan-cap-note" onChange={(e) => setRequest({ ...request, creditCap: Number(e.target.value) })}>
              {Array.from({ length: MAX_CREDIT_CAP }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
          </div>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-primary" checked={request.summer} onChange={(e) => setRequest({ ...request, summer: e.target.checked })} />
            Plan summer terms
          </label>
          <Button type="submit" disabled={pending !== null}>
            {pending === "build" ? "Planning…" : plan ? "Update plan" : "Build my plan"}
          </Button>
        </form>
        <p id="plan-cap-note" className="text-xs text-muted-foreground">
          15 credits is our starting point, not a UF rule. Choose what suits you.
        </p>
        {request.locks.length > 0 && (
          <ul aria-label="Locked courses" className="flex flex-wrap gap-2">
            {request.locks.map((l) => (
              <li key={l.courseCode}>
                <Button variant="outline" size="sm" disabled={pending !== null} onClick={() => unlock(l.courseCode)}>
                  <LockOpenIcon aria-hidden="true" />
                  Unlock {formatCourseCode(l.courseCode)} ({l.term})
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      {error &&
        (error.code === "STALE_WRITE" ? (
          <Alert variant="destructive">
            <AlertTitle>{toErrorPanel(error).title}</AlertTitle>
            <AlertDescription>
              <p>{error.message}</p>
              <Button variant="outline" size="sm" className="mt-2" onClick={onReload}>
                Load the saved plan
              </Button>
            </AlertDescription>
          </Alert>
        ) : fieldErrors.length ? (
          <Alert variant="destructive">
            <AlertTitle>{error.message}</AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-5">
                {fieldErrors.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : (
          <ErrorPanel {...toErrorPanel(error)} />
        ))}

      {!plan ? (
        <EmptyState title="No plan yet" description="Choose when you want to graduate, then build your plan." />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {plan.program.name} · {plan.credits.earned} credits earned, {plan.credits.inProgress} in progress, {plan.credits.planned} planned
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm" aria-live="polite">
                {outdated ? "Choices changed: update the plan" : saved?.stale ? "Your courses changed since you saved" : unsaved ? "Not saved" : "Saved"}
              </p>
              <Button onClick={save} disabled={!unsaved || outdated || pending !== null}>
                {pending === "save" ? "Saving…" : "Save plan"}
              </Button>
            </div>
          </div>
          <PlanResult plan={plan} busy={pending !== null} onLock={lock} onUnlock={unlock} />
        </>
      )}

      <p className="text-sm">
        See what&apos;s still open in your <Link href="/audit" className="text-brand-blue underline underline-offset-4">degree audit</Link>.
      </p>

      <WhatIf request={request} />
    </div>
  )
}

function PlanResult({ plan, busy, onLock, onUnlock }: { plan: Plan; busy: boolean; onLock: (code: string, term: string) => void; onUnlock: (code: string) => void }) {
  const feasible = plan.status === "feasible"
  return (
    <>
      {!feasible && (
        <section aria-labelledby="plan-blocked" className="flex flex-col gap-2 rounded-xl border border-brand-orange/70 bg-brand-orange/10 px-5 py-4">
          <h2 id="plan-blocked" className="flex items-center gap-2 text-base font-semibold lg:text-lg">
            <AlertTriangleIcon aria-hidden="true" className="size-5" />
            No workable plan with these choices
          </h2>
          <p className="text-sm">This is common, especially for new students without AP or placement credit, because early tracking deadlines often assume it. Here is what stands in the way:</p>
          <ul className="list-disc pl-5 text-sm">
            {plan.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <p className="text-sm">Try a later graduation term, more credits per term or summer terms, add any exam or transfer credit on the Import page, and talk to your advisor. The terms below show what could be placed.</p>
        </section>
      )}

      <section aria-labelledby="plan-terms" className="flex flex-col gap-3">
        <h2 id="plan-terms" className="text-base font-semibold lg:text-lg">
          {feasible ? "Your terms" : "What could be placed"}
        </h2>
        <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plan.terms.map((t) => (
            <li key={t.term} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold">{t.term}</h3>
                <span className="text-xs text-muted-foreground">
                  {t.credits} of {t.creditCap} credits
                </span>
              </div>
              {t.courses.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing planned.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {t.courses.map((c, i) => (
                    <CourseItem key={`${c.courseCode ?? c.label}-${i}`} course={c} term={t.term} busy={busy} onLock={onLock} onUnlock={onUnlock} />
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>

      {plan.unplaced.length > 0 && (
        <Notes id="plan-unplaced" title="Not placed" items={plan.unplaced.map((u) => (u.reasons.length ? `${u.label}: ${u.reasons.join(" ")}` : u.label))} />
      )}
      {plan.issues.length > 0 && (
        <Notes id="plan-warnings" title="Warnings" items={plan.issues.map((i) => `${i.severity === "error" ? "Problem" : "Check"}${i.term ? ` (${i.term})` : ""}: ${i.message}`)} />
      )}
      {plan.assumptions.length > 0 && <Notes id="plan-assumes" title="This plan assumes" items={plan.assumptions} />}
      <Notes id="plan-excludes" title="Not included in any plan" items={plan.notIncluded} />
    </>
  )
}

function CourseItem({ course: c, term, busy, onLock, onUnlock }: { course: PlanCourse; term: string; busy: boolean; onLock: (code: string, term: string) => void; onUnlock: (code: string) => void }) {
  const { label: offering, icon: Icon } = OFFERING[c.offering]
  return (
    <li className="rounded-lg border border-border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {c.courseCode ? (
              <Link href={`/courses/${c.courseCode.toLowerCase()}`} className="text-brand-blue underline-offset-4 hover:underline">
                {formatCourseCode(c.courseCode)}
              </Link>
            ) : (
              c.label
            )}{" "}
            <span className="font-normal text-muted-foreground">· {c.credits} cr</span>
          </p>
          {c.title && <p className="text-xs">{c.title}</p>}
        </div>
        {c.courseCode && (
          <Button
            variant="ghost"
            size="icon"
            className="size-10 shrink-0"
            disabled={busy}
            aria-label={c.locked ? `Unlock ${formatCourseCode(c.courseCode)}` : `Lock ${formatCourseCode(c.courseCode)} to ${term}`}
            onClick={() => (c.locked ? onUnlock(c.courseCode!) : onLock(c.courseCode!, term))}
          >
            {c.locked ? <LockIcon aria-hidden="true" /> : <LockOpenIcon aria-hidden="true" />}
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        <span className="rounded-full border border-border px-2 py-0.5">{WHY[c.why]}</span>
        {c.locked && <span className="ml-2 font-medium text-foreground">Locked</span>}
        {c.deadline && <span className="ml-2">Due by {c.deadline}</span>}
      </p>
      {c.fills.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Counts toward {c.fills.join(", ")}</p>}
      {c.courseCode && (
        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          {offering}
        </p>
      )}
      {c.notes.map((n) => (
        <p key={n} className="mt-1 text-xs text-muted-foreground">
          {n}
        </p>
      ))}
    </li>
  )
}

function Notes({ id, title, items }: { id: string; title: string; items: string[] }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-sm font-semibold">
        {title}
      </h2>
      <ul className="list-disc pl-5 text-sm text-muted-foreground">
        {items.map((item, i) => (
          <li key={`${item}-${i}`}>{item}</li>
        ))}
      </ul>
    </section>
  )
}

/* Shown on /preview. */
export { PlanResult }
