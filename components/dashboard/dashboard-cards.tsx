"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, CheckIcon, HelpCircleIcon } from "lucide-react"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import type { ApiError } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { formatCourseCode } from "@/lib/format"

const linkClass =
  "shrink-0 rounded-sm text-sm font-semibold text-brand-orange-text outline-none hover:underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"

function Card({ id, title, link, children }: { id: string; title: string; link: { href: string; label: string }; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <Link href={link.href} className={`${linkClass} relative after:absolute after:-inset-x-1 after:-inset-y-2.5`}>
          {link.label}
        </Link>
      </div>
      {children}
    </section>
  )
}

/* A missing profile or major is a state to explain, not a failure to retry. */
function Explained({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  if (error.code === "NOT_FOUND") return <p className="border-y border-border py-4 text-muted-foreground">{error.message}</p>
  return <LoadFailed error={error} onRetry={onRetry} />
}

/**
 * The first three of the student's recommendations. Shown events are recorded
 * by the Recommendations page only, so the AI team's impression data has one source.
 */
export function TopRecommendations() {
  const api = useApi()
  const { state, retry } = useLoad(React.useCallback(() => api.getRecommendations(), [api]))
  return (
    <Card id="dash-recs" title="Top recommendations" link={{ href: "/recommendations", label: "All recommendations" }}>
      {state.kind === "loading" && <LoadingBlock />}
      {state.kind === "error" && <Explained error={state.error} onRetry={retry} />}
      {state.kind === "ok" &&
        (state.data.results.length === 0 ? (
          <p className="border-y border-border py-4 text-muted-foreground">No courses to recommend for {state.data.targetTerm} yet.</p>
        ) : (
          <>
            <ul className="border-t border-border">
              {state.data.results.slice(0, 3).map((r) => (
                <li key={r.courseCode} className="flex flex-col gap-1 border-b border-border py-3.5">
                  <span className="flex min-w-0 flex-wrap items-baseline gap-x-3">
                    <span className="font-mono text-[15px] font-medium">{formatCourseCode(r.courseCode)}</span>
                    <span className="min-w-0 truncate">{r.title}</span>
                  </span>
                  <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    {r.eligibility === "eligible" ? (
                      <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
                    ) : (
                      <HelpCircleIcon aria-hidden="true" className="size-4 shrink-0" />
                    )}
                    {r.eligibility === "eligible" ? "You can take it" : "Once your current courses pass"}
                    {r.slot.fillsRequirement === "yes" ? " · fills a requirement" : ""}
                  </span>
                </li>
              ))}
            </ul>
            {state.data.survey !== "used" && (
              <p className="pt-3 text-sm text-muted-foreground">
                Ranked without your interests.{" "}
                <Link href="/settings/survey" className={linkClass}>
                  Take the interest survey
                </Link>
              </p>
            )}
          </>
        ))}
    </Card>
  )
}

/** The saved plan's next term, or where to start. Nothing is planned here: it only reads the saved plan. */
export function ContinuePlanning() {
  const api = useApi()
  const { state, retry } = useLoad(React.useCallback(() => api.getPlan(), [api]))
  const saved = state.kind === "ok" ? state.data.saved : null
  const plan = state.kind === "ok" ? state.data.plan : null
  const next = plan?.terms[0]

  return (
    <Card id="dash-plan" title="Continue planning" link={{ href: "/plan", label: saved ? "Open plan" : "Build your plan" }}>
      {state.kind === "loading" && <LoadingBlock />}
      {state.kind === "error" && <Explained error={state.error} onRetry={retry} />}
      {state.kind === "ok" &&
        (!saved || !plan ? (
          <p className="border-y border-border py-4 text-muted-foreground">No plan saved yet. Build one to see your terms through graduation.</p>
        ) : (
          <div className="flex flex-col gap-2 border-y border-border py-4">
            {saved.stale && (
              <p className="flex items-center gap-1.5 text-sm">
                <AlertTriangleIcon aria-hidden="true" className="size-4 shrink-0" />
                Your courses changed since you saved it. Check it again.
              </p>
            )}
            {plan.status === "infeasible" ? (
              <p className="flex items-center gap-1.5">
                <AlertTriangleIcon aria-hidden="true" className="size-4 shrink-0" />
                No workable plan with your choices. The plan page says why.
              </p>
            ) : next ? (
              <>
                <p>
                  <span className="font-semibold">{next.term}</span>{" "}
                  <span className="text-muted-foreground">· {next.credits} credits</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {next.courses.map((c) => (c.courseCode ? formatCourseCode(c.courseCode) : c.label)).join(", ")}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground">Your saved plan has no terms left.</p>
            )}
          </div>
        ))}
    </Card>
  )
}
