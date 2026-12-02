"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, BanIcon, CalendarCheckIcon, ChevronDownIcon, EllipsisIcon, FlagIcon, LinkIcon, PinIcon, PlusIcon, WaypointsIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { ClassCard } from "@/components/classes/class-card"
import { Tooltip } from "@/components/ui/tooltip"
import type { PlanCourse, PlanHistoryTerm, PlanTerm, PlanView } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { termProblems } from "@/lib/plan-checks"

export type CourseActions = {
  /** forHours: a course chosen for credits described in words, which takes their place. */
  onAdd: (term: string, forHours?: { group: string; name: string }) => void
  onMove: (course: PlanCourse, term: string) => void
  onSwap: (course: PlanCourse, term: string) => void
  onDetails: (course: PlanCourse, term: string) => void
  onUnpin: (courseCode: string) => void
  /** The course comes out of the plan and nothing replaces it. */
  onRemove: (course: PlanCourse, term: string) => void
  /** Open the section and times for a class in a term with a published schedule. */
  onClass: (course: PlanCourse, term: PlanTerm) => void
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

type Slot = { kind: "history"; term: PlanHistoryTerm } | { kind: "plan"; term: PlanTerm }

/**
 * One row per school year from the student's first UF term: the terms already
 * taken (with grades), the current one, then the plan. Fall, spring and summer
 * side by side; one column on phones.
 */
export function PlanYears({ plan, actions }: { plan: PlanView; actions?: CourseActions }) {
  const slots: Slot[] = [...plan.history.map((term): Slot => ({ kind: "history", term })), ...plan.terms.map((term): Slot => ({ kind: "plan", term }))]
  const withSummer = slots.some((s) => s.term.term.startsWith("Summer"))
  const columns = withSummer ? SEASONS : SEASONS.slice(0, 2)
  const years = new Map<number, { label: string; slots: Slot[] }>()
  for (const s of slots) {
    const y = schoolYear(s.term.term)
    if (!years.has(y.key)) years.set(y.key, { label: y.label, slots: [] })
    years.get(y.key)!.slots.push(s)
  }
  const first = plan.terms.find((t) => t.credits > 0)?.term

  return (
    <div className="flex flex-col gap-6">
      {plan.earlier && (
        <p className="text-sm text-muted-foreground">
          Transfer, dual enrollment and exam credit (AP, IB, AICE, CLEP): {plan.earlier.credits} credits from {plan.earlier.courses}{" "}
          {plan.earlier.courses === 1 ? "course" : "courses"}. UF lists it under your first term, but it isn&apos;t counted in that term here.
        </p>
      )}
      <ol className="flex flex-col gap-10">
        {[...years.values()].map((year) => (
          <li key={year.label} className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-muted-foreground">
              <span className="sr-only">School year </span>
              {year.label}
            </h3>
            <ul className={cn("grid gap-x-8 gap-y-4", withSummer ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
              {columns.map((season) => {
                const slot = year.slots.find((s) => s.term.term.startsWith(season))
                if (!slot) return <li key={season} aria-hidden="true" className="hidden lg:block" />
                return slot.kind === "history" ? (
                  <HistoryColumn key={season} term={slot.term} />
                ) : (
                  <TermColumn key={season} term={slot.term} plan={plan} startOpen={slot.term.term === first} actions={actions} />
                )
              })}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** A term already taken or under way: what the record has, with grades. Nothing to change here. */
function HistoryColumn({ term }: { term: PlanHistoryTerm }) {
  const [open, setOpen] = React.useState(term.status === "now")
  const id = `term-${term.term.replace(" ", "-").toLowerCase()}`
  const state = term.status === "now" ? "This term" : "Done"
  const codes = term.courses.map((c) => formatCourseCode(c.courseCode))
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
            {term.term}
          </button>
          <span className="hidden lg:inline">{term.term}</span>
        </h4>
        <span className="text-sm tabular-nums text-muted-foreground">
          {state}, {term.credits} credits
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-track" aria-hidden="true">
        <div className={cn("h-full rounded-full", term.status === "now" ? "bg-primary" : "bg-track-done")} style={{ width: "100%" }} />
      </div>
      {!open && codes.length > 0 && <p className="text-sm text-muted-foreground lg:hidden">{codes.join(", ")}</p>}
      <ul id={`${id}-courses`} className={cn("flex flex-col", !open && "hidden lg:flex")}>
        {term.courses.map((c) => (
          <li key={c.courseCode} className="flex items-start gap-2 border-b border-border/70 py-2 last:border-b-0">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex items-baseline gap-2">
                <Link href={`/courses/${c.courseCode.toLowerCase()}`} className="font-mono text-sm font-semibold text-brand-blue underline-offset-4 hover:underline">
                  {formatCourseCode(c.courseCode)}
                </Link>
                <span className="text-xs tabular-nums text-muted-foreground">{c.credits} cr</span>
              </p>
              {c.title && <p className="text-sm leading-snug text-muted-foreground">{c.title}</p>}
              {c.transfer && <p className="text-xs text-muted-foreground">Transfer</p>}
            </div>
            <span className={cn("shrink-0 text-sm font-medium tabular-nums", !c.grade && "text-muted-foreground")}>{c.grade ?? "In progress"}</span>
          </li>
        ))}
      </ul>
    </li>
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
              <CourseLine key={`${c.courseCode ?? c.label}-${i}`} course={c} term={term.term} plannedTerm={term} actions={actions} />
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

function CourseLine({ course: c, term, plannedTerm, actions }: { course: PlanCourse; term: string; plannedTerm: PlanTerm; actions?: CourseActions }) {
  if (!c.courseCode) {
    const name = c.requirement ?? c.label
    return (
      <li className="my-1 flex items-start gap-2 rounded-lg border border-dashed border-input py-2 pr-1 pl-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-sm font-medium">{name}</p>
          <p className="text-xs text-muted-foreground">{c.credits} credits to choose</p>
          {actions && c.hoursFor && (
            <Button variant="link" className="h-8 self-start px-0 text-sm" onClick={() => actions.onAdd(term, { group: c.hoursFor!, name })}>
              Choose a course<span className="sr-only"> for {name} in {term}</span>
            </Button>
          )}
        </div>
        {actions && (
          <Menu>
            <MenuTrigger render={<Button variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground" aria-label={`Change ${name} credits in ${term}`} />}>
              <EllipsisIcon aria-hidden="true" />
            </MenuTrigger>
            <MenuContent>
              {c.hoursFor && <MenuItem onClick={() => actions.onAdd(term, { group: c.hoursFor!, name })}>Choose a course for these credits…</MenuItem>}
              <MenuItem onClick={() => actions.onDetails(c, term)}>Why it&apos;s here</MenuItem>
            </MenuContent>
          </Menu>
        )}
      </li>
    )
  }

  const code = formatCourseCode(c.courseCode)
  const flags: { icon: typeof FlagIcon; text: string }[] = []
  if (c.takeWith.length) flags.push({ icon: LinkIcon, text: `Take with ${c.takeWith.map(formatCourseCode).join(", ")}` })
  if (c.unlocks >= KEY_PREREQUISITE) flags.push({ icon: WaypointsIcon, text: `${c.unlocks} later courses need this` })
  if (c.registered) flags.push({ icon: CalendarCheckIcon, text: "Registered" })
  // A pinned course no requirement needs is one the student added.
  const added = c.locked && c.requirement === "Your pick"
  if (c.locked) flags.push({ icon: PinIcon, text: added ? "You added this" : "You placed this here" })
  const blocked = c.blockedBy.length ? `Needs ${c.blockedBy.map(formatCourseCode).join(" and ")} first, which you removed.` : null
  const link = (
    <Link
      href={`/courses/${c.courseCode.toLowerCase()}`}
      className={cn("font-mono text-sm font-semibold underline-offset-4 hover:underline", blocked ? "text-destructive" : "text-brand-blue")}
      aria-describedby={blocked ? `${c.courseCode}-${term.replace(" ", "-")}-blocked` : undefined}
    >
      {code}
    </Link>
  )

  const notes = (
    <>
      {blocked && (
        <p id={`${c.courseCode}-${term.replace(" ", "-")}-blocked`} className="flex items-center gap-1.5 text-xs font-medium text-destructive">
          <BanIcon aria-hidden="true" className="size-3.5 shrink-0" />
          {blocked}
        </p>
      )}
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
    </>
  )
  const menu = actions && (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon" className="-mr-2 size-10 shrink-0 text-muted-foreground" aria-label={`Change ${code}`} />}>
        <EllipsisIcon aria-hidden="true" />
      </MenuTrigger>
      <MenuContent>
        {plannedTerm.code && <MenuItem onClick={() => actions.onClass(c, plannedTerm)}>Section and times…</MenuItem>}
        <MenuItem onClick={() => actions.onMove(c, term)}>Move to another term…</MenuItem>
        {c.options.length > 0 && <MenuItem onClick={() => actions.onSwap(c, term)}>Swap for another course…</MenuItem>}
        {c.locked && !added && <MenuItem onClick={() => actions.onUnpin(c.courseCode!)}>Let the planner place it</MenuItem>}
        {c.removable && <MenuItem onClick={() => actions.onRemove(c, term)}>Remove from plan</MenuItem>}
        <MenuItem onClick={() => actions.onDetails(c, term)}>Why it&apos;s here</MenuItem>
      </MenuContent>
    </Menu>
  )

  // A term with a published schedule: a class card, with what's been entered about it.
  if (plannedTerm.code)
    return (
      <li className="py-1">
        <ClassCard
          size="compact"
          courseCode={c.courseCode}
          title={c.title}
          credits={c.credits}
          detail={c.details}
          onOpen={actions && (() => actions.onClass(c, plannedTerm))}
          className={cn(blocked && "border-destructive")}
          actions={
            <>
              {c.deadline && <TrackingFlag deadline={c.deadline} atEdge />}
              {menu}
            </>
          }
          footer={<div className="flex flex-col gap-0.5">{notes}</div>}
        />
      </li>
    )

  return (
    <li className={cn("flex items-start gap-2 border-b border-border/70 py-2 last:border-b-0", blocked && "border-l-2 border-l-destructive pl-2")}>
      <div className={cn("flex min-w-0 flex-1 flex-col gap-0.5", blocked && "opacity-70")}>
        <p className="flex items-baseline gap-2">
          {blocked ? <Tooltip content={blocked}>{link}</Tooltip> : link}
          <span className="text-xs tabular-nums text-muted-foreground">{c.credits} cr</span>
          {c.deadline && <TrackingFlag deadline={c.deadline} />}
        </p>
        {c.title && <p className="text-sm leading-snug">{c.title}</p>}
        {notes}
      </div>
      {menu}
    </li>
  )
}

/** A small flag beside the credits; what it means shows on hover, focus or tap. */
function TrackingFlag({ deadline, atEdge = false }: { deadline: string; atEdge?: boolean }) {
  const text = `Critical Tracking: finish by ${deadline}`
  return (
    <span
      tabIndex={0}
      role="img"
      aria-label={text}
      className="group/flag relative inline-flex size-6 items-center justify-center self-center rounded-sm text-brand-orange-text outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <FlagIcon aria-hidden="true" className="size-3.5" />
      <span
        aria-hidden="true"
        className={cn("pointer-events-none invisible absolute bottom-full z-20 mb-1 w-max max-w-56 rounded-md bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground opacity-0 shadow-md ring-1 ring-foreground/10 transition-opacity group-hover/flag:visible group-hover/flag:opacity-100 group-focus/flag:visible group-focus/flag:opacity-100 motion-reduce:transition-none", atEdge ? "right-0" : "left-1/2 -translate-x-1/2")}
      >
        {text}
      </span>
    </span>
  )
}
