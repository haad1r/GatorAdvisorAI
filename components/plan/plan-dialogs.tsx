"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, CheckIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { CourseSearchBox } from "@/components/courses/course-search-box"
import { KEY_PREREQUISITE } from "@/components/plan/plan-years"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, CourseSummary, PlanCourse, PlanMoveOption, PlanRequest, PlanView, PlanWhy } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"

function PlanDialog({ title, description, onClose, children }: { title: string; description?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** Find a course and put it in this term, only if the planner can keep it there. */
export function AddCourseDialog({
  term,
  forHours,
  request,
  plan,
  onClose,
  onAdd,
}: {
  term: string
  /** Choosing a course for credits described in words. */
  forHours?: { group: string; name: string }
  request: PlanRequest
  plan: PlanView | null
  onClose: () => void
  onAdd: (courseCode: string) => void
}) {
  const api = useApi()
  const [checking, setChecking] = React.useState<string | null>(null)
  const [refused, setRefused] = React.useState<{ title: string; reason: string } | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const where = new Map(plan?.terms.flatMap((t) => t.courses.flatMap((c) => (c.courseCode ? [[c.courseCode, t.term] as const] : []))) ?? [])

  async function pick(course: CourseSummary) {
    const code = course.id.toUpperCase()
    setRefused(null)
    setError(null)
    const already = where.get(code)
    if (already === term) return setRefused({ title: `${formatCourseCode(code)} is already in ${term}.`, reason: "" })
    if (already) return setRefused({ title: `${formatCourseCode(code)} is already in ${already}.`, reason: `To take it in ${term}, use “Move to another term” on it.` })
    setChecking(code)
    const lock = { courseCode: code, term, ...(forHours && { forHours: forHours.group }) }
    const result = await api.generatePlan({ ...request, locks: [...request.locks.filter((l) => l.courseCode !== code), lock] })
    setChecking(null)
    if (!result.ok) return setError(result.error)
    const conflict = result.data.checks.find((c) => c.code === "locked_conflict" && c.courseCodes.includes(code))
    if (conflict) return setRefused({ title: `${formatCourseCode(code)} can't go in ${term}.`, reason: conflict.message })
    onAdd(code)
  }

  return (
    <PlanDialog
      title={forHours ? `Choose a course for ${forHours.name}` : `Add a course to ${term}`}
      description={
        forHours
          ? `It goes in ${term} and takes the place of that many credits. Check with your advisor that it counts. It's checked against your plan first.`
          : "It's checked against your plan before it's added: prerequisites first, and whether it's offered that term."
      }
      onClose={onClose}
    >
      <CourseSearchBox id="plan-add-query" disabled={checking !== null} onPick={pick} />
      <div role="status" className="text-sm">
        {checking && <p className="text-muted-foreground">Checking {formatCourseCode(checking)} in {term}…</p>}
        {refused && (
          <p className="flex gap-2 text-destructive">
            <XIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong className="font-semibold">{refused.title}</strong> {refused.reason}
            </span>
          </p>
        )}
      </div>
      {error && <ErrorPanel {...toErrorPanel(error)} />}
    </PlanDialog>
  )
}

/** Every term the course could go to, with why a term won't work and what a move would push back. */
export function MoveDialog({
  course,
  from,
  request,
  onClose,
  onMove,
}: {
  course: PlanCourse
  from: string
  request: PlanRequest
  onClose: () => void
  /** `keeps`: courses already in that term that get pinned there with this one. */
  onMove: (term: string, keeps: string[]) => void
}) {
  const api = useApi()
  const code = formatCourseCode(course.courseCode!)
  const [options, setOptions] = React.useState<PlanMoveOption[] | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)

  React.useEffect(() => {
    let live = true
    api.planMoveOptions(request, course.courseCode!).then((r) => {
      if (!live) return
      if (r.ok) setOptions(r.data.options)
      else setError(r.error)
    })
    return () => {
      live = false
    }
  }, [api, request, course.courseCode])

  return (
    <PlanDialog title={`Move ${code}`} description={`It's in ${from} now. Any term can be picked; a term that would cause problems lists them.`} onClose={onClose}>
      {course.unlocks >= KEY_PREREQUISITE && (
        <p className="flex gap-2 rounded-lg bg-attention px-3 py-2 text-sm text-attention-foreground">
          <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {course.unlocks} later courses in your plan need {code} first. Moving it later pushes them back too.
        </p>
      )}
      {error && <ErrorPanel {...toErrorPanel(error)} />}
      {!options && !error && <LoadingBlock />}
      {options && (
        <ul className="flex flex-col gap-1" aria-label={`Terms for ${code}`}>
          {options.map((o) => {
            const issues = o.issues ?? (o.reason ? [o.reason] : [])
            return (
              <li key={o.term}>
                <button
                  type="button"
                  disabled={o.current}
                  onClick={() => onMove(o.term, o.keeps ?? [])}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring",
                    o.current ? "cursor-default bg-muted" : "hover:bg-muted"
                  )}
                >
                  {o.current || issues.length === 0 ? (
                    <CheckIcon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", o.current ? "text-muted-foreground" : "text-event-lab")} />
                  ) : (
                    <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand-orange-text" />
                  )}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">
                      {o.term}
                      {o.current && <span className="font-normal text-muted-foreground"> (where it is now)</span>}
                    </span>
                    {!o.current && issues.length === 0 && <span className="text-sm text-muted-foreground">No problems found.</span>}
                    {!o.current &&
                      issues.map((issue) => (
                        <span key={issue} className="text-sm text-brand-orange-text">
                          {issue}
                        </span>
                      ))}
                    {!o.current && o.keeps?.length ? (
                      <span className="text-sm text-muted-foreground">
                        {o.keeps.map(formatCourseCode).join(" and ")} {o.keeps.length === 1 ? "stays" : "stay"} with it there.
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </PlanDialog>
  )
}

/** Another course that fills the same requirement. */
export function SwapDialog({ course, onClose, onSwap }: { course: PlanCourse; onClose: () => void; onSwap: (courseCode: string) => void }) {
  const [filter, setFilter] = React.useState("")
  const code = formatCourseCode(course.courseCode!)
  const q = filter.trim().toLowerCase().replace(/\s+/g, "")
  const shown = course.options.filter((o) => !q || o.courseCode.toLowerCase().includes(q) || (o.title ?? "").toLowerCase().replace(/\s+/g, "").includes(q))

  return (
    <PlanDialog title={`Swap ${code}`} description={`These fill the same requirement${course.fills.length ? ` (${course.fills.join(", ")})` : ""}.`} onClose={onClose}>
      {course.options.length > 8 && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="plan-swap-filter">Filter</Label>
          <Input id="plan-swap-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Code or title" />
        </div>
      )}
      <ul className="flex flex-col gap-1" aria-label={`Courses instead of ${code}`}>
        {shown.map((o) => (
          <li key={o.courseCode}>
            <Button variant="ghost" className="h-auto min-h-10 w-full justify-start whitespace-normal text-left" onClick={() => onSwap(o.courseCode)}>
              <span className="font-mono font-semibold">{formatCourseCode(o.courseCode)}</span>
              {o.title && <span className="font-normal">{o.title}</span>}
            </Button>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="text-sm text-muted-foreground">No course matches “{filter}”.</p>}
    </PlanDialog>
  )
}

const WHY: Record<PlanWhy, string> = {
  requirement: "Your degree requires it.",
  prerequisite: "A later course in your plan needs it first.",
  corequisite: "It's taken alongside another course in your plan.",
  tracking: "It's on your major's Critical Tracking list.",
  locked: "You put it in this term.",
  placeholder: "Your degree asks for these hours in words.",
}

export function CourseDetailsDialog({ course, term, onClose }: { course: PlanCourse; term: string; onClose: () => void }) {
  const code = formatCourseCode(course.courseCode ?? course.label)
  return (
    <PlanDialog title={`${code}${course.title ? `: ${course.title}` : ""}`} onClose={onClose}>
      <dl className="grid gap-3 text-sm">
        <div>
          <dt className="font-medium">Why it&apos;s in {term}</dt>
          <dd className="text-muted-foreground">
            {course.registered ? `You're registered for it in ${term}. Changes to it happen in ONE.UF.` : WHY[course.why]}
          </dd>
        </div>
        {course.fills.length > 0 && (
          <div>
            <dt className="font-medium">Counts toward</dt>
            <dd className="text-muted-foreground">{course.fills.join(", ")}</dd>
          </div>
        )}
        {course.deadline && (
          <div>
            <dt className="font-medium">Critical Tracking</dt>
            <dd className="text-muted-foreground">Finish it by {course.deadline} to stay on track for your major.</dd>
          </div>
        )}
        {course.notes.length > 0 && (
          <div>
            <dt className="font-medium">Notes</dt>
            {course.notes.map((n) => (
              <dd key={n} className="text-muted-foreground">
                {n}
              </dd>
            ))}
          </div>
        )}
      </dl>
      {course.courseCode && (
        <Link href={`/courses/${course.courseCode.toLowerCase()}`} className="text-sm font-semibold text-brand-orange-text underline-offset-4 hover:underline">
          Prerequisites and sections for {code}
        </Link>
      )}
    </PlanDialog>
  )
}
