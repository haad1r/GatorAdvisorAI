"use client"

import * as React from "react"
import Link from "next/link"
import { cn } from "cn"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"
import type { Coursework, DegreeAudit, Profile } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { reviewCount } from "@/lib/coursework"
import { formatCourseCode } from "@/lib/format"
import { termOrder } from "@/lib/onboarding"
import { daysToShow, formatTime, meetingsOn, mondayOf, todayInGainesville } from "@/lib/schedule"
import { passedCredits, shortTerm, termForDate, termsBetween } from "@/lib/terms"

/*
 * Dashboard (#21): the student's path to graduation, what needs attention,
 * and today's classes. Every number comes from the API; nothing is predicted.
 * The "top recommendations" and "continue planning" parts wait on the
 * recommendations (#11) and plan (#8) shapes.
 */
export function DashboardView() {
  const [today] = React.useState(() => todayInGainesville())
  return (
    <div className="flex flex-col gap-12 lg:gap-14">
      <PathSection today={today} />
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-14">
        <NextUpSection />
        <TodaySection today={today} />
      </div>
    </div>
  )
}

const linkClass =
  "shrink-0 rounded-sm text-sm font-semibold text-brand-orange-text outline-none hover:underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"

function SectionHead({ id, title, link }: { id: string; title: string; link?: { href: string; label: string } }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 id={id} className="text-lg font-semibold tracking-tight">
        {title}
      </h2>
      {link && (
        <Link href={link.href} className={linkClass}>
          {link.label}
        </Link>
      )}
    </div>
  )
}

/* ---------- path to graduation ---------- */

type TermBar = { term: string; state: "done" | "now" | "planned"; credits: number | null }

function PathSection({ today }: { today: string }) {
  const api = useApi()
  const profile = useLoad(React.useCallback(() => api.getProfile(), [api]))
  const audit = useLoad(React.useCallback(() => api.getAudit(), [api]))
  const coursework = useLoad(React.useCallback(() => api.getCoursework(), [api]))

  const failed = [profile, audit].find((l) => l.state.kind === "error")
  const heading = (
    <h2 id="dash-path" className="mb-3 text-lg font-semibold tracking-tight">
      Expected graduation
    </h2>
  )

  // The summary doesn't wait on coursework, which only the chart needs.
  return (
    <section aria-labelledby="dash-path">
      {failed && failed.state.kind === "error" ? (
        <>
          {heading}
          <LoadFailed error={failed.state.error} onRetry={failed.retry} />
        </>
      ) : profile.state.kind === "ok" && audit.state.kind === "ok" ? (
        <div className="grid items-end gap-10 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] xl:gap-14">
          <PathSummary profile={profile.state.data} audit={audit.state.data} />
          {coursework.state.kind === "ok" ? (
            <TermTimeline bars={buildTermBars(profile.state.data, audit.state.data, coursework.state.data, today)} />
          ) : coursework.state.kind === "error" ? (
            <LoadFailed error={coursework.state.error} onRetry={coursework.retry} />
          ) : (
            <LoadingBlock />
          )}
        </div>
      ) : (
        <>
          {heading}
          <LoadingBlock />
        </>
      )}
    </section>
  )
}

function PathSummary({ profile, audit }: { profile: Profile; audit: DegreeAudit }) {
  const graduation = profile.expectedGraduation
  const { credits } = audit

  return (
    <div className="flex flex-col items-start gap-3">
      <h2 id="dash-path" className="text-base text-muted-foreground">
        Expected graduation
      </h2>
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
      <div className="text-[15px] text-muted-foreground">
        <p>
          <span className="font-semibold text-foreground">{credits.earned}</span> of {credits.required} credits earned
        </p>
        <p>
          {audit.percentComplete}% complete · {credits.inProgress} in progress · {credits.remaining} to go
        </p>
        {/* The top bar hides the program on phones. */}
        <p className="sm:hidden">
          {audit.program.name} · {audit.program.catalogYear} catalog
        </p>
      </div>
      <Link href="/audit" className={linkClass}>
        View degree audit
      </Link>
    </div>
  )
}

/**
 * One bar per term from the student's first term to their expected graduation.
 * Past terms: credits passed, from their coursework (exam credit has no term,
 * so it is left out). This term: the audit's in-progress credits. Later terms:
 * an empty slot, never a guessed number.
 */
function buildTermBars(profile: Profile, audit: DegreeAudit, coursework: Coursework, today: string): TermBar[] {
  const summers = coursework.rows.flatMap((r) => (r.term?.startsWith("Summer") ? [r.term] : []))
  const terms = termsBetween(profile.entryTerm, profile.expectedGraduation, summers)
  const now = termOrder(termForDate(today))
  if (now == null) return []

  return terms.map((term) => {
    const order = termOrder(term)!
    if (order < now) return { term, state: "done", credits: passedCredits(coursework.rows, term) }
    if (order === now) return { term, state: "now", credits: audit.credits.inProgress }
    return { term, state: "planned", credits: null }
  })
}

function TermTimeline({ bars }: { bars: TermBar[] }) {
  if (bars.length === 0) return null
  const scale = Math.max(18, ...bars.map((b) => b.credits ?? 0))
  const first = bars[0].term
  const last = bars[bars.length - 1].term

  /* Bars share the width, so every term fits without sideways scrolling. */
  return (
    <ol aria-label={`Your terms, ${first} to ${last}`} className="flex min-w-0 items-end gap-1 sm:gap-2">
      {bars.map((b) => {
        const unknown = b.state === "done" && b.credits == null
        return (
          <li key={b.term} className="flex min-w-0 flex-1 flex-col items-stretch gap-2.5">
            <div aria-hidden="true" className="flex h-32 items-end sm:h-36">
              <div
                className={cn(
                  "w-full rounded-md",
                  b.state === "done" && !unknown && "bg-track-done",
                  b.state === "now" && "bg-primary",
                  b.state === "planned" && "h-full bg-track",
                  unknown && "flex h-full items-center justify-center border border-dashed border-input text-sm text-muted-foreground"
                )}
                style={b.state === "planned" || unknown ? undefined : { height: `${Math.max(4, ((b.credits ?? 0) / scale) * 100)}%` }}
              >
                {unknown ? "?" : null}
              </div>
            </div>
            <span
              aria-hidden="true"
              className={cn("text-center text-[10px] sm:text-xs", b.state === "now" ? "font-semibold text-foreground" : "text-muted-foreground")}
            >
              {b.state === "now" ? "Now" : shortTerm(b.term)}
            </span>
            <span className="sr-only">{termDescription(b)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function termDescription(b: TermBar) {
  if (b.state === "done") return b.credits == null ? `${b.term}: credits unknown, a grade is missing.` : `${b.term}: ${b.credits} credits passed.`
  if (b.state === "now") return `${b.term}, this term: ${b.credits} credits in progress.`
  return `${b.term}: planned.`
}

/* ---------- next up ---------- */

function NextUpSection() {
  const api = useApi()
  const tracking = useLoad(React.useCallback(() => api.getTracking(), [api]))
  const audit = useLoad(React.useCallback(() => api.getAudit(), [api]))
  const courses = useLoad(React.useCallback(() => api.getCoursework(), [api]))

  // Each part shows on its own, so one failed request doesn't hide the others' results.
  const loading = [tracking, audit, courses].some((l) => l.state.kind === "loading")
  const failed = [tracking, audit, courses].some((l) => l.state.kind === "error")
  const deadline = tracking.state.kind === "ok" ? tracking.state.data.nextDeadline : null
  const noDeadline =
    tracking.state.kind === "ok" && !deadline
      ? tracking.state.data.milestones.length === 0
        ? "Your program has no Critical Tracking."
        : "You're caught up. No tracking deadlines left."
      : null
  const unknowns = audit.state.kind === "ok" ? audit.state.data.unknowns.length : 0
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
  if (unknowns > 0) {
    items.push({
      key: "unknowns",
      text: `${unknowns === 1 ? "1 requirement" : `${unknowns} requirements`} we couldn't check`,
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
              <Link href={item.href} className={linkClass}>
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
  const weekStart = mondayOf(today)
  const { state, retry } = useLoad(React.useCallback(() => api.getSchedule(weekStart), [api, weekStart]))
  const weekday = daysToShow(weekStart).find((d) => d.date === today)?.weekday

  return (
    <section aria-labelledby="dash-today">
      <SectionHead id="dash-today" title="Today" link={{ href: "/schedule", label: "Full schedule" }} />
      {state.kind === "loading" && <LoadingBlock />}
      {state.kind === "error" && <LoadFailed error={state.error} onRetry={retry} />}
      {state.kind === "ok" && <TodayList meetings={weekday ? meetingsOn(weekday, state.data.meetings) : []} />}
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
            <span className="truncate text-muted-foreground">{m.location ?? (m.online ? "Online" : "Location TBA")}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
