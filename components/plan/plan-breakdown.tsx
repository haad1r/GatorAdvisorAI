"use client"

import * as React from "react"
import { BanIcon, CheckIcon, ChevronDownIcon, CircleDashedIcon, HelpCircleIcon, Undo2Icon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { TrackingMap } from "@/components/plan/tracking-map"
import type { BreakdownRequirement, PlanBreakdown } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { requirementAnchor, shortProgramName } from "@/lib/programs-label"

/** Above this many credits a requirement draws a bar; blocks would wrap into a wall. */
const MAX_BLOCKS = 40

/**
 * The plan by requirement. Every credit is a block: done in ink, being taken
 * now in orange, planned in blue, and a dashed red gap for what nothing covers.
 * The numbers are the API's; this only draws them.
 */
export function PlanBreakdownView({ breakdown, onPutBack }: { breakdown: PlanBreakdown; onPutBack: (courseCode: string) => void }) {
  // A link from the degree audit ("#bd-…") opens that requirement.
  React.useEffect(() => {
    const row = window.location.hash.startsWith("#bd-") ? document.getElementById(window.location.hash.slice(1)) : null
    if (!row) return
    row.querySelector("details")!.open = true
    row.scrollIntoView({ block: "center" })
  }, [])

  return (
    <div className="flex flex-col gap-14">
      <Legend />
      {breakdown.programs.map((p) => {
        const rows = p.areas.flatMap((a) => a.requirements)
        const short = rows.reduce((n, r) => n + (r.short ?? 0), 0)
        return (
          <section key={p.id} aria-labelledby={`program-${p.id}`} className="flex flex-col gap-6">
            <ProgramHeader id={`program-${p.id}`} name={p.name} kind={p.kind} credits={p.credits} short={short} />
            {p.areas.map((a) => (
              <div key={a.kind} className="flex flex-col gap-1">
                {p.areas.length > 1 && <h3 className="pb-2 text-sm font-semibold text-muted-foreground">{a.kind === "college" ? "College requirements" : "Major requirements"}</h3>}
                <ul className="flex flex-col border-t border-border">
                  {a.requirements.map((r) => (
                    <RequirementRow key={r.id} requirement={r} onPutBack={onPutBack} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )
      })}

      {breakdown.genEd.length > 0 && (
        <section aria-labelledby="plan-gened" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="plan-gened" className="text-lg font-semibold">
              Gen Ed
            </h2>
            <p className="max-w-prose text-sm text-muted-foreground">The most any of your programs asks for.</p>
          </div>
          <ul className="flex flex-col border-t border-border">
            {breakdown.genEd.map((r) => (
              <RequirementRow key={r.id} requirement={r} onPutBack={onPutBack} />
            ))}
          </ul>
        </section>
      )}

      {breakdown.tracking.map((t) => (
        <TrackingMap key={t.programId} tracking={t} label={breakdown.tracking.length > 1 ? shortProgramName(t.programName) : undefined} />
      ))}

      {breakdown.removedElsewhere.length > 0 && (
        <section aria-labelledby="plan-removed-other" className="flex flex-col gap-2">
          <h2 id="plan-removed-other" className="text-base font-semibold">
            Also removed
          </h2>
          <p className="text-sm text-muted-foreground">Later courses may need these.</p>
          <ul className="flex flex-wrap gap-2">
            {breakdown.removedElsewhere.map((code) => (
              <li key={code}>
                <PutBack code={code} onPutBack={onPutBack} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Legend() {
  const keys = [
    { label: "Done", className: "bg-track-done" },
    { label: "Taking now", className: "bg-primary" },
    { label: "Planned", className: "bg-brand-blue/35 dark:bg-brand-blue/45" },
    { label: "Not planned", className: "border border-dashed border-destructive" },
  ]
  return (
    <ul aria-label="What the blocks mean" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
      {keys.map((k) => (
        <li key={k.label} className="flex items-center gap-2">
          <span aria-hidden="true" className={cn("size-3 rounded-[3px]", k.className)} />
          {k.label}
        </li>
      ))}
      <li className="text-muted-foreground">One block is one credit.</li>
    </ul>
  )
}

function ProgramHeader({
  id,
  name,
  kind,
  credits,
  short,
}: {
  id: string
  name: string
  kind: "major" | "minor" | "certificate"
  credits: PlanBreakdown["programs"][number]["credits"]
  short: number
}) {
  const pct = (n: number) => `${credits.needed ? (n / credits.needed) * 100 : 0}%`
  const parts = [
    credits.inProgress && `${credits.inProgress} taking now`,
    credits.planned && `${credits.planned} planned`,
    short && `${short} not planned yet`,
  ].filter(Boolean) as string[]
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-lg font-semibold text-brand-blue">
          {name}
        </h2>
        <p className="text-sm text-muted-foreground">{kind === "major" ? "Major" : kind === "minor" ? "Minor" : "Certificate"}</p>
      </div>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-5xl leading-none font-semibold tracking-[-0.04em] tabular-nums sm:text-6xl">{credits.done}</span>
        <span className="text-lg text-muted-foreground">{credits.needed === null ? "credits done" : `of ${credits.needed} credits done`}</span>
      </p>
      {/* No bar without a real total: there's nothing to draw a share of. */}
      {credits.needed !== null && (
        <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-track">
          <span className="h-full bg-track-done" style={{ width: pct(credits.done) }} />
          <span className="h-full bg-primary" style={{ width: pct(credits.inProgress) }} />
          <span className="h-full bg-brand-blue/35 dark:bg-brand-blue/45" style={{ width: pct(credits.planned) }} />
          {short > 0 && <span className="h-full rounded-r-full border-2 border-dashed border-destructive" style={{ width: pct(short) }} />}
        </div>
      )}
      {parts.length > 0 && <p className="text-[15px] text-muted-foreground">{sentence(parts)}.</p>}
    </div>
  )
}

const sentence = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`)

const STATUS = {
  done: { icon: CheckIcon, className: "text-event-lab", text: () => "Done" },
  covered: { icon: CircleDashedIcon, className: "text-brand-blue", text: () => "In your plan" },
  short: { icon: BanIcon, className: "text-destructive", text: (r: BreakdownRequirement) => `${r.short} ${r.short === 1 ? "credit" : "credits"} not planned` },
  unknown: { icon: HelpCircleIcon, className: "text-muted-foreground", text: () => "Check with your advisor" },
} as const

function RequirementRow({ requirement: r, onPutBack }: { requirement: BreakdownRequirement; onPutBack: (courseCode: string) => void }) {
  const status = STATUS[r.status]
  const have = r.done + r.inProgress + r.planned
  const amount = r.needed.credits === null ? `${have} credits` : `${Math.min(have, r.needed.credits)} of ${r.needed.credits}`
  return (
    <li id={requirementAnchor(r.id)} className="border-b border-border">
      <details className="group" open={r.removed.length > 0 || undefined}>
        <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-3 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{r.name}</span>
            {r.status !== "done" && (
              <span className={cn("flex items-center gap-1.5 text-sm", status.className)}>
                <status.icon aria-hidden="true" className="size-4 shrink-0" />
                {status.text(r)}
              </span>
            )}
          </span>
          <span className="flex items-center gap-3">
            {r.status === "done" ? (
              <span className={cn("flex items-center gap-1.5 text-sm font-semibold", status.className)}>
                <status.icon aria-hidden="true" className="size-4 shrink-0" />
                Done
              </span>
            ) : (
              <span className="text-sm tabular-nums text-muted-foreground">
                {amount}
                <span className="sr-only"> credits</span>
              </span>
            )}
            <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </span>
          <CreditBlocks requirement={r} />
        </summary>
        <div className="flex flex-col gap-3 pb-4">
          {r.note && <p className="max-w-prose text-sm text-muted-foreground">{r.note}</p>}
          {r.courses.length > 0 ? (
            <ul className="flex flex-col">
              {r.courses.map((c, i) => (
                <li key={`${c.courseCode ?? c.label}-${i}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5 text-sm">
                  <span className={cn(c.courseCode && "font-mono font-semibold")}>{c.courseCode ? formatCourseCode(c.courseCode) : c.label}</span>
                  <span className="text-muted-foreground">
                    {c.state === "done" ? `Done${c.term ? `, ${c.term}` : ""}` : c.state === "now" ? "Taking now" : c.term ? `Planned for ${c.term}` : "Counted from your other program"}, {c.credits} cr
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            !r.note && <p className="text-sm text-muted-foreground">Nothing counted or planned for this yet.</p>
          )}
          {r.removed.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-sm">You removed {sentence(r.removed.map(formatCourseCode))} from this.</p>
              <ul className="flex flex-wrap gap-2">
                {r.removed.map((code) => (
                  <li key={code}>
                    <PutBack code={code} onPutBack={onPutBack} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </details>
    </li>
  )
}

/** One block per credit, grouped by course, so a gap reads as a count. */
function CreditBlocks({ requirement: r }: { requirement: BreakdownRequirement }) {
  const groups: { key: string; credits: number; className: string }[] = [
    ...r.courses.map((c, i) => ({
      key: `${c.state}-${c.courseCode ?? c.label}-${i}`,
      credits: c.credits,
      className: c.state === "done" ? "bg-track-done" : c.state === "now" ? "bg-primary" : "bg-brand-blue/35 dark:bg-brand-blue/45",
    })),
  ]
  // Credits the audit counts without a course listed here (a waiver) still show as done.
  const listedDone = r.courses.filter((c) => c.state === "done").reduce((n, c) => n + c.credits, 0)
  if (r.done > listedDone) groups.unshift({ key: "done-unlisted", credits: r.done - listedDone, className: "bg-track-done" })
  if (r.short) groups.push({ key: "gap", credits: r.short, className: "border border-dashed border-destructive" })
  const total = groups.reduce((n, g) => n + g.credits, 0)
  if (total === 0) return null
  if (total > MAX_BLOCKS)
    return (
      <span aria-hidden="true" className="col-span-2 flex h-2 overflow-hidden rounded-full bg-track">
        {groups.map((g) => (
          <span key={g.key} className={cn("h-full", g.className)} style={{ width: `${(g.credits / total) * 100}%` }} />
        ))}
      </span>
    )
  return (
    <span aria-hidden="true" className="col-span-2 flex flex-wrap gap-x-1.5 gap-y-1">
      {groups.map((g) => (
        <span key={g.key} className="flex gap-0.5">
          {Array.from({ length: Math.round(g.credits) }, (_, i) => (
            <span key={i} className={cn("size-4 rounded-[3px] sm:size-5 sm:rounded-sm", g.className)} />
          ))}
        </span>
      ))}
    </span>
  )
}

function PutBack({ code, onPutBack }: { code: string; onPutBack: (courseCode: string) => void }) {
  return (
    <Button variant="outline" className="h-10" onClick={() => onPutBack(code)}>
      <Undo2Icon aria-hidden="true" />
      Put back {formatCourseCode(code)}
    </Button>
  )
}
