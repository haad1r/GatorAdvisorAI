"use client"

import { MinusIcon, PlusIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { SummerChips, summersBetween } from "@/components/plan/summer-chips"
import type { PlanRequest, PlanView } from "@/lib/api/types"
import { MAX_CREDIT_CAP, MIN_CREDIT_CAP, termIndex } from "@/lib/plan"

const EARLIEST = "earliest"

/**
 * Three choices that shape the whole plan. The credit load drives the
 * graduation term unless the student picks a term themselves.
 */
export function PlanSettings({
  request,
  plan,
  termOptions,
  onChange,
}: {
  request: PlanRequest
  plan: PlanView | null
  termOptions: string[]
  onChange: (next: PlanRequest, message: string) => void
}) {
  const load = request.creditCap
  const earliest = request.targetMode === "earliest"
  const terms = termOptions.includes(request.targetTerm) ? termOptions : [...termOptions, request.targetTerm].sort((a, b) => termIndex(a) - termIndex(b))
  const setLoad = (n: number) => onChange({ ...request, creditCap: n }, `Up to ${n} credits a term.`)
  // The summers up to graduation; for "as soon as possible", up to the term the plan worked out.
  const summers = summersBetween(termOptions[0] ?? request.targetTerm, earliest ? (plan?.targetTerm ?? request.targetTerm) : request.targetTerm)
  // A plan saved before summers could be picked one by one had them all on.
  const chosen = request.summerTerms ?? (request.summer ? summers : [])

  return (
    <section aria-labelledby="plan-settings" className="flex flex-col gap-4 border-y border-border py-5">
      <h2 id="plan-settings" className="sr-only">
        Plan settings
      </h2>
      <div className="grid gap-x-10 gap-y-5 sm:grid-cols-[auto_auto_minmax(0,1fr)] sm:items-start">
        <div role="group" aria-labelledby="plan-load-label" aria-describedby="plan-load-note" className="flex flex-col gap-1.5">
          <span id="plan-load-label" className="text-sm font-medium">
            Credits per term
          </span>
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" className="size-10" aria-label="Fewer credits per term" disabled={load <= MIN_CREDIT_CAP} onClick={() => setLoad(load - 1)}>
              <MinusIcon aria-hidden="true" />
            </Button>
            <output aria-live="polite" className="w-12 text-center text-2xl font-semibold tabular-nums">
              {load}
            </output>
            <Button variant="outline" size="icon" className="size-10" aria-label="More credits per term" disabled={load >= MAX_CREDIT_CAP} onClick={() => setLoad(load + 1)}>
              <PlusIcon aria-hidden="true" />
            </Button>
          </div>
          <p id="plan-load-note" className="max-w-56 text-xs text-muted-foreground">
            The most in a fall or spring term. Terms are kept even below it.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span id="plan-summer-label" className="text-sm font-medium">
            Summers
          </span>
          <SummerChips
            summers={summers}
            chosen={chosen}
            labelledBy="plan-summer-label"
            describedBy="plan-summer-note"
            onToggle={(summer, on) => {
              const next = on ? [...chosen, summer].sort((a, b) => termIndex(a) - termIndex(b)) : chosen.filter((x) => x !== summer)
              onChange({ ...request, summer: next.length > 0, summerTerms: next }, on ? `Classes in ${summer}.` : `No classes in ${summer}.`)
            }}
          />
          <p id="plan-summer-note" className="max-w-64 text-xs text-muted-foreground">
            About 6 credits in each summer you pick, filled after fall and spring.
          </p>
        </div>

        <div className="flex flex-col gap-1.5 sm:max-w-64">
          <Label htmlFor="plan-target">Graduate</Label>
          <NativeSelect
            id="plan-target"
            value={earliest ? EARLIEST : request.targetTerm}
            aria-describedby="plan-target-note"
            onChange={(e) => {
              const v = e.target.value
              if (v === EARLIEST) onChange({ ...request, targetMode: "earliest" }, "Graduating as soon as possible.")
              else onChange({ ...request, targetMode: "chosen", targetTerm: v }, `Graduating in ${v}.`)
            }}
          >
            <option value={EARLIEST}>As soon as possible</option>
            {terms.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </NativeSelect>
          <p id="plan-target-note" className="text-xs text-muted-foreground">
            {plan?.earliestTerm
              ? `${plan.earliestTerm} is the soonest at ${load} credits a term.`
              : "Pick a later term to make every term lighter."}
          </p>
        </div>
      </div>
    </section>
  )
}
