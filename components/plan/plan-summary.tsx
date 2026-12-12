"use client"

import * as React from "react"
import { CheckIcon, CloudAlertIcon, LoaderCircleIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { PlanRequest, PlanView } from "@/lib/api/types"
import type { SaveStatus } from "@/components/plan/plan-view"
import { UfCredits } from "@/components/plan/uf-credits"

const SAVE_LABEL: Record<SaveStatus, { text: string; icon: typeof CheckIcon }> = {
  saving: { text: "Saving…", icon: LoaderCircleIcon },
  saved: { text: "Saved", icon: CheckIcon },
  failed: { text: "Not saved", icon: CloudAlertIcon },
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The answer first: when the student graduates with these choices, or that it doesn't fit and what would. */
export function PlanSummary({
  plan,
  request,
  status,
  onChange,
  editing = true,
}: {
  plan: PlanView
  request: PlanRequest
  status: SaveStatus
  onChange: (next: PlanRequest, message: string) => void
  /** Off: only the answer, any problem, and the UF credits. */
  editing?: boolean
}) {
  const fits = plan.status === "feasible"
  const regular = plan.terms.filter((t) => !t.summer && t.credits > 0)
  const summers = plan.terms.filter((t) => t.summer && t.credits > 0)
  const average = regular.length ? Math.round(regular.reduce((n, t) => n + t.credits, 0) / regular.length) : 0
  const lastBusy = [...plan.terms].reverse().find((t) => t.credits > 0)?.term ?? null
  // Terms stay near full time, so a far-off graduation term can leave the last terms empty.
  const doneEarly = plan.targetMode === "chosen" && lastBusy && lastBusy !== plan.targetTerm ? lastBusy : null
  const sooner = !doneEarly && plan.targetMode === "chosen" && plan.earliestTerm && plan.earliestTerm !== plan.targetTerm ? plan.earliestTerm : null
  const save = SAVE_LABEL[status]
  const s = plan.suggestions

  return (
    <section aria-labelledby="plan-summary" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <h2 id="plan-summary" className="text-4xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-6xl">
          {fits ? (
            <>
              Graduate in <span className="whitespace-nowrap text-brand-blue">{plan.targetTerm}</span>
            </>
          ) : (
            <>
              Doesn&apos;t fit by <span className="whitespace-nowrap text-brand-blue">{plan.targetTerm}</span>
            </>
          )}
        </h2>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground" aria-live="polite">
          <save.icon aria-hidden="true" className={status === "saving" ? "size-4 animate-spin motion-reduce:animate-none" : "size-4"} />
          {save.text}
        </p>
      </div>

      {!editing ? null : request.programIds ? (
        <p className="max-w-[70ch] text-sm">
          This plan covers{" "}
          {plan.programs.map((p, i) => (
            <React.Fragment key={p.id}>
              {i > 0 && (i === plan.programs.length - 1 ? " and " : ", ")}
              <strong className="font-semibold">
                {p.name} ({p.kind})
              </strong>
            </React.Fragment>
          ))}
          .
          {!plan.programs.some((p) => p.declared) && (
            <span className="text-muted-foreground"> It leaves out your declared major; your audit and dashboard still follow your profile.</span>
          )}
        </p>
      ) : plan.adds.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm">
          <span>
            This plan adds{" "}
            {plan.adds.map((a, i) => (
              <React.Fragment key={a.id}>
                {i > 0 && " and "}
                <strong className="font-semibold">
                  {a.name} ({a.kind})
                </strong>
              </React.Fragment>
            ))}{" "}
            to your major.
          </span>
          <Button
            variant="link"
            className="h-8 px-0"
            onClick={() => onChange({ ...request, programs: [] }, `Removed ${plan.adds.map((a) => a.name).join(" and ")} from this plan.`)}
          >
            Take {plan.adds.length === 1 ? "it" : "them"} off this plan
          </Button>
        </p>
      )}

      {fits ? (
        editing && <p className="max-w-[62ch] text-base text-pretty text-muted-foreground sm:text-lg">
          {plural(regular.length, "more fall or spring term")} at about {average} credits each
          {summers.length > 0 && <>, plus {plural(summers.length, "light summer")}</>}.{" "}
          {plan.room > 0 ? (
            <>
              Room for <strong className="font-semibold text-foreground">{plan.room} more credits</strong>.
            </>
          ) : (
            <>Terms are full at {plan.load}.</>
          )}
          {sooner && <> Earliest: {sooner}.</>}
          {doneEarly && <> Courses end in {doneEarly}.</>}
        </p>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="max-w-[62ch] text-base text-pretty text-muted-foreground sm:text-lg">
            {s && (s.earliestTerm || s.loadForTarget || s.summer)
              ? `At ${plan.load} credits a term, some courses don't fit by then. Any of these would make it work:`
              : "No graduation term in the next eight years fits these choices. What's blocking it is listed below."}
          </p>
          {s && (
            <div className="flex flex-wrap gap-2">
              {s.earliestTerm && (
                <Button onClick={() => onChange({ ...request, targetMode: "chosen", targetTerm: s.earliestTerm! }, `Graduation moved to ${s.earliestTerm}.`)}>
                  Graduate in {s.earliestTerm} instead
                </Button>
              )}
              {s.loadForTarget && (
                <Button variant="outline" onClick={() => onChange({ ...request, creditCap: s.loadForTarget! }, `Up to ${s.loadForTarget} credits a term.`)}>
                  Take up to {s.loadForTarget} credits a term
                </Button>
              )}
              {s.summer && (
                <Button variant="outline" onClick={() => onChange({ ...request, summer: true }, "Summer classes added.")}>
                  Add summer classes
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      <UfCredits plan={plan} editing={editing} />
    </section>
  )
}
