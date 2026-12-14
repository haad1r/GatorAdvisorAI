"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, ArrowLeftRightIcon, BanIcon, CalendarCheckIcon, ChevronDownIcon, EllipsisIcon, FlagIcon, LinkIcon, PinIcon, PlusIcon, WaypointsIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { ClassCard } from "@/components/classes/class-card"
import { CourseFlag } from "@/components/classes/course-flag"
import { Tooltip } from "@/components/ui/tooltip"
import type { PlanCheckItem, PlanCourse, PlanHistoryTerm, PlanMoveOption, PlanSwapOption, PlanTerm, PlanView } from "@/lib/api/types"
import { emptySummer } from "@/lib/plan-optimistic"
import { codeOfTerm } from "@/lib/terms"
import { lastName } from "@/lib/class-summary"
import { formatCourseCode } from "@/lib/format"
import { courseProblems, termProblems } from "@/lib/plan-checks"

export type CourseActions = {
  /** forHours: a course chosen for credits described in words, which takes their place. */
  onAdd: (term: string, forHours?: { group: string; name: string }) => void
  onMove: (course: PlanCourse, term: string) => void
  onSwap: (course: PlanCourse, term: string) => void
  /** The course's info: what it is, and why it's in this term. */
  onDetails: (course: PlanCourse, term: string) => void
  /** A class taken or under way: its teacher, times and grade. */
  onTaken: (course: HistoryCourse, term: PlanHistoryTerm) => void
  /** The course comes out of the plan and nothing replaces it. */
  onRemove: (course: PlanCourse, term: string) => void
  /** Release a class the student put in a term, so the planner places it again. */
  onUnpin: (courseCode: string) => void
  /** Open the section and times for a class in a term with a published schedule. */
  onClass: (course: PlanCourse, term: PlanTerm) => void
}

/**
 * Move mode: the plan becomes the picker. Classes to trade places with and
 * terms to add the class to are buttons; the ones that break nothing are outlined.
 */
export type MoveMode = {
  courseCode: string
  from: string
  /** Null while they load. */
  terms: Map<string, PlanMoveOption> | null
  swaps: Map<string, PlanSwapOption> | null
  onAdd: (option: PlanMoveOption) => void
  onSwap: (option: PlanSwapOption) => void
}

/** A suggested spot in move mode: dashed, so it never reads as the solid Upcoming outline. */
const SUGGESTED = "outline-2 outline-offset-2 outline-dashed outline-brand-blue"
/** Classes get room between them in every term, without boxes. */
const ROW = "rounded-lg bg-muted/50 px-3 py-2"

type HistoryCourse = PlanHistoryTerm["courses"][number]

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
export function PlanYears({ plan, actions, editing = true, moving }: { plan: PlanView; actions?: CourseActions; editing?: boolean; moving?: MoveMode }) {
  // While moving, every summer the class could go to shows, including ones the plan doesn't use yet.
  const unused = moving?.terms ? [...moving.terms.keys()].filter((t) => t.startsWith("Summer") && !plan.terms.some((p) => p.term === t)) : []
  const terms = unused.length ? [...plan.terms, ...unused.map(emptySummer)].sort((a, b) => codeOfTerm(a.term).localeCompare(codeOfTerm(b.term))) : plan.terms
  const slots: Slot[] = [...plan.history.map((term): Slot => ({ kind: "history", term })), ...terms.map((term): Slot => ({ kind: "plan", term }))]
  const years = new Map<number, { label: string; slots: Slot[]; summer: boolean }>()
  for (const s of slots) {
    const y = schoolYear(s.term.term)
    if (!years.has(y.key)) years.set(y.key, { label: y.label, slots: [], summer: false })
    const year = years.get(y.key)!
    year.slots.push(s)
    if (s.term.term.startsWith("Summer")) year.summer = true
  }
  const first = plan.terms.find((t) => t.credits > 0)?.term
  // A chosen summer with nothing in it yet doesn't take Upcoming from the fall after it.
  const upcoming = (plan.terms.find((t) => t.courses.length > 0) ?? plan.terms[0])?.term

  return (
    <div className="flex flex-col gap-6">
      {editing && plan.earlier && (
        <p className="text-sm text-muted-foreground">
          {plan.earlier.credits} transfer and exam credits from {plan.earlier.courses} {plan.earlier.courses === 1 ? "course" : "courses"}.
        </p>
      )}
      <ol className="flex flex-col gap-10">
        {[...years.values()].map((year) => (
          <li key={year.label} className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-muted-foreground">
              <span className="sr-only">School year </span>
              {year.label}
            </h3>
            {/* Only a year with a summer gives up width for a third column. */}
            <ul className={cn("grid gap-x-8 gap-y-4", year.summer ? "lg:grid-cols-3" : "lg:grid-cols-2")}>
              {(year.summer ? SEASONS : SEASONS.slice(0, 2)).map((season) => {
                const slot = year.slots.find((s) => s.term.term.startsWith(season))
                if (!slot) return <li key={season} aria-hidden="true" className="hidden lg:block" />
                return slot.kind === "history" ? (
                  <HistoryColumn key={season} term={slot.term} onOpen={moving ? undefined : actions?.onTaken} />
                ) : (
                  <TermColumn key={season} term={slot.term} plan={plan} startOpen={slot.term.term === first} upcoming={slot.term.term === upcoming} actions={actions} moving={moving} />
                )
              })}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Past terms opened or closed on a phone, kept while the page is open so a plan that reloads (after a grade) keeps them. */
const historyOpen = new Map<string, boolean>()

/** A term already taken or under way: what the record has, with grades. Each class opens its teacher, times and grade. */
function HistoryColumn({ term, onOpen }: { term: PlanHistoryTerm; onOpen?: (course: HistoryCourse, term: PlanHistoryTerm) => void }) {
  const [open, setShown] = React.useState(() => historyOpen.get(term.term) ?? term.status === "now")
  const setOpen = (next: boolean) => {
    historyOpen.set(term.term, next)
    setShown(next)
  }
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
      <ul id={`${id}-courses`} className={cn("flex flex-col gap-2", !open && "hidden lg:flex")}>
        {term.courses.map((c) => {
          const code = formatCourseCode(c.courseCode)
          const teacher = c.details?.instructors.map((i) => lastName(i.name)).join(", ")
          return (
            <li key={c.courseCode} className={cn("group/row relative isolate flex items-start gap-2", ROW, onOpen && "transition-colors hover:bg-muted motion-reduce:transition-none")}>
              {onOpen && (
                <button type="button" onClick={() => onOpen(c, term)} className="absolute inset-0 cursor-pointer rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring">
                  <span className="sr-only">
                    {code} teacher, times and grade
                  </span>
                </button>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="flex items-baseline gap-2">
                  <Link href={`/courses/${c.courseCode.toLowerCase()}`} className="relative z-10 font-mono text-sm font-semibold text-brand-blue underline-offset-4 hover:underline">
                    {code}
                  </Link>
                  <span className="text-xs tabular-nums text-muted-foreground">{c.credits} cr</span>
                </p>
                {c.title && <p className="text-sm leading-snug text-muted-foreground">{c.title}</p>}
                {teacher && <p className="text-xs text-muted-foreground">{teacher}</p>}
                {c.transfer && <p className="text-xs text-muted-foreground">Transfer</p>}
              </div>
              <HistoryGrade status={term.status} grade={c.grade} />
            </li>
          )
        })}
      </ul>
    </li>
  )
}

/** Done: the grade, where "In progress" sits for this term. This term: "In progress", and the grade beside it once picked. */
function HistoryGrade({ status, grade }: { status: PlanHistoryTerm["status"]; grade: string | null }) {
  if (status === "now")
    return (
      <span className="flex shrink-0 items-baseline gap-2 text-sm">
        <span className="text-muted-foreground">In progress</span>
        {grade && <span className="font-semibold tabular-nums">{grade}</span>}
      </span>
    )
  return <span className={cn("shrink-0 text-sm tabular-nums", grade ? "font-semibold" : "text-muted-foreground")}>{grade ?? "No grade"}</span>
}

function TermColumn({
  term,
  plan,
  startOpen,
  upcoming = false,
  actions,
  moving,
}: {
  term: PlanTerm
  plan: PlanView
  startOpen: boolean
  upcoming?: boolean
  actions?: CourseActions
  moving?: MoveMode
}) {
  const [folded, setOpen] = React.useState(startOpen)
  // Every target has to be reachable while moving, so folded terms open.
  const open = folded || !!moving
  const id = `term-${term.term.replace(" ", "-").toLowerCase()}`
  const scale = term.summer ? 12 : Math.max(plan.load, term.credits)
  const problems = termProblems(plan.checks, term.term)
  const codes = term.courses.flatMap((c) => (c.courseCode ? [formatCourseCode(c.courseCode)] : []))
  const preview = codes.slice(0, 3).join(", ") + (codes.length > 3 ? ` and ${codes.length - 3} more` : "")

  return (
    <li className={cn("relative flex flex-col gap-2", upcoming ? "-mx-3 mt-2 rounded-xl border-2 border-brand-blue px-3 pt-4 pb-2" : "border-t border-border pt-3")}>
      {/* The label sits on the outline, in its colour. */}
      {upcoming && (
        <span className="absolute -top-2.5 left-3 bg-background px-1.5 text-xs leading-5 font-semibold text-brand-blue">Upcoming</span>
      )}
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
            {upcoming && <span className="sr-only">, upcoming</span>}
          </button>
          <span className="hidden lg:inline">
            {term.term}
            {upcoming && <span className="sr-only">, upcoming</span>}
          </span>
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
          <ul className="flex flex-col gap-2">
            {term.courses.map((c, i) =>
              moving ? (
                <MoveTarget key={`${c.courseCode ?? c.label}-${i}`} course={c} term={term.term} moving={moving} />
              ) : (
                <CourseLine key={`${c.courseCode ?? c.label}-${i}`} course={c} term={term.term} plannedTerm={term} problems={problems} actions={actions} />
              )
            )}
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
        {moving ? (
          <AddHere term={term.term} moving={moving} />
        ) : (
          actions && (
            <Button variant="ghost" className="h-10 self-start px-2 text-muted-foreground" onClick={() => actions.onAdd(term.term)}>
              <PlusIcon aria-hidden="true" />
              Add a course<span className="sr-only"> to {term.term}</span>
            </Button>
          )
        )}
      </div>
    </li>
  )
}

function CourseLine({ course: c, term, plannedTerm, problems = [], actions }: { course: PlanCourse; term: string; plannedTerm: PlanTerm; problems?: PlanCheckItem[]; actions?: CourseActions }) {
  if (!c.courseCode) {
    const name = c.requirement ?? c.label
    return (
      <li className="flex items-start gap-2 rounded-lg border border-dashed border-input py-2 pr-1 pl-3">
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
  const flags: { icon: typeof FlagIcon; text: string; alert?: boolean }[] = []
  const wrong = courseProblems(problems, c.courseCode)
  if (wrong.length) flags.push({ icon: AlertTriangleIcon, text: wrong.join(" "), alert: true })
  if (c.deadline) flags.push({ icon: FlagIcon, text: `Critical Tracking: finish by ${c.deadline}`, alert: true })
  if (c.takeWith.length) flags.push({ icon: LinkIcon, text: `Take with ${c.takeWith.map(formatCourseCode).join(", ")}` })
  if (c.unlocks >= KEY_PREREQUISITE) flags.push({ icon: WaypointsIcon, text: `${c.unlocks} later courses need this` })
  if (c.registered) flags.push({ icon: CalendarCheckIcon, text: "Registered" })
  const added = c.locked && c.requirement === "Your pick"
  if (c.locked) flags.push({ icon: PinIcon, text: added ? "You added this" : "You placed this here" })
  const blocked = c.blockedBy.length ? `Needs ${c.blockedBy.map(formatCourseCode).join(" and ")} first, which you removed.` : null
  const link = (
    <Link
      href={`/courses/${c.courseCode.toLowerCase()}`}
      className={cn("relative z-10 font-mono text-sm font-semibold underline-offset-4 hover:underline", blocked ? "text-destructive" : "text-brand-blue")}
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
    </>
  )
  const icons = flags.map((f) => <CourseFlag key={f.text} {...f} />)
  const menu = actions && (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="icon" className="relative z-10 -mr-2 size-10 shrink-0 text-muted-foreground" aria-label={`Change ${code}`} />}>
        <EllipsisIcon aria-hidden="true" />
      </MenuTrigger>
      <MenuContent>
        {plannedTerm.code && <MenuItem onClick={() => actions.onClass(c, plannedTerm)}>Class and times…</MenuItem>}
        <MenuItem onClick={() => actions.onMove(c, term)}>Move…</MenuItem>
        {c.locked && !added && <MenuItem onClick={() => actions.onUnpin(c.courseCode!)}>Let the planner place it</MenuItem>}
        {c.options.length > 0 && <MenuItem onClick={() => actions.onSwap(c, term)}>Replace with another course…</MenuItem>}
        {c.removable && <MenuItem onClick={() => actions.onRemove(c, term)}>Remove from plan</MenuItem>}
      </MenuContent>
    </Menu>
  )

  // A term with a published schedule: a class card, with what's been entered about it.
  if (plannedTerm.code)
    return (
      <li>
        <ClassCard
          courseCode={c.courseCode}
          title={c.title}
          credits={c.credits}
          detail={c.details}
          onOpen={actions && (() => actions.onClass(c, plannedTerm))}
          className={cn(blocked && "border-destructive")}
          actions={
            <>
              {icons}
              {menu}
            </>
          }
          footer={<div className="flex flex-col gap-0.5">{notes}</div>}
        />
      </li>
    )

  return (
    <li className={cn("relative isolate flex items-start gap-2", ROW, blocked && "border-l-2 border-l-destructive", actions && "transition-colors hover:bg-muted motion-reduce:transition-none")}>
      {actions && (
        <button type="button" onClick={() => actions.onDetails(c, term)} className="absolute inset-0 cursor-pointer rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring">
          <span className="sr-only">About {code}</span>
        </button>
      )}
      <div className={cn("flex min-w-0 flex-1 flex-col gap-0.5", blocked && "opacity-70")}>
        <p className="flex items-baseline gap-2">
          {blocked ? <Tooltip content={blocked}>{link}</Tooltip> : link}
          <span className="text-xs tabular-nums text-muted-foreground">{c.credits} cr</span>
        </p>
        {c.title && <p className="text-sm leading-snug">{c.title}</p>}
        {notes}
      </div>
      <div className="relative z-10 flex shrink-0 items-center">
        {icons}
        {menu}
      </div>
    </li>
  )
}

/** A class in move mode: the one moving, a class to trade places with, or neither (credits to choose). */
function MoveTarget({ course: c, term, moving }: { course: PlanCourse; term: string; moving: MoveMode }) {
  const code = c.courseCode ? formatCourseCode(c.courseCode) : null
  const body = (
    <>
      <span className="flex items-baseline gap-2">
        <span className={cn("font-mono text-sm font-semibold", code ? "text-brand-blue" : "text-muted-foreground")}>{code ?? c.requirement ?? c.label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{c.credits} cr</span>
      </span>
      {c.title && <span className="block text-sm leading-snug">{c.title}</span>}
    </>
  )
  if (c.courseCode === moving.courseCode)
    return (
      <li className={cn(ROW, "bg-brand-blue/10 ring-2 ring-brand-blue")}>
        {body}
        <span className="mt-1 block text-xs font-semibold text-brand-blue">Moving</span>
      </li>
    )
  const swap = c.courseCode ? moving.swaps?.get(c.courseCode) : undefined
  if (!swap) return <li className={ROW}>{body}</li>
  const why = `swap-${c.courseCode}-why`
  return (
    <li>
      <button
        type="button"
        onClick={() => moving.onSwap(swap)}
        aria-describedby={swap.ok ? undefined : why}
        className={cn(
          ROW,
          "flex w-full items-start justify-between gap-2 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none",
          swap.ok && SUGGESTED
        )}
      >
        <span className="min-w-0">
          <span className="sr-only">Swap with </span>
          {body}
          <span className="sr-only"> in {term}</span>
        </span>
        <ArrowLeftRightIcon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", swap.ok ? "text-brand-blue" : "text-muted-foreground")} />
      </button>
      {!swap.ok && (
        <span id={why} className="sr-only">
          {swap.issues.join(" ")}
        </span>
      )}
    </li>
  )
}

/** In move mode, a term's Add button puts the moving class there. */
function AddHere({ term, moving }: { term: string; moving: MoveMode }) {
  if (term === moving.from) return null
  const option = moving.terms?.get(term)
  const why = `add-${term.replace(" ", "-")}-why`
  return (
    <>
      <Button
        variant="ghost"
        disabled={!option}
        onClick={() => option && moving.onAdd(option)}
        aria-describedby={option && !option.ok ? why : undefined}
        className={cn("h-10 self-start px-3 text-brand-blue", option?.ok && SUGGESTED)}
      >
        <PlusIcon aria-hidden="true" />
        Add here<span className="sr-only"> in {term}</span>
      </Button>
      {option && !option.ok && (
        <span id={why} className="sr-only">
          {option.issues.join(" ")}
        </span>
      )}
      {moving.terms && !option && <span className="px-3 text-xs text-muted-foreground">{formatCourseCode(moving.courseCode)} can&apos;t go in this term.</span>}
    </>
  )
}
