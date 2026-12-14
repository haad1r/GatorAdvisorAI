"use client"

import * as React from "react"
import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, HelpCircleIcon, InfoIcon, ShieldCheckIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { formatCredits } from "@/components/courses/labels"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ScheduleCheck } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"

/* Words and an icon, never color alone; "pass" only means nothing was found in what was checked. */
const STATUS = {
  pass: { icon: CheckIcon, title: "Nothing found in what was checked", tone: "border-border" },
  unknown: { icon: HelpCircleIcon, title: "Some things couldn't be checked", tone: "border-brand-orange/60 bg-brand-orange/5" },
  fail: { icon: AlertTriangleIcon, title: "Problems found", tone: "border-destructive/60 bg-destructive/5" },
} as const

const SEVERITY = {
  error: { icon: AlertTriangleIcon, tone: "text-destructive" },
  unknown: { icon: HelpCircleIcon, tone: "text-brand-orange-text" },
  warning: { icon: InfoIcon, tone: "text-muted-foreground" },
} as const

type Issue = ScheduleCheck["issues"][number]
const onAClass = (i: Issue) => i.severity !== "warning" && (i.classNumbers.length > 0 || i.courseCodes.length > 0)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function Issues({ list }: { list: Issue[] }) {
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {list.map((i, n) => {
        const { icon: Icon, tone } = SEVERITY[i.severity]
        return (
          <li key={n} className="flex gap-2">
            <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", tone)} />
            <span>{i.message}</span>
          </li>
        )
      })}
    </ul>
  )
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-t border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{title}</span>
        <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  )
}

/**
 * Haadi's schedule engine on the saved schedule: conflicts, blocked times, eligibility, offering, credits.
 * Problems about a class are marked on it in Your week (onResult); this panel keeps the verdict and the rest.
 */
export function RegistrationCheck({ scheduleId, dirty, onResult }: { scheduleId: string; dirty: boolean; onResult?: (r: ScheduleCheck | null) => void }) {
  const api = useApi()
  const [result, setResult] = React.useState<ScheduleCheck | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)

  async function run() {
    setPending(true)
    setError(null)
    const r = await api.checkSchedule(scheduleId)
    setPending(false)
    const data = r.ok ? r.data : null
    setResult(data)
    onResult?.(data)
    if (!r.ok) setError(r.error)
  }

  const status = result ? STATUS[result.status] : null
  const marked = result?.issues.filter(onAClass) ?? []
  const rest = result?.issues.filter((i) => !onAClass(i)) ?? []
  const count = (severity: Issue["severity"]) => result?.issues.filter((i) => i.severity === severity).length ?? 0
  const summary = [
    count("error") && plural(count("error"), "problem", "problems"),
    count("unknown") && `${plural(count("unknown"), "thing", "things")} to check yourself`,
    result && (result.credits ? `${formatCredits(result.credits)} in total` : "total credits unknown"),
  ].filter(Boolean)

  return (
    <section aria-labelledby="check-heading" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-prose">
          <h3 id="check-heading" className="text-base font-semibold">
            Registration check
          </h3>
          <p className="text-sm text-muted-foreground">
            Checks the saved schedule for time conflicts, blocked times and prerequisites.
          </p>
        </div>
        <Button type="button" variant="outline" className="h-10" disabled={dirty || pending} onClick={run}>
          <ShieldCheckIcon aria-hidden="true" />
          {pending ? "Checking…" : result ? "Check again" : "Check this schedule"}
        </Button>
      </div>
      {dirty && <p className="text-sm text-muted-foreground">Save your changes first: the check uses the saved schedule.</p>}
      {error && <ErrorPanel {...toErrorPanel(error)} />}

      {/* Kept in the page so results are announced; takes no room while empty. */}
      <div role="status" className="flex flex-col gap-3 empty:-mt-3">
        {result && status && (
          <>
            <div className={cn("flex flex-col gap-1 rounded-lg border p-3", status.tone)}>
              <p className="flex items-center gap-2 font-semibold">
                <status.icon aria-hidden="true" className="size-5 shrink-0" />
                {status.title}
              </p>
              <p className="text-sm">
                {summary.join(", ")}.{marked.length > 0 && " Classes with a problem are marked in Your week."}
              </p>
            </div>
            {rest.length > 0 && <Issues list={rest} />}
            <div>
              {marked.length > 0 && (
                <Fold title={`Problems by class (${marked.length})`}>
                  <Issues list={marked} />
                </Fold>
              )}
              <Fold title="What this doesn't check">
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                  {result.caveats.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </Fold>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
