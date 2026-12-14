"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { CourseSearchBox } from "@/components/courses/course-search-box"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, CourseDetail, CourseSummary, PlanCourse, PlanRequest, PlanView, PlanWhy } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatSeasons } from "@/components/courses/labels"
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

/** A move or swap that breaks something: say what, in a few words, and let the student do it anyway. */
export function MoveConfirmDialog({ title, issues, verb, onClose, onConfirm }: { title: string; issues: string[]; verb: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <PlanDialog title={title} onClose={onClose}>
      <ul className="flex flex-col gap-2 text-sm">
        {issues.slice(0, 3).map((issue) => (
          <li key={issue} className="flex gap-2 text-brand-orange-text">
            <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {issue}
          </li>
        ))}
        {issues.length > 3 && <li className="pl-6 text-muted-foreground">And {issues.length - 3} more.</li>}
      </ul>
      <p className="text-sm text-muted-foreground">You can do it anyway. Fix plan sorts it out later.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-10" onClick={onClose}>
          Cancel
        </Button>
        <Button className="h-10" onClick={onConfirm}>
          {verb} anyway
        </Button>
      </div>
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
    <PlanDialog title={`Replace ${code}`} description={`These fill the same requirement${course.fills.length ? ` (${course.fills.join(", ")})` : ""}.`} onClose={onClose}>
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

/** A course in the plan: what it is (from the catalog), and why it's in this term. */
function CatalogSummary({ courseCode, credits }: { courseCode: string; credits: number }) {
  const api = useApi()
  const { state, retry } = useLoad<CourseDetail>(React.useCallback(() => api.getCourse(courseCode.toLowerCase()), [api, courseCode]))
  if (state.kind === "loading")
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <span className="sr-only">Loading the course description</span>
        <div className="h-4 w-1/3 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-4 w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-4 w-4/5 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      </div>
    )
  if (state.kind === "error")
    return (
      <p className="text-sm text-muted-foreground">
        The course description didn&apos;t load.{" "}
        <button type="button" onClick={retry} className="font-medium text-brand-blue underline-offset-4 hover:underline">
          Try again
        </button>
      </p>
    )
  const seasons = formatSeasons(state.data.seasons)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        {credits} {credits === 1 ? "credit" : "credits"}
        {seasons && `, usually ${seasons.toLowerCase().replace(/, ([^,]*)$/, " and $1")}`}
      </p>
      {state.data.description && <p className="line-clamp-6 text-[15px] leading-relaxed">{state.data.description}</p>}
    </div>
  )
}

export function CourseDetailsDialog({ course, term, onClose }: { course: PlanCourse; term: string; onClose: () => void }) {
  const code = formatCourseCode(course.courseCode ?? course.label)
  return (
    <PlanDialog title={`${code}${course.title ? `: ${course.title}` : ""}`} onClose={onClose}>
      {course.courseCode && <CatalogSummary courseCode={course.courseCode} credits={course.credits} />}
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
