"use client"

import * as React from "react"
import Link from "next/link"
import { cn } from "cn"
import { CheckIcon } from "lucide-react"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { ContinuePlanning, TopRecommendations } from "./dashboard-cards"
import { TermClasses } from "./term-classes"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"
import type { DegreeAudit, PlanResponse, PlanView, Profile } from "@/lib/api/types"
import { planItems } from "@/lib/audit-plan-items"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { reviewCount } from "@/lib/coursework"
import { formatCourseCode } from "@/lib/format"
import { programsLabel } from "@/lib/programs-label"
import { termOrder } from "@/lib/onboarding"
import { formatTime, meetingsOn, todayInGainesville } from "@/lib/schedule"
import { weekdayOf } from "@/lib/schedules"
import { shortTerm, termsBetween } from "@/lib/terms"

/*
 * Dashboard (#21): the student's path to graduation, what needs attention,
 * and today's classes. Nothing is predicted.
 */
export function DashboardView() {
  const [today] = React.useState(() => todayInGainesville())
  return (
    <div className="flex flex-col gap-12 lg:gap-14">
      <PathSection />
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-14">
        <NextUpSection />
        <TodaySection today={today} />
      </div>
      <div className="grid gap-12 lg:grid-cols-2 lg:gap-14">
        <TopRecommendations />
        <ContinuePlanning />
      </div>
    </div>
  )
}

const linkClass =
  "shrink-0 rounded-sm text-sm font-semibold text-brand-orange-text outline-none hover:underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring"

/* A bigger hit area around a standalone link, without moving anything. */
const standaloneLink = cn(linkClass, "relative after:absolute after:-inset-x-1 after:-inset-y-2.5")

function SectionHead({ id, title, link }: { id: string; title: string; link?: { href: string; label: string } }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {link && (
        <Link href={link.href} className={standaloneLink}>
          {link.label}
        </Link>
      )}
    </div>
  )
}

/* ---------- path to graduation ---------- */

export type TermBar = {
  term: string
  state: "done" | "now" | "planned"
  credits: number | null
  /** Future terms only: the saved plan's courses for it, or null when nothing is planned. */
  plan: { credits: number; courses: string[] } | null
}

function PathSection() {
  const api = useApi()
  const profile = useLoad(React.useCallback(() => api.getProfile(), [api]))
  const audit = useLoad(React.useCallback(() => api.getAudit(), [api]))
  // Optional: without a saved plan the later bars just say "Not planned yet".
  const plan = useLoad(React.useCallback(() => api.getPlan(), [api]))
  const [active, setActive] = React.useState<string | null>(null)
  const chart = React.useRef<HTMLDivElement>(null)
  const panel = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActive(null)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const within = (node: EventTarget | null) => node instanceof Node && (chart.current?.contains(node) || panel.current?.contains(node))
  // The chart and the classes under it are one area: leaving both goes back to normal.
  const leave = {
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && !within(e.relatedTarget)) setActive(null)
    },
    onBlur: (e: React.FocusEvent) => {
      if (e.relatedTarget && !within(e.relatedTarget)) setActive(null)
    },
  }

  const failed = [profile, audit].find((l) => l.state.kind === "error")
  const heading = (
    <h2 id="dash-path" className="mb-3 text-lg font-semibold tracking-tight">
      Expected graduation
    </h2>
  )

  return (
    <section aria-labelledby="dash-path">
      {failed && failed.state.kind === "error" ? (
        <>
          {heading}
          <LoadFailed error={failed.state.error} onRetry={failed.retry} />
        </>
      ) : profile.state.kind === "ok" && audit.state.kind === "ok" && plan.state.kind !== "loading" ? (
        (() => {
          const saved = plan.state.kind === "ok" ? plan.state.data : null
          const bars = buildTermBars(profile.state.data, audit.state.data, saved)
          const open = bars.find((b) => b.term === active)
          return (
            <div className="grid items-end xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] xl:gap-x-14">
              <PathSummary profile={profile.state.data} audit={audit.state.data} plan={saved?.plan ?? null} />
              <div ref={chart} {...leave} className="min-w-0 pt-10 xl:pt-0">
                <TermTimeline bars={bars} active={open?.term ?? null} onActivate={setActive} />
              </div>
              {open && (
                <div ref={panel} {...leave} className="pt-8 xl:col-span-2">
                  <TermClasses key={open.term} bar={open} plan={saved} onClose={() => setActive(null)} />
                </div>
              )}
            </div>
          )
        })()
      ) : (
        <>
          {heading}
          <LoadingBlock />
        </>
      )}
    </section>
  )
}

function PathSummary({ profile, audit, plan }: { profile: Profile; audit: DegreeAudit; plan: PlanView | null }) {
  const graduation = profile.expectedGraduation
  const { uf } = audit.credits
  const programs = programsLabel(plan?.programs.length ? plan.programs : [{ name: audit.program.name, kind: "major" }])

  return (
    <div className="flex flex-col items-start gap-3">
      <h2 id="dash-path" className="text-base text-muted-foreground">
        Expected graduation
      </h2>
      <p className="text-[15px] text-muted-foreground">{programs}</p>
      {graduation ? (
        <p className="text-5xl leading-none font-semibold tracking-[-0.04em] sm:text-6xl">{graduation}</p>
      ) : (
        <p className="text-lg">
          Not set yet.{" "}
          <Link href="/settings" className={linkClass}>
            Add it in Settings
          </Link>
        </p>
      )}
      <p className="text-[15px] text-muted-foreground">
        <span className="font-semibold text-foreground">{uf.passed}</span>
        {/* The plan's own total, so only where the degree's total is known too. */}
        {plan && audit.credits.required !== null ? (
          <>
            {" "}
            of <span className="font-semibold text-foreground">{plan.credits.uf.total}</span>
          </>
        ) : null}{" "}
        UF credits done{uf.now > 0 ? `, ${uf.now} in progress` : ""}
      </p>
      <Link href="/audit" className={standaloneLink}>
        View degree audit
      </Link>
    </div>
  )
}

/**
 * One bar per fall and spring term from the student's first to their expected
 * graduation, plus any summer in that span with classes. Past
 * terms: UF credits passed. This term: UF credits being taken. Later terms: the
 * saved plan's, or an empty slot.
 */
function buildTermBars(profile: Profile, audit: DegreeAudit, plan: PlanResponse | null): TermBar[] {
  const planned = new Map((plan?.plan?.terms ?? []).map((t) => [t.term, { credits: t.credits, courses: t.courses.map((c) => (c.courseCode ? formatCourseCode(c.courseCode) : c.label)) }]))
  const credits = new Map(audit.terms.map((t) => [t.term, t]))
  const summers = [...credits.keys(), ...[...planned].filter(([, p]) => p.courses.length).map(([t]) => t)].filter((t) => t.startsWith("Summer"))
  const terms = termsBetween(profile.entryTerm, profile.expectedGraduation, summers)
  const now = termOrder(audit.currentTerm)
  if (now == null) return []

  return terms.map((term) => {
    const order = termOrder(term)!
    // From the API (#49): passed credits per term; a term with no courses passed nothing.
    if (order < now) return { term, state: "done", credits: credits.has(term) ? credits.get(term)!.passed : 0, plan: null }
    if (order === now) return { term, state: "now", credits: audit.credits.uf.now, plan: null }
    return { term, state: "planned", credits: null, plan: planned.get(term) ?? null }
  })
}

export function TermTimeline({ bars, active = null, onActivate }: { bars: TermBar[]; active?: string | null; onActivate?: (term: string | null) => void }) {
  /* Escape closes the open details until the pointer or focus moves to a term again (WCAG 1.4.13). */
  const [dismissed, setDismissed] = React.useState(false)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissed(true)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])
  if (bars.length === 0) return null
  const scale = Math.max(18, ...bars.map((b) => b.credits ?? b.plan?.credits ?? 0))
  const first = bars[0].term
  const last = bars[bars.length - 1].term

  /* Bars share the width, so every term fits without sideways scrolling. Hover, focus or tap one to see its classes. */
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ol aria-label={`Your terms, ${first} to ${last}`} className="flex min-w-0 items-end gap-1 sm:gap-2">
        {bars.map((b, i) => {
          const unknown = b.state === "done" && b.credits == null
          const height = b.state === "planned" ? b.plan?.credits : unknown ? null : b.credits
          const side = i < bars.length / 2 ? "left-0" : "right-0"
          const pct = height == null || (b.state === "planned" && !b.plan) ? null : Math.max(4, (height / scale) * 100)
          const shown = b.state === "planned" ? (b.plan?.credits ?? null) : unknown ? null : b.credits
          const on = active === b.term
          return (
            <li
              key={b.term}
              onPointerEnter={(e) => {
                setDismissed(false)
                if (e.pointerType === "mouse") onActivate?.(b.term)
              }}
              onFocus={() => setDismissed(false)}
              className="group relative flex min-w-0 flex-1 flex-col items-stretch gap-2.5"
            >
              {/* The top strip holds each bar's number, so the details above the chart never cover one. */}
              {(() => {
                const fill = (
                  <div className="relative flex h-full items-end">
                    {shown != null && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute inset-x-0 text-center text-[10px] font-semibold tabular-nums transition-transform duration-200 ease-out group-hover:-translate-y-1 group-focus-within:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 motion-reduce:group-focus-within:translate-y-0 sm:text-xs",
                          b.state === "now" ? "text-brand-blue" : "text-muted-foreground",
                          on && "text-foreground"
                        )}
                        style={{ bottom: `calc(${pct ?? 0}% + 0.25rem)` }}
                      >
                        {shown}
                      </span>
                    )}
                    <div
                      className={cn(
                        "w-full rounded-md transition-[transform,filter] duration-200 ease-out group-hover:-translate-y-1 group-hover:brightness-110 group-focus-within:-translate-y-1 group-focus-within:brightness-110 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 motion-reduce:group-focus-within:translate-y-0",
                        b.state === "done" && !unknown && BAR.done,
                        b.state === "now" && BAR.now,
                        b.state === "planned" && (b.plan ? BAR.planned : cn("h-full", BAR.empty)),
                        unknown && cn("flex h-full items-center justify-center text-sm font-semibold text-foreground", BAR.unknown),
                        active && !on && "opacity-45"
                      )}
                      style={pct == null ? undefined : { height: `${pct}%` }}
                    >
                      {unknown ? "?" : null}
                    </div>
                  </div>
                )
                const box = "flex h-36 flex-col justify-end rounded-md pt-5 outline-none focus-visible:ring-3 focus-visible:ring-ring sm:h-40"
                return onActivate ? (
                  <button
                    type="button"
                    aria-label={termDescription(b)}
                    aria-pressed={on}
                    onFocus={(e) => {
                      if (e.target.matches(":focus-visible")) onActivate(b.term)
                    }}
                    // A mouse has already opened it by hovering; a tap or a key toggles.
                    onClick={(e) => onActivate((e.nativeEvent as PointerEvent).pointerType !== "mouse" && on ? null : b.term)}
                    className={cn(box, "cursor-pointer")}
                  >
                    {fill}
                  </button>
                ) : (
                  <div tabIndex={0} role="img" aria-label={termDescription(b)} className={box}>
                    {fill}
                  </div>
                )
              })()}
              <span
                aria-hidden="true"
                className={cn("flex flex-col items-center gap-0.5 text-[10px] sm:text-xs", b.state === "now" ? "font-semibold text-foreground" : "text-muted-foreground")}
              >
                {b.state === "now" ? "Now" : shortTerm(b.term)}
                {/* Done and planned bars are the same orange, so finished terms are also ticked. */}
                <span className="flex h-3 items-center">{b.state === "done" && !unknown && <CheckIcon className="size-3 stroke-3" />}</span>
              </span>
              <div
                aria-hidden="true"
                className={cn(
                  /* The ::after strip bridges the gap, so the pointer can move onto the details. */
                  "invisible absolute bottom-full z-20 mb-2 w-max max-w-56 translate-y-1 rounded-lg border border-border bg-popover px-3 py-2 text-sm text-popover-foreground opacity-0 shadow-md transition-[opacity,translate,visibility] duration-200 ease-out after:absolute after:inset-x-0 after:top-full after:h-2.5 motion-reduce:transition-none",
                  !dismissed &&
                    "group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100",
                  side,
                  on && "hidden"
                )}
              >
                <p className="font-semibold">{b.term}</p>
                <p className="text-muted-foreground">{termDetail(b)}</p>
              </div>
            </li>
          )
        })}
      </ol>
      <TermKey bars={bars} />
    </div>
  )
}

/* Done terms are grey, the current term blue, planned terms orange. All solid. */
const BAR = {
  done: "bg-input",
  now: "bg-brand-blue",
  planned: "bg-primary",
  empty: "bg-track",
  unknown: "border-2 border-input",
}

/** Names the bars on screen, so none relies on colour alone: a word, a tick or a "?" goes with each. */
function TermKey({ bars }: { bars: TermBar[] }) {
  const keys = [
    { label: "Done", swatch: BAR.done, tick: true, show: bars.some((b) => b.state === "done" && b.credits != null) },
    { label: "Unknown", swatch: BAR.unknown, mark: "?", show: bars.some((b) => b.state === "done" && b.credits == null) },
    { label: "Now", swatch: BAR.now, show: bars.some((b) => b.state === "now") },
    { label: "Planned", swatch: BAR.planned, show: bars.some((b) => b.state === "planned" && b.plan) },
    { label: "Not planned", swatch: BAR.empty, show: bars.some((b) => b.state === "planned" && !b.plan) },
  ]
  return (
    <ul aria-label="Term bar key" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {keys
        .filter((k) => k.show)
        .map((k) => (
          <li key={k.label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={cn("flex size-3.5 items-center justify-center rounded-[3px] text-[9px] leading-none font-bold text-foreground", k.swatch)}>
              {k.mark}
            </span>
            {k.label}
            {k.tick && <CheckIcon aria-hidden="true" className="-ml-0.5 size-3 stroke-3" />}
          </li>
        ))}
    </ul>
  )
}

function termDetail(b: TermBar) {
  if (b.state === "done") return b.credits == null ? "Credits unknown: a grade is missing." : `${b.credits} credits passed`
  if (b.state === "now") return `${b.credits} credits in progress`
  if (!b.plan) return "Not planned yet"
  const courses = b.plan.courses.slice(0, 4).join(", ")
  return `${b.plan.credits} credits planned${courses ? `: ${courses}${b.plan.courses.length > 4 ? ", …" : ""}` : ""}`
}

function termDescription(b: TermBar) {
  return `${b.term}: ${termDetail(b)}.`
}

/* ---------- next up ---------- */

function NextUpSection() {
  const api = useApi()
  const tracking = useLoad(React.useCallback(() => api.getTracking(), [api]))
  const audit = useLoad(React.useCallback(() => api.getAudit(), [api]))
  const courses = useLoad(React.useCallback(() => api.getCoursework(), [api]))
  // Extra: adds what the plan leaves short to the audit's count.
  const plan = useLoad(React.useCallback(() => api.getPlan(), [api]))

  // Each part shows on its own, so one failed request doesn't hide the others' results.
  const loading = [tracking, audit, courses, plan].some((l) => l.state.kind === "loading")
  const failed = [tracking, audit, courses].some((l) => l.state.kind === "error")
  const deadline = tracking.state.kind === "ok" ? tracking.state.data.nextDeadline : null
  const noDeadline =
    tracking.state.kind === "ok" && !deadline
      ? tracking.state.data.milestones.length === 0
        ? "Your program has no Critical Tracking."
        : "You're caught up. No tracking deadlines left."
      : null
  const planned = plan.state.kind === "ok" ? planItems(plan.state.data.plan) : []
  const toFix = audit.state.kind === "ok" && plan.state.kind !== "loading" ? [...planned, ...audit.state.data.items].filter((i) => i.kind === "fix").length : 0
  const toReview = courses.state.kind === "ok" ? reviewCount(courses.state.data) : 0
  const items: { key: string; urgent?: boolean; text: React.ReactNode; detail?: React.ReactNode; href: string; action: string }[] = []

  if (deadline) {
    items.push({
      key: "deadline",
      urgent: true,
      text: (
        <>
          {deadline.description} <span className="font-normal text-muted-foreground">· due {deadline.deadlineTerm}</span>
        </>
      ),
      // The status in words with its icon, and why: Unknown must never look like OK (#21).
      detail: (
        <>
          <ResultStatusBadge status={deadline.status} />
          <span>{deadline.reason}</span>
        </>
      ),
      href: "/audit",
      action: "Details",
    })
  }
  if (toFix > 0) {
    items.push({
      key: "audit",
      text: `${toFix === 1 ? "1 thing" : `${toFix} things`} to fix in your degree audit`,
      href: "/audit",
      action: "See audit",
    })
  }
  if (toReview > 0) {
    items.push({
      key: "review",
      text: `${toReview === 1 ? "1 course needs" : `${toReview} courses need`} review`,
      href: "/import",
      action: "Review",
    })
  }

  return (
    <section aria-labelledby="dash-next">
      <SectionHead id="dash-next" title="Next up" />
      <div className="flex flex-col gap-3">
        {tracking.state.kind === "error" && <LoadFailed error={tracking.state.error} onRetry={tracking.retry} />}
        {audit.state.kind === "error" && <LoadFailed error={audit.state.error} onRetry={audit.retry} />}
        {courses.state.kind === "error" && <LoadFailed error={courses.state.error} onRetry={courses.retry} />}
      </div>
      {items.length > 0 ? (
        <ul className="border-t border-border">
          {items.map((item) => (
            <li key={item.key} className="flex items-center justify-between gap-4 border-b border-border py-4">
              <div className="flex min-w-0 flex-col items-start gap-1.5">
                <span className="flex min-w-0 items-baseline gap-3 font-semibold">
                  {item.urgent && <span aria-hidden="true" className="size-2 shrink-0 translate-y-[-1px] rounded-full bg-primary" />}
                  <span className="min-w-0">{item.text}</span>
                </span>
                {item.detail && <div className="flex flex-col items-start gap-1 text-sm text-muted-foreground">{item.detail}</div>}
              </div>
              <Link href={item.href} className={standaloneLink}>
                {item.action}
              </Link>
            </li>
          ))}
        </ul>
      ) : loading ? (
        <LoadingBlock />
      ) : failed || noDeadline ? null : (
        <p className="border-y border-border py-4 text-muted-foreground">Nothing needs your attention right now.</p>
      )}
      {noDeadline && <p className="pt-3 text-sm text-muted-foreground">{noDeadline}</p>}
    </section>
  )
}

/* ---------- today ---------- */

function TodaySection({ today }: { today: string }) {
  const api = useApi()
  const { state, retry } = useLoad(React.useCallback(() => api.getSchedule(), [api]))

  return (
    <section aria-labelledby="dash-today">
      <SectionHead id="dash-today" title="Today" link={{ href: "/schedule", label: "Full schedule" }} />
      {state.kind === "loading" && <LoadingBlock />}
      {state.kind === "error" && <LoadFailed error={state.error} onRetry={retry} />}
      {state.kind === "ok" && (
        <TodayList meetings={meetingsOn(weekdayOf(today), [...state.data.meetings, ...state.data.exams.filter((e) => e.date === today)])} />
      )}
    </section>
  )
}

function TodayList({ meetings }: { meetings: ReturnType<typeof meetingsOn> }) {
  if (meetings.length === 0) {
    return <p className="border-y border-border py-4 text-muted-foreground">No classes today.</p>
  }
  return (
    <ul className="border-t border-border">
      {meetings.map((m) => (
        <li key={m.id} className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-baseline gap-3 border-b border-border py-3.5">
          <span className="text-sm text-muted-foreground">{formatTime(m.time!.start)}</span>
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
            <span className="font-mono text-[15px] font-medium">{formatCourseCode(m.courseCode)}</span>
            {m.kind === "exam" && <span className="text-sm font-semibold">Exam</span>}
            <span className="truncate text-muted-foreground">{m.location ?? (m.online ? "Online" : "Location TBA")}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
