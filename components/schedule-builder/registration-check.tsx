"use client"

import * as React from "react"
import { AlertTriangleIcon, CheckIcon, HelpCircleIcon, ShieldCheckIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { formatCredits } from "@/components/courses/labels"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ScheduleCheck } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"

/* Words and an icon, never color alone; "pass" only means nothing was found in what was checked. */
const STATUS = {
  pass: { icon: CheckIcon, title: "Nothing found in what was checked", tone: "border-border" },
  unknown: { icon: HelpCircleIcon, title: "Some things couldn't be checked", tone: "border-brand-orange/60 bg-brand-orange/5" },
  fail: { icon: AlertTriangleIcon, title: "Problems found", tone: "border-destructive/60 bg-destructive/5" },
} as const

const TIMES = {
  no_conflict: "No overlaps between your classes or with your blocked times.",
  unknown: "Overlaps can't be ruled out: some meeting times are missing.",
  conflict: "Some classes overlap each other or a blocked time.",
}

const ELIGIBILITY = { eligible: "Eligible", pending: "Eligible once current courses finish", not_eligible: "Not eligible", unknown: "Unknown" } as const
const TIMES_KNOWN = { known: "Times entered", asynchronous: "No set times", unknown: "Some times missing" } as const

const GROUPS = [
  ["error", "Problems"],
  ["unknown", "Couldn't be checked"],
  ["warning", "Worth knowing"],
] as const

/** Haadi's schedule engine on the saved schedule: conflicts, blocked times, eligibility, offering, credits. */
export function RegistrationCheck({ scheduleId, dirty }: { scheduleId: string; dirty: boolean }) {
  const api = useApi()
  const [result, setResult] = React.useState<ScheduleCheck | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)

  async function run() {
    setPending(true)
    setError(null)
    const r = await api.checkSchedule(scheduleId)
    setPending(false)
    if (r.ok) setResult(r.data)
    else {
      setResult(null)
      setError(r.error)
    }
  }

  const status = result ? STATUS[result.status] : null

  return (
    <section aria-labelledby="check-heading" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose">
          <h3 id="check-heading" className="text-base font-semibold">
            Registration check
          </h3>
          <p className="text-sm text-muted-foreground">
            Checks the saved schedule for time conflicts, blocked times, prerequisites and whether each course is offered. It isn&apos;t UF
            registration and doesn&apos;t hold a seat.
          </p>
        </div>
        <Button type="button" variant="outline" className="h-10" disabled={dirty || pending} onClick={run}>
          <ShieldCheckIcon aria-hidden="true" />
          {pending ? "Checking…" : result ? "Check again" : "Check this schedule"}
        </Button>
      </div>
      {dirty && <p className="text-sm text-muted-foreground">Save your changes first: the check uses the saved schedule.</p>}
      {error && <ErrorPanel {...toErrorPanel(error)} />}

      <div role="status" className="flex flex-col gap-3">
        {result && status && (
          <>
            <div className={`flex flex-col gap-1 rounded-lg border p-3 ${status.tone}`}>
              <p className="flex items-center gap-2 font-semibold">
                <status.icon aria-hidden="true" className="size-5 shrink-0" />
                {status.title}
              </p>
              <p className="text-sm">{TIMES[result.timeStatus]}</p>
              <p className="text-sm">{result.credits ? `${formatCredits(result.credits)} in total.` : "Total credits unknown: a course's hours aren't known."}</p>
            </div>

            {GROUPS.map(([severity, title]) => {
              const list = result.issues.filter((i) => i.severity === severity)
              return list.length ? (
                <div key={severity} className="text-sm">
                  <h4 className="font-semibold">{title}</h4>
                  <ul className="list-disc pl-5">
                    {list.map((i, n) => (
                      <li key={n}>{i.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null
            })}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[26rem] text-left text-sm">
                <caption className="sr-only">Each class in the check</caption>
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className="py-1.5 pr-3 font-medium">Class</th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">Prerequisites</th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">Meeting times</th>
                  </tr>
                </thead>
                <tbody>
                  {result.courses.map((c) => (
                    <tr key={`${c.courseCode}-${c.classNumber}`} className="border-b border-border last:border-0">
                      <th scope="row" className="py-1.5 pr-3 font-medium">
                        {formatCourseCode(c.courseCode)}
                        {c.classNumber ? <span className="font-mono font-normal text-muted-foreground"> {c.classNumber}</span> : null}
                      </th>
                      <td className="py-1.5 pr-3">{c.eligibility ? ELIGIBILITY[c.eligibility] : "Not checked"}</td>
                      <td className="py-1.5 pr-3">{TIMES_KNOWN[c.times]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="text-sm text-muted-foreground">
              <h4 className="font-semibold text-foreground">Never checked</h4>
              <ul className="list-disc pl-5">
                {result.caveats.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
