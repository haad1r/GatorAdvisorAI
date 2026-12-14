"use client"

import * as React from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { EmptyState } from "@/components/feedback/empty-state"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { TrackingMap } from "@/components/plan/tracking-map"
import type { DegreeAudit, PlanView, RequirementResult, TrackingProgram } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { planItems } from "@/lib/audit-plan-items"
import { programsLabel } from "@/lib/programs-label"
import { AuditGuide } from "./audit-guide"
import { NeedsYou } from "./needs-you"
import { RequirementCard, Sources } from "./requirements"
import { ProgressBar, Stat } from "./stats"

/* Degree audit (#21). Every value comes from the API; this screen only displays it. */
export function AuditView() {
  const api = useApi()
  const audit = useLoad(React.useCallback(() => api.getAudit(), [api]))
  const tracking = useLoad(React.useCallback(() => api.getTracking(), [api]))
  // Extra: the plan says what's still unplanned; without it the audit still shows.
  const plan = useLoad(React.useCallback(() => api.getPlan(), [api]))
  const dismissals = useLoad(React.useCallback(() => api.getAuditDismissals(), [api]))
  const [keys, setKeys] = React.useState<string[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  if (audit.state.kind === "loading") return <LoadingBlock />
  if (audit.state.kind === "error") return <LoadFailed error={audit.state.error} onRetry={audit.retry} />

  const data = audit.state.data
  const hidden = new Set(keys ?? (dismissals.state.kind === "ok" ? dismissals.state.data.keys : []))
  const all = [...(plan.state.kind === "ok" ? planItems(plan.state.data.plan) : []), ...data.items].sort((a, b) => Number(a.kind === "warning") - Number(b.kind === "warning"))
  const programs = tracking.state.kind === "ok" ? (tracking.state.data.programs ?? []) : []

  async function dismiss(key: string, dismissed: boolean) {
    const before = [...hidden]
    setError(null)
    setKeys(dismissed ? [...before, key] : before.filter((k) => k !== key))
    const r = await api.setAuditDismissal({ key, dismissed })
    if (r.ok) setKeys(r.data.keys)
    else {
      setKeys(before)
      setError(r.error.message)
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <Summary audit={data} tracking={programs} />
      {dismissals.state.kind === "loading" || plan.state.kind === "loading" ? (
        <LoadingBlock />
      ) : (
        <NeedsYou
          items={all.filter((i) => i.kind === "fix" || i.stays || !hidden.has(i.key))}
          dismissed={all.filter((i) => i.kind === "warning" && !i.stays && hidden.has(i.key))}
          error={error}
          onDismiss={(key) => void dismiss(key, true)}
          onRestore={(key) => void dismiss(key, false)}
        />
      )}
      <Requirements
        audit={data}
        plan={plan.state.kind === "ok" ? plan.state.data.plan : null}
        tracking={
          tracking.state.kind === "loading" ? (
            <LoadingBlock />
          ) : tracking.state.kind === "error" ? (
            <LoadFailed error={tracking.state.error} onRetry={tracking.retry} />
          ) : null
        }
        programs={programs}
      />
    </div>
  )
}

function Summary({ audit, tracking }: { audit: DegreeAudit; tracking: TrackingProgram[] }) {
  return (
    <section aria-labelledby="audit-summary" className="flex items-start gap-3">
      <h2 id="audit-summary" className="sr-only">
        {programsLabel(audit.programs)}
      </h2>
      <div className="flex min-w-0 flex-1 flex-wrap items-end gap-x-12 gap-y-6">
        {audit.programs.map((p) => {
          const taking = audit.requirements.filter((r) => r.programId === p.id && r.category !== "gen_ed" && r.status === "in_progress").length
          const share = (n: number) => (p.requirementsTotal ? Math.round((n / p.requirementsTotal) * 100) : 0)
          return (
            <div key={p.id} className="flex w-full max-w-60 flex-col gap-2">
              <p className="text-sm font-semibold text-brand-blue">
                {p.name} {p.kind}
              </p>
              <p className="flex items-baseline gap-x-2">
                <span className="text-5xl leading-none font-semibold tracking-[-0.04em] tabular-nums">{p.requirementsDone}</span>
                <span className="text-muted-foreground">
                  of {p.requirementsTotal} done{taking > 0 && `, ${taking} in progress`}
                </span>
              </p>
              <ProgressBar percent={share(p.requirementsDone)} inProgress={share(taking)} label={`${p.name} requirements`} showLabel={false} />
            </div>
          )
        })}
        <dl className="flex gap-x-8">
          {audit.gpa.map((g) => (
            <Stat key={g.kind} term="UF GPA" value={g.value != null ? g.value.toFixed(2) : "—"} note={g.note} />
          ))}
        </dl>
      </div>
      <AuditGuide audit={audit} tracking={tracking} />
    </section>
  )
}

function Requirements({
  audit,
  plan,
  tracking,
  programs,
}: {
  audit: DegreeAudit
  plan: PlanView | null
  /** The loading or error state for Critical Tracking; null once it's in. */
  tracking: React.ReactNode
  programs: TrackingProgram[]
}) {
  const [chosen, setTab] = React.useState<string | null>(null)
  const [hideDone, setHideDone] = React.useState(false)
  const hideId = React.useId()
  const ordered = [...audit.programs].sort((a, b) => Number(a.kind !== "major") - Number(b.kind !== "major"))
  const tabs = [...ordered.map((p) => ({ value: p.id, label: p.name })), { value: "gen_ed", label: "Gen Ed" }, { value: "tracking", label: "Critical Tracking" }]
  const tab = chosen ?? tabs[0].value

  return (
    <section aria-labelledby="audit-results" className="flex flex-col gap-4">
      <h2 id="audit-results" className="sr-only">
        Requirements
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Requirement type" className="flex flex-wrap gap-0.5 rounded-3xl bg-muted p-1">
          {tabs.map(({ value, label }) => (
            <Button
              key={value}
              variant="ghost"
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                "h-9 rounded-full px-4 text-[15px] text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent",
                tab === value && "bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(14,21,37,0.08)] hover:bg-background dark:hover:bg-background"
              )}
            >
              {label}
            </Button>
          ))}
        </div>
        {tab !== "tracking" && (
          <div className="ml-auto flex min-h-10 items-center gap-2">
            <label htmlFor={hideId} className="text-sm text-muted-foreground">
              Hide done
            </label>
            <Switch id={hideId} checked={hideDone} onCheckedChange={setHideDone} />
          </div>
        )}
      </div>

      {tab === "tracking" ? (
        (tracking ?? <Tracking programs={programs} plan={plan} />)
      ) : (
        <>
          <RequirementList audit={audit} rows={audit.requirements.filter((r) => (tab === "gen_ed" ? r.category === "gen_ed" : r.programId === tab && r.category !== "gen_ed"))} hideDone={hideDone} />
          {tab === "gen_ed" && <GenEdAreas genEd={audit.genEd} />}
        </>
      )}
    </section>
  )
}

function RequirementList({ audit, rows, hideDone }: { audit: DegreeAudit; rows: RequirementResult[]; hideDone: boolean }) {
  if (rows.length === 0) return <EmptyState title="No requirements to show" description="Your program has no requirements of this type." />
  const shown = hideDone ? rows.filter((r) => r.status !== "met") : rows
  if (shown.length === 0) return <EmptyState title="All done here" description="Every requirement in this list is met." />
  const titleOf = (id: string) => audit.requirements.find((r) => r.id === id)?.title ?? id
  return (
    <ul className="flex flex-col border-t border-border">
      {shown.map((r) => (
        <li key={`${r.programId}/${r.id}`} className="border-b border-border">
          <RequirementCard
            requirement={r}
            sharedWith={(code) => audit.sharedCourses.find((s) => s.courseCode === code)?.requirementIds.filter((id) => id !== r.id).map(titleOf) ?? []}
          />
        </li>
      ))}
    </ul>
  )
}

/** UF Gen Ed credit by area, from each course's catalog designation; UF's per-area totals aren't in our data, so no verdict. */
function GenEdAreas({ genEd }: { genEd: DegreeAudit["genEd"] }) {
  return (
    <section aria-labelledby="gen-ed-areas" className="flex flex-col gap-3 pt-4">
      <h3 id="gen-ed-areas" className="text-base font-semibold">
        Credit by area
      </h3>
      {genEd.floridaAA && <p className="text-sm">Your Florida AA meets UF&apos;s General Education requirement.</p>}
      <ul className="flex flex-wrap gap-2 text-sm">
        {genEd.areas.map((a) => (
          <li
            key={a.area}
            title={a.courses.join(", ") || undefined}
            className={cn("rounded-full border px-3 py-1.5", a.credits || a.inProgress ? "border-border" : "border-dashed border-input text-muted-foreground")}
          >
            {a.label}{" "}
            <span className="font-semibold tabular-nums">{a.credits}</span>
            {a.inProgress > 0 && <span className="text-muted-foreground tabular-nums"> + {a.inProgress} now</span>}
          </li>
        ))}
        <li className="px-1 py-1.5 text-muted-foreground">{genEd.writingWords.toLocaleString()} writing words</li>
      </ul>
    </section>
  )
}

function Tracking({ programs, plan }: { programs: TrackingProgram[]; plan: PlanView | null }) {
  const shown = programs.filter((p) => p.milestones.length > 0)
  if (shown.length === 0) return <EmptyState title="No Critical Tracking for your program" description="Your program has no tracking milestones." />
  return (
    <div className="flex flex-col gap-10">
      {shown.map((p) => {
        // The plan's map also says which planned courses are due at each stop.
        const planned = plan?.breakdown.tracking.find((t) => t.programId === p.programId)
        const tracking = planned ?? {
          programId: p.programId,
          programName: p.programName,
          nextDeadline: p.nextDeadline?.id ?? null,
          milestones: p.milestones.map((m) => ({ id: m.id, semester: m.semester, dueTerm: m.deadlineTerm, description: m.description, status: m.status, reason: m.reason, plannedIn: [] })),
        }
        return (
          <div key={p.programId} className="flex flex-col gap-3">
            <TrackingMap tracking={tracking} label={shown.length > 1 ? p.programName : undefined} titled={false} />
            <Sources sources={p.milestones[0].sources} />
          </div>
        )
      })}
    </div>
  )
}

/* Shown on /preview. */
export { RequirementCard, Sources }
