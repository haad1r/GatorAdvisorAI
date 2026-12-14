"use client"

import * as React from "react"
import Link from "next/link"
import { XIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { ClassFacts } from "@/components/classes/class-card"
import type { ClassDetail, PlanResponse } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"
import { codeOfTerm } from "@/lib/terms"
import type { TermBar } from "./dashboard-view"

type Row = { courseCode: string | null; label: string; title: string | null; credits: number; grade?: string | null; detail?: ClassDetail | null }

/** One term's classes, opened from its bar: what's entered about each, and nothing where nothing is. */
export function TermClasses({ bar, plan, onClose }: { bar: TermBar; plan: PlanResponse | null; onClose: () => void }) {
  const api = useApi()
  const view = plan?.plan ?? null
  const history = view?.history.find((h) => h.term === bar.term)
  const planned = view?.terms.find((t) => t.term === bar.term)

  // The current term's classes come from the record; what's entered about them is fetched here.
  const [now, setNow] = React.useState<ClassDetail[] | null>(null)
  React.useEffect(() => {
    if (bar.state !== "now") return
    let live = true
    void api.getClassDetails(codeOfTerm(bar.term)).then((r) => live && setNow(r.ok ? r.data.details : []))
    return () => {
      live = false
    }
  }, [api, bar.state, bar.term])

  const rows: Row[] = history
    ? history.courses.map((c) => ({
        courseCode: c.courseCode,
        label: formatCourseCode(c.courseCode),
        title: c.title,
        credits: c.credits,
        grade: history.status === "done" ? c.grade : undefined,
        detail: history.status === "now" ? (now?.find((d) => d.courseCode === c.courseCode) ?? null) : undefined,
      }))
    : (planned?.courses ?? []).map((c) => ({
        courseCode: c.courseCode,
        label: c.courseCode ? formatCourseCode(c.courseCode) : c.label,
        title: c.courseCode ? c.title : null,
        credits: c.credits,
        detail: planned?.code ? c.details : undefined,
      }))
  const credits = history?.credits ?? planned?.credits ?? bar.credits ?? bar.plan?.credits ?? 0
  const accent = bar.state === "now" ? "bg-brand-blue" : bar.state === "done" ? "bg-input" : "bg-primary"
  const headingId = React.useId()

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4 animate-in fade-in-0 slide-in-from-top-1 duration-200 motion-reduce:animate-none">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className="text-lg font-semibold tracking-tight">
            {bar.term}
          </h3>
          <p className="text-sm text-muted-foreground tabular-nums">
            {rows.length > 0 ? `${credits} credits · ${rows.length} ${rows.length === 1 ? "class" : "classes"}` : bar.state === "done" ? "Done" : bar.state === "now" ? "In progress" : "Planned"}
          </p>
        </div>
        <Button variant="ghost" size="icon" className="size-10 rounded-full text-muted-foreground" aria-label={`Close ${bar.term}`} onClick={onClose}>
          <XIcon aria-hidden="true" />
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {bar.state === "planned" ? "Nothing planned for this term yet. " : "No classes to show for this term. "}
          <Link href="/plan" className="font-medium text-brand-blue underline underline-offset-4">
            Open your plan
          </Link>
        </p>
      ) : (
        <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r, i) => (
            <li key={`${r.courseCode ?? r.label}-${i}`} className="flex min-w-0 gap-3">
              <span aria-hidden="true" className={cn("w-1 shrink-0 rounded-full", r.courseCode ? accent : "bg-track")} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="flex items-baseline gap-2">
                  {r.courseCode ? (
                    <Link href={`/courses/${r.courseCode.toLowerCase()}`} className="font-mono text-sm font-semibold whitespace-nowrap text-brand-blue underline-offset-4 hover:underline">
                      {r.label}
                    </Link>
                  ) : (
                    <span className="line-clamp-1 text-sm font-semibold">{r.label}</span>
                  )}
                  <span className="text-xs whitespace-nowrap tabular-nums text-muted-foreground">{r.credits} cr</span>
                  {r.grade && (
                    <span className="ml-auto text-sm font-semibold tabular-nums">
                      <span className="sr-only">Grade </span>
                      {r.grade}
                    </span>
                  )}
                </p>
                {r.title && <p className="line-clamp-1 text-sm leading-snug">{r.title}</p>}
                {r.detail ? (
                  <ClassFacts detail={r.detail} />
                ) : r.detail === null && r.courseCode ? (
                  <p className="text-[13px] text-muted-foreground">No class or times yet</p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
