"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeftIcon, ArrowUpIcon, MinusIcon, PlusIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { SummerChips, summersBetween } from "@/components/plan/summer-chips"
import { MAX_PLANS } from "@/components/plan/plan-tabs"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, PlanEstimate, PlanRequest, PlanResponse, PlanView } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { MAX_CREDIT_CAP, MAX_PLAN_PROGRAMS, MIN_CREDIT_CAP, termIndex } from "@/lib/plan"

type Kind = "major" | "minor" | "certificate"
type Program = { id: string; name: string; label: string; kind: Kind }
type Share = PlanEstimate["programs"][number]
type Setup = { base: PlanResponse; programs: Program[]; major: string | null }

const KIND: Record<Kind, string> = { major: "Major", minor: "Minor", certificate: "Certificate" }
const EARLIEST = "earliest"
const MATCHES = 8
/** One colour per program in the summary bar, from the design tokens, in order. */
const SWATCH = ["bg-primary", "bg-brand-blue", "bg-track-done", "bg-event-lab", "bg-brand-orange-text", "bg-muted-foreground"]
/** Without a graduation term ("as soon as possible"), summers are offered this many fall and spring terms ahead. */
const SUMMER_HORIZON = 8

/** What a program adds, as words: unknown stays unknown, and a number the planner had blockers for is "about". */
const addsText = (share: Share) => (share.adds === null ? "Can't tell" : `${share.blockers > 0 ? "about " : ""}${share.adds >= 0 ? "+" : ""}${share.adds}`)

export function NewPlan() {
  const api = useApi()
  const fetcher = React.useCallback(async () => {
    const [base, profile, ...lists] = await Promise.all([
      api.getPlan(),
      api.getProfile(),
      api.getPrograms("major"),
      api.getPrograms("minor"),
      api.getPrograms("certificate"),
    ])
    if (!base.ok) return base
    const kinds: Kind[] = ["major", "minor", "certificate"]
    const programs = lists.flatMap((l, i) =>
      l.ok
        ? l.data.programs.map((p) => ({ id: p.id, name: p.name, label: `${p.degree ? `${p.name}, ${p.degree}` : p.name}${p.online ? " (UF Online)" : ""}`, kind: kinds[i] }))
        : []
    )
    const major = profile.ok && programs.some((p) => p.id === profile.data.major) ? profile.data.major : null
    return { ok: true as const, data: { base: base.data, programs, major } }
  }, [api])
  const { state, retry } = useLoad<Setup>(fetcher)
  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") return <LoadFailed error={state.error} onRetry={retry} />
  if (state.data.base.plans.length >= MAX_PLANS)
    return (
      <div className="flex flex-col items-start gap-4">
        <EmptyState size="lg" title={`You have ${MAX_PLANS} plans, the most you can keep`} description="Delete one on the Plan page to set up another." />
        <Link href="/plan" className={cn(buttonVariants({ variant: "outline" }), "h-10")}>
          Back to your plans
        </Link>
      </div>
    )
  return <Form setup={state.data} />
}

function Form({ setup }: { setup: Setup }) {
  const api = useApi()
  const router = useRouter()
  const { base, programs: catalog, major } = setup
  const byId = React.useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog])
  const start = base.termOptions[0]

  const [chosen, setChosen] = React.useState<string[]>(major ? [major] : [])
  const [load, setLoad] = React.useState(base.defaults.creditCap)
  const [graduate, setGraduate] = React.useState<string>(base.defaults.targetTerm)
  const [summers, setSummers] = React.useState<string[]>([])
  const [name, setName] = React.useState<string | null>(null)
  const [creating, setCreating] = React.useState(false)
  const [error, setError] = React.useState<ApiError | null>(null)

  const earliest = graduate === EARLIEST
  const last = earliest ? (base.termOptions[SUMMER_HORIZON] ?? base.termOptions.at(-1)!) : graduate
  const offered = summersBetween(start, last)
  const picked = summers.filter((s) => offered.includes(s))
  const autoName = chosen.map((id) => byId.get(id)?.name ?? id).join(" + ").slice(0, 60) || "New plan"
  const planName = name ?? autoName

  const request: PlanRequest = {
    targetTerm: earliest ? base.defaults.targetTerm : graduate,
    targetMode: earliest ? "earliest" : "chosen",
    creditCap: load,
    summer: picked.length > 0,
    summerTerms: picked,
    locks: [],
    prefer: [],
    removed: [],
    ...(chosen.length && { programIds: chosen }),
  }

  const estimate = useDebounced(React.useCallback(() => (chosen.length ? api.estimatePlan(chosen) : null), [api, chosen]), 300)
  const fitKey = JSON.stringify(request)
  const fit = useDebounced(
    React.useCallback(() => (chosen.length ? api.generatePlan(JSON.parse(fitKey) as PlanRequest) : null), [api, chosen.length, fitKey]),
    500
  )

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!chosen.length || creating) return
    setCreating(true)
    setError(null)
    const result = await api.createPlan({ name: planName, request })
    if (!result.ok) {
      setCreating(false)
      return setError(result.error)
    }
    router.push(result.data.saved ? `/plan?plan=${encodeURIComponent(result.data.saved.id)}` : "/plan")
  }

  const move = (id: string) => setChosen((c) => [id, ...c.filter((x) => x !== id)])
  const remove = (id: string) => setChosen((c) => c.filter((x) => x !== id))
  const add = (id: string) => setChosen((c) => (c.includes(id) || c.length >= MAX_PLAN_PROGRAMS ? c : [...c, id]))
  const shareOf = (id: string) => estimate.data?.programs.find((p) => p.id === id)

  const summary = { estimate, fit, chosen, byId, load, earliest, graduate, planName, creating, shareOf }

  return (
    <div className="flex flex-col gap-6">
      <Link href="/plan" className="flex min-h-10 items-center gap-1.5 self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        Back to your plans
      </Link>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <form id="new-plan" onSubmit={create} className="flex flex-col rounded-xl border border-border bg-card" noValidate>
          <Section id="new-programs" title="Programs" note="Majors, minors and certificates. The first one leads the plan.">
            {chosen.length === 0 ? (
              <p className="rounded-lg border border-dashed border-input px-4 py-3 text-sm text-muted-foreground">Add at least one program to build a plan.</p>
            ) : (
              <ol className="flex flex-col">
                {chosen.map((id, i) => {
                  const p = byId.get(id)
                  const share = shareOf(id)
                  return (
                    <li key={id} className="flex items-center gap-3 border-b border-border py-3 first:pt-0">
                      <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", SWATCH[i % SWATCH.length])} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">{p?.label ?? id}</span>
                        <span className="text-sm text-muted-foreground">
                          {KIND[p?.kind ?? "major"]}
                          {id === major && ", your declared major"}
                          <span className="tabular-nums sm:hidden">{share && !estimate.error && `, ${addsText(share)}${share.adds === null ? "" : " credits"}`}</span>
                        </span>
                      </span>
                      <span className="hidden shrink-0 text-right text-sm tabular-nums sm:block" aria-live="polite">
                        {estimate.error ? (
                          <span className="text-muted-foreground">Not counted</span>
                        ) : !share ? (
                          <span className="text-muted-foreground">Counting…</span>
                        ) : share.adds === null ? (
                          <span className="text-muted-foreground">Can&apos;t tell</span>
                        ) : (
                          <>
                            <span className="font-semibold">{addsText(share)}</span> <span className="text-muted-foreground">credits</span>
                          </>
                        )}
                      </span>
                      {i > 0 ? (
                        <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground" aria-label={`Make ${p?.name ?? id} lead the plan`} onClick={() => move(id)}>
                          <ArrowUpIcon aria-hidden="true" />
                        </Button>
                      ) : (
                        <span aria-hidden="true" className="hidden size-10 shrink-0 sm:block" />
                      )}
                      <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground" aria-label={`Remove ${p?.name ?? id}`} onClick={() => remove(id)}>
                        <XIcon aria-hidden="true" />
                      </Button>
                    </li>
                  )
                })}
              </ol>
            )}
            {estimate.error && (
              <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                Couldn&apos;t count credits right now. You can still create the plan.
                <Button type="button" variant="link" className="h-8 px-0" onClick={estimate.retry}>
                  Try again
                </Button>
              </p>
            )}
            {chosen.length < MAX_PLAN_PROGRAMS ? (
              <ProgramSearch programs={catalog.filter((p) => !chosen.includes(p.id))} onPick={add} />
            ) : (
              <p className="text-sm text-muted-foreground">{MAX_PLAN_PROGRAMS} programs is the most one plan can cover.</p>
            )}
          </Section>

          <Section id="new-pace" title="Pace" note="You can change all of these later from the plan.">
            <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
              <div role="group" aria-labelledby="new-load-label" className="flex flex-col gap-1.5">
                <span id="new-load-label" className="text-sm font-medium">
                  Credits per term
                </span>
                <div className="flex items-center gap-1">
                  <Button type="button" variant="outline" size="icon" className="size-10" aria-label="Fewer credits per term" disabled={load <= MIN_CREDIT_CAP} onClick={() => setLoad(load - 1)}>
                    <MinusIcon aria-hidden="true" />
                  </Button>
                  <output aria-live="polite" className="w-12 text-center text-2xl font-semibold tabular-nums">
                    {load}
                  </output>
                  <Button type="button" variant="outline" size="icon" className="size-10" aria-label="More credits per term" disabled={load >= MAX_CREDIT_CAP} onClick={() => setLoad(load + 1)}>
                    <PlusIcon aria-hidden="true" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">The most in a fall or spring term.</p>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Start</span>
                <p className="flex min-h-10 items-center text-lg font-semibold">{start}</p>
                <p className="text-xs text-muted-foreground">Your next term.</p>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2 sm:max-w-xs">
                <Label htmlFor="new-graduate">Graduate</Label>
                <NativeSelect id="new-graduate" value={graduate} onChange={(e) => setGraduate(e.target.value)}>
                  <option value={EARLIEST}>As soon as possible</option>
                  {base.termOptions.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="flex flex-col gap-2 sm:col-span-2">
                <span id="new-summers-label" className="text-sm font-medium">
                  Summers
                </span>
                <SummerChips
                  summers={offered}
                  chosen={picked}
                  labelledBy="new-summers-label"
                  describedBy="new-summers-note"
                  onToggle={(s, on) => setSummers((list) => (on ? [...list, s].sort((a, b) => termIndex(a) - termIndex(b)) : list.filter((x) => x !== s)))}
                />
                <p id="new-summers-note" className="text-xs text-muted-foreground">
                  About 6 credits in each summer you pick.
                </p>
              </div>
            </div>
          </Section>

          <Section id="new-name" title="Name" note="Shown on the plan's tab.">
            <div className="flex flex-col gap-1.5 sm:max-w-md">
              <Label htmlFor="new-plan-name" className="sr-only">
                Plan name
              </Label>
              <Input id="new-plan-name" value={planName} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => !name?.trim() && setName(null)} />
            </div>
          </Section>

          {error && (
            <div className="border-t border-border px-5 py-5 sm:px-7">
              <ErrorPanel {...toErrorPanel(error)} />
            </div>
          )}
        </form>

        <aside aria-labelledby="new-summary" className="hidden lg:sticky lg:top-8 lg:block">
          <Summary {...summary} />
        </aside>
      </div>

      {/* Phones: the total and Create stay in reach above the tab bar. */}
      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex items-center justify-between gap-4 border-t border-border bg-background/95 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {estimate.data ? (
            estimate.data.total === null ? (
              "Credits can't be told yet"
            ) : (
              <>
                About <span className="text-lg font-semibold text-foreground tabular-nums">{estimate.data.total}</span> credits to take
              </>
            )
          ) : chosen.length ? (
            "Counting credits…"
          ) : (
            "Add a program"
          )}
        </p>
        <Button type="submit" form="new-plan" className="h-11 shrink-0 px-5" disabled={!chosen.length || creating}>
          {creating ? "Creating…" : "Create plan"}
        </Button>
      </div>
    </div>
  )
}

function Section({ id, title, note, children }: { id: string; title: string; note: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-5 border-t border-border px-5 py-6 first:border-t-0 sm:px-7 sm:py-7">
      <div className="flex flex-col gap-0.5">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
    </section>
  )
}

/** Type to filter every major, minor and certificate; Enter takes the first match. */
function ProgramSearch({ programs, onPick }: { programs: Program[]; onPick: (id: string) => void }) {
  const [query, setQuery] = React.useState("")
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = words.length ? programs.filter((p) => words.every((w) => `${p.label} ${KIND[p.kind]}`.toLowerCase().includes(w))).slice(0, MATCHES) : []
  const pick = (id: string) => {
    onPick(id)
    setQuery("")
  }
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="new-program-search">Add a major, minor or certificate</Label>
      <Input
        id="new-program-search"
        value={query}
        autoComplete="off"
        placeholder="Statistics, Mathematics, Finance…"
        aria-describedby="new-program-results"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            if (matches[0]) pick(matches[0].id)
          }
        }}
      />
      <div id="new-program-results" aria-live="polite">
        {words.length > 0 &&
          (matches.length === 0 ? (
            <p className="text-sm text-muted-foreground">No program matches “{query}”.</p>
          ) : (
            <ul aria-label="Matching programs" className="flex flex-col overflow-hidden rounded-lg border border-border">
              {matches.map((p) => (
                <li key={p.id} className="border-b border-border last:border-b-0">
                  <button
                    type="button"
                    onClick={() => pick(p.id)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <span>{p.label}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{KIND[p.kind]}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </div>
  )
}

type Async<T> = { data: T | null; error: ApiError | null; loading: boolean; retry: () => void }

/**
 * Runs `call` after `wait` ms of quiet; a reply that arrives after a newer call started is dropped.
 * An answer belongs to the `call` that asked for it: once `call` changes, `data` and `error` are null
 * and `loading` is true until the new answer lands, so the page never shows numbers for the old choices.
 */
function useDebounced<T>(call: () => Promise<{ ok: true; data: T } | { ok: false; error: ApiError }> | null, wait: number): Async<T> {
  type Answer = { for: typeof call; data: T | null; error: ApiError | null; loading: boolean }
  const [answer, setAnswer] = React.useState<Answer>({ for: call, data: null, error: null, loading: false })
  const [nonce, setNonce] = React.useState(0)
  React.useEffect(() => {
    let live = true
    const timer = setTimeout(async () => {
      const pending = call()
      if (!pending) return live && setAnswer({ for: call, data: null, error: null, loading: false })
      setAnswer({ for: call, data: null, error: null, loading: true })
      const result = await pending
      if (!live) return
      setAnswer(result.ok ? { for: call, data: result.data, error: null, loading: false } : { for: call, data: null, error: result.error, loading: false })
    }, wait)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [call, wait, nonce])
  const current = answer.for === call
  return { data: current ? answer.data : null, error: current ? answer.error : null, loading: !current || answer.loading, retry: () => setNonce((n) => n + 1) }
}

function Summary({
  estimate,
  fit,
  chosen,
  byId,
  load,
  earliest,
  graduate,
  planName,
  creating,
  shareOf,
}: {
  estimate: Async<PlanEstimate>
  fit: Async<PlanView>
  chosen: string[]
  byId: Map<string, Program>
  load: number
  earliest: boolean
  graduate: string
  planName: string
  creating: boolean
  shareOf: (id: string) => Share | undefined
}) {
  const total = estimate.data?.total ?? null
  return (
    <div className="flex flex-col gap-5 rounded-xl border border-border bg-card px-6 py-6">
      <h2 id="new-summary" className="text-lg font-semibold break-words text-brand-blue">
        {planName}
      </h2>
      <div className="flex flex-col gap-3">
        <p className="flex flex-wrap items-baseline gap-x-2" aria-live="polite">
          {total === null ? (
            <span className="text-sm text-muted-foreground">
              {!chosen.length
                ? "Add a program to see its credits."
                : estimate.error
                  ? "Credits couldn't be counted."
                  : estimate.data
                    ? "Some required courses don't fit within 8 years, so the total can't be told."
                    : "Counting credits…"}
            </span>
          ) : (
            <>
              <span className="text-6xl leading-none font-semibold tracking-[-0.04em] tabular-nums">{total}</span>
              <span className="text-[15px] text-muted-foreground">credits left to take</span>
            </>
          )}
        </p>
        {total !== null && total > 0 && (
          <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full">
            {chosen.map((id, i) => {
              const adds = shareOf(id)?.adds ?? 0
              return adds > 0 ? <span key={id} className={cn("h-full", SWATCH[i % SWATCH.length])} style={{ width: `${(adds / total) * 100}%` }} /> : null
            })}
          </div>
        )}
        {total !== null && <p className="text-xs text-muted-foreground">About this many, from the catalog: a course two programs share counts once.</p>}
        {chosen.length > 0 && (
          <ul className="flex flex-col gap-1.5 text-sm">
            {chosen.map((id, i) => (
              <li key={id} className="flex items-baseline gap-2">
                <span aria-hidden="true" className={cn("size-2.5 shrink-0 translate-y-0.5 rounded-full", SWATCH[i % SWATCH.length])} />
                <span className="min-w-0 flex-1">{byId.get(id)?.name ?? id}</span>
                <span className="tabular-nums text-muted-foreground">{shareOf(id) ? addsText(shareOf(id)!) : "…"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {chosen.length > 0 && <FitLine fit={fit} load={load} earliest={earliest} graduate={graduate} />}
      <div className="flex flex-col gap-2">
        <Button type="submit" form="new-plan" className="h-11 w-full" disabled={!chosen.length || creating}>
          {creating ? "Creating…" : "Create plan"}
        </Button>
        <Link href="/plan" className={cn(buttonVariants({ variant: "ghost" }), "h-10 w-full text-muted-foreground")}>
          Cancel
        </Link>
      </div>
    </div>
  )
}

function FitLine({ fit, load, earliest, graduate }: { fit: Async<PlanView>; load: number; earliest: boolean; graduate: string }) {
  const view = fit.data
  let text: React.ReactNode
  if (fit.error) text = "Couldn't check whether it fits."
  else if (!view || fit.loading) text = "Checking the fit…"
  else if (view.status === "feasible")
    text = earliest ? (
      <>
        Graduate in <strong className="font-semibold">{view.targetTerm}</strong> at {load} credits a term.
      </>
    ) : (
      <>
        Fits by <strong className="font-semibold">{graduate}</strong> at {load} credits a term.
      </>
    )
  else
    text = (
      <>
        <strong className="font-semibold text-destructive">Doesn&apos;t fit by {view.targetTerm}.</strong>
        {view.suggestions?.earliestTerm && ` At ${load} a term, the earliest is ${view.suggestions.earliestTerm}.`}
        {view.suggestions?.loadForTarget && ` Or take ${view.suggestions.loadForTarget} a term.`}
      </>
    )
  return (
    <p className="border-t border-border pt-4 text-sm text-pretty" aria-live="polite">
      {text}
    </p>
  )
}
