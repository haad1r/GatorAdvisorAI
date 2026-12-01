"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, ChevronDownIcon, EllipsisIcon, FlagIcon, LinkIcon, PinIcon, PlusIcon, WaypointsIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import type { PlanCourse, PlanTerm, PlanView } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { termProblems } from "@/lib/plan-checks"

export type CourseActions = {
  onAdd: (term: string) => void
  onMove: (course: PlanCourse, term: string) => void
  onSwap: (course: PlanCourse, term: string) => void
  onDetails: (course: PlanCourse, term: string) => void
  onUnpin: (courseCode: string) => void
  /** An added course comes out of the plan; an elective the planner chose is replaced by another option. */
  onRemove: (course: PlanCourse) => void
}

/** Courses at least this many later courses depend on get a note: moving them moves a lot. */
export const KEY_PREREQUISITE = 3
const SEASONS = ["Fall", "Spring", "Summer"] as const

/** UF's school year runs fall, spring, summer: Spring 2028 belongs to 2027–28. */
function schoolYear(term: string) {
  const [season, y] = term.split(" ")
  const start = season === "Fall" ? Number(y) : Number(y) - 1
  return { key: start, label: `${start}–${String(start + 1).slice(2)}` }
}

/** One row per school year, fall, spring and summer side by side; one column on phones. */
export function PlanYears({ plan, actions }: { plan: PlanView; actions?: CourseActions }) {
  const withSummer = plan.terms.some((t) => t.summer)
  const columns = withSummer ? SEASONS : SEASONS.slice(0, 2)
  const years = new Map<number, { label: string; terms: PlanTerm[] }>()
  for (const t of plan.terms) {
    const y = schoolYear(t.term)
    if (!years.has(y.key)) years.set(y.key, { label: y.label, terms: [] })
    years.get(y.key)!.terms.push(t)
  }
  const first = plan.terms.find((t) => t.credits > 0)?.term
  // The term before the first planned one is the student's current term.
  const [season, y] = (plan.terms[0]?.term ?? "Fall 0").split(" ")
  const now = season === "Spring" ? `Fall ${Number(y) - 1}` : null

  return (
    <ol className="flex flex-col gap-10">
      {[...years.values()].map((year) => (
        <li key={year.label} className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-muted-foreground">
            <span className="sr-only">School year </span>
            {year.label}
          </h3>
          <ul className={cn("grid gap-x-8 gap-y-4", withSummer ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
            {columns.map((season) => {
              const term = year.terms.find((t) => t.term.startsWith(season))
              if (term) return <TermColumn key={season} term={term} plan={plan} startOpen={term.term === first} actions={actions} />
              if (now && season === "Fall" && schoolYear(now).label === year.label)
                return (
                  <li key={season} className="flex flex-col gap-2 border-t border-dashed border-border pt-3">
                    <h4 className="flex min-h-10 items-center text-base font-semibold text-muted-foreground lg:min-h-0">{now}</h4>
                    <p className="text-sm text-muted-foreground">
                      {plan.credits.inProgress > 0 ? `This term: ${plan.credits.inProgress} credits in progress.` : "Nothing in progress this term."}{" "}
                      <Link href="/schedule" className="text-brand-orange-text underline underline-offset-4">
                        Your schedule
                      </Link>
                    </p>
                  </li>
                )
              return <li key={season} aria-hidden="true" className="hidden lg:block" />
            })}
          </ul>
        </li>
      ))}
    </ol>
  )
}

function TermColumn({ term, plan, startOpen, actions }: { term: PlanTerm; plan: PlanView; startOpen: boolean; actions?: CourseActions }) {
  const [open, setOpen] = React.useState(startOpen)
  const id = `term-${term.term.replace(" ", "-").toLowerCase()}`
  const scale = term.summer ? 12 : Math.max(plan.load, term.credits)
  const problems = termProblems(plan.checks, term.term)
  const codes = term.courses.flatMap((c) => (c.courseCode ? [formatCourseCode(c.courseCode)] : []))
  const preview = codes.slice(0, 3).join(", ") + (codes.length > 3 ? ` and ${codes.length - 3} more` : "")

  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3">
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-base font-semibold">
          <button
            type="button"
            className="flex min-h-10 items-center gap-1.5 text-left lg:hidden"
            aria-expanded={open}
            aria-controls={`${id}-courses`}
            onClick={() => setOpen(!open)}
          >
            <ChevronDownIcon aria-hidden="true" className={cn("size-4 transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
            <span id={`${id}-name`}>{term.term}</span>
          </button>
          <span className="hidden lg:inline">{term.term}</span>
        </h4>
        <span className="flex items-center gap-1.5 text-sm tabular-nums text-muted-foreground">
          {problems.length > 0 && (
            <AlertTriangleIcon aria-label={`${problems.length} to check in ${term.term}`} className="size-4 text-brand-orange-text" />
          )}
          {term.credits} credits
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-track" aria-hidden="true">
        <div className={cn("h-full rounded-full", term.summer ? "bg-primary" : "bg-brand-blue")} style={{ width: `${Math.min(100, (term.credits / scale) * 100)}%` }} />
      </div>
      {!open && term.courses.length > 0 && <p className="text-sm text-muted-foreground lg:hidden">{preview}</p>}

      <div id={`${id}-courses`} className={cn("flex flex-col gap-1", !open && "hidden lg:flex")}>
        {term.courses.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">Nothing planned.</p>
        ) : (
          <ul className="flex flex-col">
            {term.courses.map((c, i) => (
              <CourseLine key={`${c.courseCode ?? c.label}-${i}`} course={c} term={term.term} actions={actions} />
            ))}
          </ul>
        )}
        {problems.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-brand-orange-text">
            {problems.map((p) => (
              <li key={p.message} className="flex gap-1.5">
                <AlertTriangleIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {p.message}
              </li>
            ))}
          </ul>
        )}
        {actions && (
          <Button variant="ghost" className="h-10 self-start px-2 text-muted-foreground" onClick={() => actions.onAdd(term.term)}>
            <PlusIcon aria-hidden="true" />
            Add a course<span className="sr-only"> to {term.term}</span>
          </Button>
        )}
      </div>
    </li>
  )
}

function CourseLine({ course: c, term, actions }: { course: PlanCourse; term: string; actions?: CourseActions }) {
  if (!c.courseCode)
    return (
      <li className="my-1 rounded-lg border border-dashed border-input px-3 py-2">
        <p className="text-sm font-medium">{c.label}</p>
        <p className="text-xs text-muted-foreground">{c.credits} credits to pick with your advisor</p>
      </li>
    )

  const code = formatCourseCode(c.courseCode)
  const flags: { icon: typeof FlagIcon; text: string }[] = []
  if (c.takeWith.length) flags.push({ icon: LinkIcon, text: `Take with ${c.takeWith.map(formatCourseCode).join(", ")}` })
  if (c.unlocks >= KEY_PREREQUISITE) flags.push({ icon: WaypointsIcon, text: `${c.unlocks} later courses need this` })
  if (c.locked) flags.push({ icon: PinIcon, text: c.removable ? "You added this" : "You placed this here" })

  return (
    <li className="flex items-start gap-2 border-b border-border/70 py-2 last:border-b-0">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="flex items-baseline gap-2">
          <Link href={`/courses/${c.courseCode.toLowerCase()}`} className="font-code text-sm font-semibold text-brand-blue underline-offset-4 hover:underline">
            {code}
          </Link>
          <span className="text-xs tabular-nums text-muted-foreground">{c.credits} cr</span>
          {c.deadline && <TrackingFlag deadline={c.deadline} />}
        </p>
        {c.title && <p className="text-sm leading-snug">{c.title}</p>}
        {c.requirement && <p className="text-xs text-muted-foreground">{c.requirement}</p>}
        {flags.length > 0 && (
          <ul className="flex flex-col gap-0.5 pt-0.5">
            {flags.map((f) => (
              <li key={f.text} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <f.icon aria-hidden="true" className="size-3.5 shrink-0" />
                {f.text}
              </li>
            ))}
          </ul>
        )}
      </div>
      {actions && (
        <Menu>
          <MenuTrigger render={<Button variant="ghost" size="icon" className="-mr-2 size-10 shrink-0 text-muted-foreground" aria-label={`Change ${code}`} />}>
            <EllipsisIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuContent>
            <MenuItem onClick={() => actions.onMove(c, term)}>Move to another term…</MenuItem>
            {c.options.length > 0 && <MenuItem onClick={() => actions.onSwap(c, term)}>Swap for another course…</MenuItem>}
            {c.locked && !c.removable && <MenuItem onClick={() => actions.onUnpin(c.courseCode!)}>Let the planner place it</MenuItem>}
            {(c.removable || c.replaceable) && <MenuItem onClick={() => actions.onRemove(c)}>Remove from plan</MenuItem>}
            <MenuItem onClick={() => actions.onDetails(c, term)}>Why it&apos;s here</MenuItem>
          </MenuContent>
        </Menu>
      )}
    </li>
  )
}

/** A small flag beside the credits; what it means shows on hover, focus or tap. */
function TrackingFlag({ deadline }: { deadline: string }) {
  const text = `Critical Tracking: finish by ${deadline}`
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={text}
      className="group/flag relative inline-flex size-6 items-center justify-center self-center rounded-sm text-brand-orange-text outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <FlagIcon aria-hidden="true" className="size-3.5" />
      <span
        aria-hidden="true"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-1 w-max max-w-56 -translate-x-1/2 rounded-md bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground opacity-0 shadow-md ring-1 ring-foreground/10 transition-opacity group-hover/flag:visible group-hover/flag:opacity-100 group-focus/flag:visible group-focus/flag:opacity-100 motion-reduce:transition-none"
      >
        {text}
      </span>
    </span>
  )
}
