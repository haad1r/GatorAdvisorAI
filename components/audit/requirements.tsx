"use client"

import * as React from "react"
import { CheckIcon, ChevronDownIcon, ExternalLinkIcon } from "lucide-react"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"
import type { RequirementResult, SourceReference } from "@/lib/api/types"
import { formatCourseCode, formatDate } from "@/lib/format"

export function RequirementCard({ requirement: r, sharedWith, children }: { requirement: RequirementResult; sharedWith: (code: string) => string[]; children?: React.ReactNode }) {
  const bar = shares(r)
  const byCredits = r.needed.credits != null
  const need = byCredits ? r.needed.credits : r.needed.courses
  const have = byCredits ? r.earned.credits : r.earned.courses
  return (
    <details id={`req-${r.id}`} className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-x-3 rounded-lg px-1 py-3 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {/* The status drops under the title on narrow screens; the chevron stays at the side. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
          <span className="min-w-0 flex-1 basis-40 font-medium">{r.title}</span>
          {r.status === "met" ? (
            <span className="flex items-center gap-1.5 text-sm font-semibold text-event-lab">
              <CheckIcon aria-hidden="true" className="size-4" />
              Done
            </span>
          ) : (
            <>
              {need ? (
                <span className="flex items-center gap-3 text-sm text-muted-foreground tabular-nums">
                  {bar && (
                    <span aria-hidden="true" className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-track sm:flex">
                      <span className="h-full bg-track-done" style={{ width: `${bar.earned}%` }} />
                      <span className="h-full bg-primary/35" style={{ width: `${bar.pending}%` }} />
                    </span>
                  )}
                  {have} of {need}
                  <span className="sr-only">{byCredits ? "credits" : "courses"}</span>
                </span>
              ) : null}
              <ResultStatusBadge status={r.status} />
            </>
          )}
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>

      <div className="flex flex-col gap-4 px-1 pt-1 pb-5 text-sm">
        {r.status === "unknown" && r.reason && <p className="max-w-prose">{r.reason}</p>}

        {r.counted.length > 0 && (
          <ul aria-label="Counted courses" className="flex flex-col gap-1.5">
            {r.counted.map((c) => {
              const shared = sharedWith(c.courseCode)
              return (
                <li key={c.courseCode} className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono font-semibold">{formatCourseCode(c.courseCode)}</span>
                  <span className="text-muted-foreground">
                    {c.inProgress ? "In progress" : c.source === "exam" ? "Exam credit" : c.grade}, {c.credits} cr{c.source === "exam" ? "" : `, ${c.term}`}
                  </span>
                  {shared.length > 0 && <span className="text-muted-foreground">Also counts toward {shared.join(", ")}</span>}
                </li>
              )
            })}
          </ul>
        )}

        {r.stillToTake.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <h3 className="font-semibold">Still to take</h3>
            <ul className="flex max-w-prose list-disc flex-col gap-1 pl-5">
              {r.stillToTake.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </div>
        )}

        {children}
        <Sources sources={r.sources} />
      </div>
    </details>
  )
}

/**
 * Earned and in-progress shares (0-100) for a requirement's small bar, counted
 * the same way as its "x of y" text (credits or courses). null when the
 * requirement isn't counted either way.
 */
function shares(r: RequirementResult) {
  const byCredits = r.needed.credits != null
  const need = byCredits ? r.needed.credits : r.needed.courses
  if (!need) return null
  const done = byCredits ? r.earned.credits : r.earned.courses
  const pending = r.counted.filter((c) => c.inProgress).reduce((sum, c) => sum + (byCredits ? c.credits : 1), 0)
  const earned = Math.min(100, Math.round((done / need) * 100))
  return { earned, pending: Math.min(100 - earned, Math.round((pending / need) * 100)) }
}

export function Sources({ sources }: { sources: SourceReference[] }) {
  if (sources.length === 0) return null
  return (
    <p className="text-xs text-muted-foreground">
      Source:{" "}
      {sources.map((s, i) => (
        <React.Fragment key={s.url}>
          {i > 0 ? "; " : null}
          <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-brand-blue underline underline-offset-4">
            {s.label}
            <ExternalLinkIcon aria-hidden="true" className="ml-0.5 inline size-3" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
          , read {formatDate(s.fetchedAt)}
        </React.Fragment>
      ))}
    </p>
  )
}
