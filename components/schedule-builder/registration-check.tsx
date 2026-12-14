"use client"

import * as React from "react"
import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { cn } from "cn"
import { Switch } from "@/components/ui/switch"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { IssueButton } from "@/components/calendar/issue-button"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ScheduleCheck } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"
import { type IssueItem, issueTitle, type Severity } from "@/lib/schedule"

const ORDER: Severity[] = ["error", "unknown", "warning"]
const TILE = {
  error: "bg-destructive/10 ring-destructive/40",
  unknown: "bg-brand-orange/10 ring-brand-orange/40",
  warning: "bg-muted ring-border",
} as const

type Tile = { code: string; severity: Severity; title: string; courses: string[]; items: IssueItem[] }

/** One tile per kind of finding, with the classes it is about. */
function tilesOf(check: ScheduleCheck): Tile[] {
  const tiles = new Map<string, Tile & { set: Set<string> }>()
  for (const i of check.issues) {
    const t = tiles.get(i.code) ?? { code: i.code, severity: i.severity, title: issueTitle(i.code), courses: [], items: [], set: new Set<string>() }
    if (ORDER.indexOf(i.severity) < ORDER.indexOf(t.severity)) t.severity = i.severity
    i.courseCodes.forEach((c) => t.set.add(formatCourseCode(c)))
    t.items.push({ severity: i.severity, title: issueTitle(i.code), message: i.message })
    tiles.set(i.code, t)
  }
  return [...tiles.values()]
    .map(({ set, ...t }) => ({ ...t, courses: [...set] }))
    .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity))
}

/**
 * Haadi's schedule engine on the saved schedule: conflicts, blocked times, eligibility, offering, credits.
 * A switch: while on, it checks each save and the editor marks the findings on Your week.
 */
export function RegistrationCheck({
  scheduleId,
  version,
  dirty,
  on,
  onToggle,
  result,
  onResult,
}: {
  scheduleId: string
  version: number
  dirty: boolean
  on: boolean
  onToggle: (on: boolean) => void
  result: ScheduleCheck | null
  onResult: (r: ScheduleCheck | null) => void
}) {
  const api = useApi()
  const [error, setError] = React.useState<ApiError | null>(null)
  const stale = !result || result.scheduleId !== scheduleId || result.version !== version

  React.useEffect(() => {
    if (!on || dirty || !stale) return
    let live = true
    void api.checkSchedule(scheduleId).then((r) => {
      if (!live) return
      setError(r.ok ? null : r.error)
      onResult(r.ok ? r.data : null)
    })
    return () => {
      live = false
    }
  }, [api, on, dirty, stale, scheduleId, version, onResult])

  const tiles = result && !stale ? tilesOf(result) : []
  const problems = tiles.some((t) => t.severity !== "warning")

  return (
    <section aria-labelledby="check-heading" className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 id="check-heading" className="text-base font-semibold">
            Registration check
          </h3>
          <p className="text-sm text-muted-foreground">Time conflicts, blocked times and prerequisites.</p>
        </div>
        <Switch
          checked={on}
          aria-labelledby="check-heading"
          onCheckedChange={(next) => {
            setError(null)
            onToggle(next)
          }}
        />
      </div>

      {/* Kept in the page so results are announced; takes no room while empty. */}
      <div role="status" className="flex flex-col gap-3 empty:hidden">
        {on && dirty && <p className="text-sm text-muted-foreground">Save your changes to check again.</p>}
        {on && !dirty && stale && !error && <p className="text-sm text-muted-foreground">Checking…</p>}
        {on && error && <ErrorPanel {...toErrorPanel(error)} />}
        {on && result && !stale && (
          <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3", dirty && "opacity-60")}>
            {!problems && (
              <div className="flex items-center gap-3 rounded-xl bg-event-lab/10 p-4 ring-1 ring-event-lab/40">
                <CheckIcon aria-hidden="true" className="size-6 shrink-0 text-event-lab" />
                <p className="text-base font-semibold">No problems found</p>
              </div>
            )}
            {tiles.map((t) => (
              <div key={t.code} className={cn("flex flex-col gap-2 rounded-xl p-4 ring-1", TILE[t.severity])}>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-semibold">{t.title}</p>
                  <IssueButton severity={t.severity} items={t.items} about={t.title} className="size-8 shrink-0" />
                </div>
                {t.courses.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Classes">
                    {t.courses.map((c) => (
                      <li key={c} className="rounded-md bg-card px-2 py-0.5 text-sm font-semibold ring-1 ring-foreground/10">
                        {c}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            <div className="flex items-baseline gap-2 rounded-xl bg-muted p-4 ring-1 ring-border">
              <p className="text-2xl font-semibold tabular-nums">{result.credits ? (result.credits.min === result.credits.max ? result.credits.min : `${result.credits.min}–${result.credits.max}`) : "?"}</p>
              <p className="text-sm text-muted-foreground">credits</p>
            </div>
          </div>
        )}
      </div>

      {on && result && !stale && (
        <details className="group border-t border-border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <span className="flex-1">What this doesn&apos;t check</span>
            <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <ul className="list-disc pb-3 pl-5 text-sm text-muted-foreground">
            {result.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
