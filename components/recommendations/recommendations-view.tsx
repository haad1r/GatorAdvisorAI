"use client"

import * as React from "react"
import Link from "next/link"
import { CheckIcon, ChevronDownIcon, HelpCircleIcon, InfoIcon, PlusIcon, ThumbsDownIcon, ThumbsUpIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/feedback/empty-state"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toErrorPanel } from "@/lib/api/errors"
import type { LikedCourse, Recommendation, RecommendationEventName, RecommendationList } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatCourseCode } from "@/lib/format"
import { INTEREST_IDS, interestLabel } from "@/lib/survey"
import { eventBatch } from "@/lib/recommendation-events"

export function RecommendationsView() {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getRecommendations(), [api])
  const { state, retry } = useLoad<RecommendationList>(fetcher)

  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") {
    if (state.error.code === "NOT_FOUND")
      return <EmptyState size="lg" title="Recommendations need your profile" description={state.error.message} />
    return <LoadFailed error={state.error} onRetry={retry} />
  }
  return <Recommendations key={state.data.requestId} list={state.data} onReload={retry} />
}

/** The scorer names interests by id; students see the list's display text. */
const readable = (reason: string) => INTEREST_IDS.reduce((text, id) => text.replaceAll(id, interestLabel(id)), reason)

/**
 * Logs a "shown" event for each course that actually appears on screen, once per
 * list. Every send uses the list's requestId, so a repeat adds nothing.
 */
function useImpressions(list: RecommendationList) {
  const api = useApi()
  const logged = React.useRef(new Set<string>())
  const queue = React.useRef<Recommendation[]>([])
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined)

  const flush = React.useCallback(async () => {
    clearTimeout(timer.current)
    const shown = queue.current.splice(0)
    if (!shown.length) return
    const batch = eventBatch(list, list.requestId, "shown", shown)
    // One retry; a lost impression must not get in the student's way.
    const first = await api.recordRecommendationEvents(batch)
    if (!first.ok) setTimeout(() => void api.recordRecommendationEvents(batch), 3000)
  }, [api, list])

  // Leaving the page sends what's still queued.
  React.useEffect(() => () => void flush(), [flush])

  return React.useCallback(
    (item: Recommendation) => {
      if (logged.current.has(item.courseCode)) return
      logged.current.add(item.courseCode)
      queue.current.push(item)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), 500)
    },
    [flush]
  )
}

function Recommendations({ list, onReload }: { list: RecommendationList; onReload: () => void }) {
  const api = useApi()
  const onSeen = useImpressions(list)
  const [dismissed, setDismissed] = React.useState<string[]>([])
  const [announce, setAnnounce] = React.useState("")
  const [about, setAbout] = React.useState(false)
  const [showLiked, setShowLiked] = React.useState(false)
  // null until loaded; a failed read just leaves the button without a count.
  const [liked, setLiked] = React.useState<LikedCourse[] | null>(null)
  const heading = React.useRef<HTMLHeadingElement>(null)
  const aboutId = React.useId()
  const results = list.results.filter((r) => !dismissed.includes(r.courseCode))

  // Feedback given before the list arrives wins over it.
  const changed = React.useRef(new Map<string, LikedCourse | null>())
  React.useEffect(() => {
    let live = true
    void api.getLikedCourses().then((r) => {
      if (!live || !r.ok) return
      const merged = new Map(r.data.courses.map((c) => [c.courseCode, c]))
      for (const [code, c] of changed.current) {
        if (c) merged.set(code, c)
        else merged.delete(code)
      }
      setLiked([...merged.values()].sort((a, b) => a.courseCode.localeCompare(b.courseCode)))
    })
    return () => {
      live = false
    }
  }, [api])

  function onDismissed(code: string) {
    changed.current.set(code, null)
    setDismissed((d) => [...d, code])
    setLiked((l) => l && l.filter((c) => c.courseCode !== code))
    setAnnounce(`${formatCourseCode(code)} removed. It won't be recommended again.`)
    // Its card, and the focused button with it, is about to go.
    heading.current?.focus()
  }

  function onFeedback(item: Recommendation, action: Action) {
    changed.current.set(item.courseCode, action === "liked" ? { courseCode: item.courseCode, title: item.title, credits: item.credits } : null)
    setLiked((l) => {
      const rest = (l ?? []).filter((c) => c.courseCode !== item.courseCode)
      return action === "liked" ? [...rest, { courseCode: item.courseCode, title: item.title, credits: item.credits }].sort((a, b) => a.courseCode.localeCompare(b.courseCode)) : rest
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="h-10" aria-expanded={about} aria-controls={aboutId} onClick={() => setAbout((a) => !a)}>
            <InfoIcon aria-hidden="true" />
            About this list
            <ChevronDownIcon aria-hidden="true" className={about ? "rotate-180 transition-transform motion-reduce:transition-none" : "transition-transform motion-reduce:transition-none"} />
          </Button>
          <Button variant="outline" className="h-10" aria-haspopup="dialog" onClick={() => setShowLiked(true)}>
            <ThumbsUpIcon aria-hidden="true" />
            Liked
            {liked && <span className="rounded-full bg-muted px-1.5 text-xs font-semibold tabular-nums">{liked.length}</span>}
          </Button>
        </div>
        <div id={aboutId} hidden={!about}>
          <Notices list={list} />
        </div>
      </div>

      {showLiked && <LikedDialog courses={liked} targetTerm={list.targetTerm} onClose={() => setShowLiked(false)} />}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      <section aria-labelledby="recommended" className="flex flex-col gap-3">
        <h2 id="recommended" ref={heading} tabIndex={-1} className="text-lg font-semibold tracking-tight">
          Courses for {list.targetTerm}
        </h2>
        {results.length === 0 ? (
          <>
            <EmptyState
              title={dismissed.length ? "You've cleared this list" : "No courses to recommend"}
              description={
                dismissed.length
                  ? "Load the list again to see other courses."
                  : "No course could be confirmed as one you can take. Check that your courses are up to date on the Import page."
              }
            />
            <Button variant="outline" className="h-10 self-start" onClick={onReload}>
              Load again
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Courses already in your plan aren&apos;t listed.</p>
            <ol className="grid gap-3 lg:grid-cols-2">
              {results.map((item) => (
                <Card
                  key={item.courseCode}
                  item={item}
                  list={list}
                  liked={liked?.some((c) => c.courseCode === item.courseCode)}
                  onSeen={onSeen}
                  onDismissed={onDismissed}
                  onFeedback={onFeedback}
                />
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  )
}

function LikedDialog({ courses, targetTerm, onClose }: { courses: LikedCourse[] | null; targetTerm: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Liked courses</DialogTitle>
          <DialogDescription>Courses you liked on this page.</DialogDescription>
        </DialogHeader>
        {courses === null ? (
          <LoadingBlock />
        ) : courses.length === 0 ? (
          <EmptyState title="No liked courses yet" description="Like a course on the list to keep it here." />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {courses.map((c) => (
              <LikedRow key={c.courseCode} course={c} targetTerm={targetTerm} />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

function LikedRow({ course, targetTerm }: { course: LikedCourse; targetTerm: string }) {
  const api = useApi()
  const [planned, setPlanned] = React.useState<{ kind: "adding" } | { kind: "added" } | { kind: "failed"; message: string } | null>(null)
  const code = formatCourseCode(course.courseCode)
  async function add() {
    setPlanned({ kind: "adding" })
    const result = await api.addToPlan(course.courseCode, targetTerm)
    setPlanned(result.ok ? { kind: "added" } : { kind: "failed", message: result.error.message })
  }
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <Link href={`/courses/${course.courseCode.toLowerCase()}`} className="font-code text-sm font-semibold text-brand-blue underline underline-offset-4">
            {code}
          </Link>
          <p className="line-clamp-1 text-sm">{course.title ?? "Title not listed"}</p>
          {course.credits && (
            <p className="text-xs text-muted-foreground">
              {course.credits.min === course.credits.max ? course.credits.min : `${course.credits.min} to ${course.credits.max}`} credits
            </p>
          )}
        </div>
        <Button variant="outline" className="h-10 shrink-0" disabled={planned?.kind === "adding" || planned?.kind === "added"} onClick={add}>
          {planned?.kind === "added" ? <CheckIcon aria-hidden="true" /> : <PlusIcon aria-hidden="true" />}
          {planned?.kind === "added" ? "In your plan" : planned?.kind === "adding" ? "Adding…" : "Add to plan"}
          <span className="sr-only">
            {" "}
            {code} for {targetTerm}
          </span>
        </Button>
      </div>
      <p role="status" className="text-sm text-destructive empty:hidden">
        {planned?.kind === "failed" ? `${code} wasn't added. ${planned.message}` : ""}
      </p>
    </li>
  )
}

/** What this list does and doesn't take into account. */
/* /preview shows two copies, so it names them apart. */
function Notices({ list, title = "About this list" }: { list: RecommendationList; title?: string }) {
  const notes = [
    list.interestMatching &&
      (list.versions.vectors
        ? "Your interests are matched mainly to each course's subject area. An AI model's reading of course titles and descriptions has a smaller say, mostly in ordering courses that subject areas alone would leave tied. No person has reviewed its matches, so some can be wrong."
        : "Your interests are matched to each course's subject area, not its description, so matches are broad."),
    list.survey === "used" && !list.interestMatching && "You didn't pick any interests, so courses aren't matched to topics.",
    list.lowerInterestIgnored && "Topics you marked as less interesting don't lower any course yet: none of the courses here has been checked for those topics.",
    list.survey === "none" && "No interest survey is saved for you, so no preferences are applied.",
    list.survey === "unreadable" && "Your saved survey answers couldn't be read, so no preferences are applied.",
    !list.requirementProgress && "No major in the catalog is declared, so requirement progress isn't used. Choose your major in Settings.",
    list.excluded.needsCheck > 0 && `${list.excluded.needsCheck} courses are left out because eligibility or offering couldn't be confirmed.`,
    list.excluded.dismissed > 0 && `Courses you marked not interested are left out (${list.excluded.dismissed}).`,
    "Without picked interests, or while you're exploring, similar topics are spread down the list. Ties are listed by course code.",
    ...list.caveats,
    "A recommendation doesn't register or plan a course. Confirm your choices with your advisor.",
  ].filter((n): n is string => !!n)
  const heading = React.useId()
  return (
    <section aria-labelledby={heading} className="rounded-xl bg-muted px-5 py-4">
      <h2 id={heading} className="text-sm font-semibold">
        {title}
      </h2>
      <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <Link href="/settings/survey" className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-brand-blue underline underline-offset-4">
        {list.survey === "none" ? "Take the interest survey" : "Retake the interest survey"}
      </Link>
    </section>
  )
}

type Action = Extract<RecommendationEventName, "liked" | "disliked" | "not_interested">

function Card({
  item,
  list,
  liked,
  onSeen,
  onDismissed,
  onFeedback,
}: {
  item: Recommendation
  list: RecommendationList
  liked?: boolean
  onSeen: (item: Recommendation) => void
  onDismissed: (code: string) => void
  onFeedback?: (item: Recommendation, action: Action) => void
}) {
  const api = useApi()
  const ref = React.useRef<HTMLLIElement>(null)
  const [saved, setSaved] = React.useState<Action | null>(null)
  const [pending, setPending] = React.useState<Action | null>(null)
  const [failed, setFailed] = React.useState<{ action: Action; requestId: string; message: string } | null>(null)
  const [planned, setPlanned] = React.useState<{ kind: "adding" } | { kind: "added" } | { kind: "failed"; message: string } | null>(null)
  const code = formatCourseCode(item.courseCode)
  const titleId = `rec-${item.courseCode}`
  // Liked courses load after the list; a like from an earlier visit shows as pressed.
  const pressed = saved ?? (liked ? "liked" : null)

  React.useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onSeen(item)
      },
      { threshold: 0.5 }
    )
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [item, onSeen])

  async function send(action: Action) {
    if (pending || pressed === action) return
    // Retrying the same choice reuses its id, so it is never counted twice.
    const requestId = failed?.action === action ? failed.requestId : crypto.randomUUID()
    setPending(action)
    setFailed(null)
    const result = await api.recordRecommendationEvents(eventBatch(list, requestId, action, [item]))
    setPending(null)
    if (!result.ok) return setFailed({ action, requestId, message: toErrorPanel(result.error).description })
    if (action === "not_interested") return onDismissed(item.courseCode)
    setSaved(action)
    onFeedback?.(item, action)
  }

  /* The server checks again: the planner must place the course in that term, or nothing is saved. */
  async function addToPlan() {
    if (planned?.kind === "adding" || planned?.kind === "added") return
    setPlanned({ kind: "adding" })
    const result = await api.addToPlan(item.courseCode, list.targetTerm)
    if (!result.ok) return setPlanned({ kind: "failed", message: result.error.message })
    setPlanned({ kind: "added" })
    // Feedback for the AI team; the plan is already saved, so a failure here isn't shown.
    void api.recordRecommendationEvents(eventBatch(list, crypto.randomUUID(), "added_to_plan", [item]))
  }

  const Eligibility = item.eligibility === "eligible" ? CheckIcon : HelpCircleIcon
  const Offering = item.offering.status === "confirmed" ? CheckIcon : HelpCircleIcon

  return (
    <li ref={ref} aria-labelledby={titleId} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div>
        <h3 id={titleId} className="text-base font-semibold">
          <Link href={`/courses/${item.courseCode.toLowerCase()}`} className="text-brand-blue underline underline-offset-4">
            {code}
          </Link>{" "}
          <span className="font-normal">{item.title}</span>
        </h3>
        <p className="text-xs text-muted-foreground">
          {item.credits ? `${item.credits.min === item.credits.max ? item.credits.min : `${item.credits.min} to ${item.credits.max}`} credits` : "Credits not listed"}
        </p>
      </div>

      {/* Words and an icon, never color alone. */}
      <ul className="flex flex-col gap-1 text-sm">
        <li className="flex items-start gap-2">
          <Eligibility aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {item.eligibility === "eligible" ? `Eligible for ${list.targetTerm}` : `Eligible for ${list.targetTerm} only if you pass your current courses`}
        </li>
        <li className="flex items-start gap-2">
          <Offering aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {item.offering.status === "confirmed" ? "In that term's schedule (check sections and seats)" : "Offered in past terms, not yet scheduled"}
        </li>
      </ul>

      <RecommendationReasons item={item} />

      <div className="text-sm">
        <h4 className="font-medium">Requirements</h4>
        {item.slot.requirements.length ? (
          <ul className="list-disc pl-5">
            {item.slot.requirements.map((r, i) => (
              <li key={i}>
                {r.status === "open" ? "Can count toward" : "Might count toward (not confirmed)"}: {r.name} ({r.programName})
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            {item.slot.fillsRequirement === "unknown" ? "Unknown whether it counts toward your degree." : "No open requirement lists it. It may still count as an elective."}
          </p>
        )}
      </div>

      <details className="text-sm">
        <summary className="min-h-10 cursor-pointer py-2 font-medium">Eligibility evidence for {code}</summary>
        <ul className="list-disc pl-5 text-muted-foreground">
          {(item.evidence.requisites.length ? item.evidence.requisites : ["The catalog lists no prerequisite or corequisite."]).map((r) => (
            <li key={r}>{r}</li>
          ))}
          {item.evidence.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
          <li>{item.offering.message}</li>
        </ul>
      </details>

      <div role="group" aria-label={`Feedback on ${code}`} className="mt-auto flex flex-wrap gap-2">
        <Button variant={pressed === "liked" ? "default" : "outline"} className="h-10" aria-pressed={pressed === "liked"} aria-label={`Like ${code}`} disabled={pending !== null} onClick={() => send("liked")}>
          <ThumbsUpIcon aria-hidden="true" />
          Like
        </Button>
        <Button variant={pressed === "disliked" ? "default" : "outline"} className="h-10" aria-pressed={pressed === "disliked"} aria-label={`Dislike ${code}`} disabled={pending !== null} onClick={() => send("disliked")}>
          <ThumbsDownIcon aria-hidden="true" />
          Dislike
        </Button>
        <Button variant="ghost" className="h-10" aria-label={`Not interested in ${code}`} disabled={pending !== null} onClick={() => send("not_interested")}>
          <XIcon aria-hidden="true" />
          Not interested
        </Button>
        <Button
          variant="outline"
          className="h-10"
          disabled={planned?.kind === "adding" || planned?.kind === "added"}
          onClick={addToPlan}
        >
          <PlusIcon aria-hidden="true" />
          {planned?.kind === "added" ? "In your plan" : planned?.kind === "adding" ? "Adding…" : "Add to plan"}
          <span className="sr-only">
            {" "}
            {code} for {list.targetTerm}
          </span>
        </Button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {planned?.kind === "added" && (
          <>
            Added to your plan for {list.targetTerm}.{" "}
            <Link href="/plan" className="text-brand-blue underline underline-offset-4">
              Open plan
            </Link>
          </>
        )}
      </p>
      {planned?.kind === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          {code} wasn&apos;t added. {planned.message}
        </p>
      )}

      <p aria-live="polite" className="text-xs text-muted-foreground empty:hidden">
        {pending ? "Saving…" : saved ? "Feedback saved." : ""}
      </p>
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <p>
            Your feedback on {code} wasn&apos;t saved. {failed.message}
          </p>
          <Button variant="outline" className="h-10" onClick={() => send(failed.action)}>
            Try again
          </Button>
        </div>
      )}
    </li>
  )
}

/* Shown on /preview. */
export { Card as RecommendationCard, Notices as RecommendationNotices }

export function RecommendationReasons({ item }: { item: Pick<Recommendation, "reasons" | "reasonSource"> }) {
  return (
    <div className="text-sm">
      <h4 className="font-medium">{item.reasonSource === "course_facts" ? "Course facts" : "Why it's here"}</h4>
      {item.reasonSource === "course_facts" && (
        <p className="text-muted-foreground">These facts describe the course; they do not explain its model rank.</p>
      )}
      {item.reasons.length ? (
        <ul className="list-disc pl-5">
          {item.reasons.map((r) => (
            <li key={r}>{readable(r)}</li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">You can take it. Nothing in your degree audit or answers ranks it higher.</p>
      )}
    </div>
  )
}
