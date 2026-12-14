"use client"

import * as React from "react"
import { AlertTriangleIcon, CheckIcon, ClockIcon, HelpCircleIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"
import type { BreakdownMilestone, PlanBreakdown, TrackingStatus } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"

const DOT: Record<TrackingStatus, { icon: typeof CheckIcon; className: string }> = {
  met: { icon: CheckIcon, className: "bg-track-done text-background" },
  at_risk: { icon: AlertTriangleIcon, className: "bg-attention text-attention-foreground ring-1 ring-attention-foreground/40" },
  not_met: { icon: XIcon, className: "bg-destructive text-background" },
  upcoming: { icon: ClockIcon, className: "bg-background text-muted-foreground ring-1 ring-input" },
  unknown: { icon: HelpCircleIcon, className: "border border-dashed border-input bg-background text-muted-foreground" },
}

/**
 * Critical Tracking as a line of semesters. On wide screens the stops sit in
 * a row and one opens below (the next deadline first); on phones every stop is
 * listed down the line with its details.
 */
export function TrackingMap({
  tracking,
  label,
  titled = true,
}: {
  tracking: PlanBreakdown["tracking"][number]
  label?: string
  /** False where the page already says "Critical Tracking". */
  titled?: boolean
}) {
  const [chosen, setChosen] = React.useState(tracking.nextDeadline ?? tracking.milestones[0]?.id ?? null)
  const bySemester = [...new Set(tracking.milestones.map((m) => m.semester))].map((semester) => ({
    semester,
    milestones: tracking.milestones.filter((m) => m.semester === semester),
  }))
  const open = tracking.milestones.find((m) => m.id === chosen)
  const openSemester = bySemester.find((s) => s.milestones.some((m) => m.id === chosen))
  const headingId = `tracking-${tracking.programId}`

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-5">
      {titled ? (
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-lg font-semibold">
            Critical Tracking
          </h2>
          {label && <p className="text-sm text-muted-foreground">{label}</p>}
        </div>
      ) : (
        <>
          <h2 id={headingId} className="sr-only">
            Critical Tracking{label && `, ${label}`}
          </h2>
          {label && (
            <p aria-hidden="true" className="font-semibold">
              {label}
            </p>
          )}
        </>
      )}

      {/* Wide screens: one row of stops, details for the chosen semester below. */}
      <div className="hidden flex-col gap-5 lg:flex">
        <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${bySemester.length}, minmax(0, 1fr))` }}>
          <span aria-hidden="true" className="absolute top-5 right-[calc(50%/var(--n))] left-[calc(50%/var(--n))] h-0.5 bg-border" style={{ ["--n" as string]: bySemester.length }} />
          {bySemester.map((s) => {
            const worst = worstOf(s.milestones)
            const next = s.milestones.some((m) => m.id === tracking.nextDeadline)
            const selected = openSemester?.semester === s.semester
            return (
              <li key={s.semester} className="relative flex flex-col items-center">
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setChosen(s.milestones[0].id)}
                  className="flex min-h-10 flex-col items-center gap-2 rounded-lg px-2 pb-2 outline-none focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <Dot status={worst} next={next} selected={selected} />
                  <span className={cn("text-sm font-semibold", selected && "text-brand-blue")}>Semester {s.semester}</span>
                  <span className="text-xs text-muted-foreground">by {s.milestones[0].dueTerm}</span>
                  {next && <span className="text-xs font-medium text-brand-orange-text">Next deadline</span>}
                </button>
              </li>
            )
          })}
        </ol>
        {openSemester && open && (
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-card px-6 py-5" aria-live="polite">
            <p className="text-sm text-muted-foreground">
              Semester {openSemester.semester}, due by the end of {open.dueTerm}
            </p>
            <ul className="flex flex-col gap-4">
              {openSemester.milestones.map((m) => (
                <MilestoneDetail key={m.id} milestone={m} />
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Phones: the line runs down the page. */}
      <ol className="flex flex-col lg:hidden">
        {bySemester.map((s, i) => {
          const next = s.milestones.some((m) => m.id === tracking.nextDeadline)
          return (
            <li key={s.semester} className="grid grid-cols-[2.5rem_1fr] gap-x-3">
              <div className="flex flex-col items-center">
                <Dot status={worstOf(s.milestones)} next={next} selected={false} />
                {i < bySemester.length - 1 && <span aria-hidden="true" className="w-0.5 flex-1 bg-border" />}
              </div>
              <div className="flex flex-col gap-3 pb-8">
                <p className="pt-2 text-sm">
                  <span className="font-semibold">Semester {s.semester}</span>
                  <span className="text-muted-foreground">, by {s.milestones[0].dueTerm}</span>
                  {next && <span className="ml-2 text-xs font-medium text-brand-orange-text">Next deadline</span>}
                </p>
                <ul className="flex flex-col gap-4">
                  {s.milestones.map((m) => (
                    <MilestoneDetail key={m.id} milestone={m} />
                  ))}
                </ul>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

const ORDER: TrackingStatus[] = ["not_met", "at_risk", "unknown", "upcoming", "met"]
const worstOf = (ms: BreakdownMilestone[]) => ORDER.find((s) => ms.some((m) => m.status === s)) ?? "unknown"

function Dot({ status, next, selected }: { status: TrackingStatus; next: boolean; selected: boolean }) {
  const { icon: Icon, className } = DOT[status]
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative z-10 flex size-10 items-center justify-center rounded-full",
        className,
        next && "ring-3 ring-primary ring-offset-2 ring-offset-background",
        selected && !next && "ring-2 ring-brand-blue ring-offset-2 ring-offset-background"
      )}
    >
      <Icon className="size-4" />
    </span>
  )
}

function MilestoneDetail({ milestone: m }: { milestone: BreakdownMilestone }) {
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="max-w-prose font-medium">{m.description}</p>
        <ResultStatusBadge status={m.status} />
      </div>
      {m.reason && <p className="max-w-prose text-sm text-muted-foreground">{m.reason}</p>}
      {m.plannedIn.length > 0 && (
        <ul className="flex flex-wrap gap-2 pt-1">
          {m.plannedIn.map((c) => (
            <li
              key={c.courseCode}
              className={cn(
                "rounded-full px-3 py-1 text-xs",
                c.late ? "bg-destructive/10 font-medium text-destructive" : "bg-brand-blue/10 text-foreground"
              )}
            >
              <span className="font-mono font-semibold">{formatCourseCode(c.courseCode)}</span> planned for {c.term}
              {c.late && ", after the deadline"}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
