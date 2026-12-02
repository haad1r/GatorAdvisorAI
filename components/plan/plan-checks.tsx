"use client"

import { AlertTriangleIcon, ChevronDownIcon, InfoIcon } from "lucide-react"
import type { PlanView } from "@/lib/api/types"
import { groupChecks } from "@/lib/plan-checks"

/** What to check about the plan, a few plain groups instead of one long list. Problems start open. */
export function PlanChecks({ plan, problemsOnly = false }: { plan: PlanView; problemsOnly?: boolean }) {
  const groups = groupChecks(plan.checks, plan.notIncluded).filter((g) => !problemsOnly || g.tone === "problem")
  if (!groups.length) return null
  return (
    <section aria-labelledby="plan-checks" className="flex flex-col gap-3">
      <h2 id="plan-checks" className="text-lg font-semibold">
        Things to know
      </h2>
      <div className="flex flex-col border-t border-border">
        {groups.map((g) => {
          const Icon = g.tone === "problem" ? AlertTriangleIcon : InfoIcon
          return (
            <details key={g.id} open={g.open} className="group border-b border-border">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
                <Icon aria-hidden="true" className={g.tone === "problem" ? "size-4 shrink-0 text-brand-orange-text" : "size-4 shrink-0 text-muted-foreground"} />
                <span className="flex-1 font-medium">
                  {g.title} <span className="font-normal text-muted-foreground">({g.items.length})</span>
                </span>
                <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="flex flex-col gap-2 pb-4 pl-7">
                <p className="max-w-[70ch] text-sm text-muted-foreground">{g.meaning}</p>
                <ul className="flex max-w-[70ch] list-disc flex-col gap-1 pl-5 text-sm">
                  {g.items.map((i) => (
                    <li key={i.message}>{i.message}</li>
                  ))}
                </ul>
              </div>
            </details>
          )
        })}
      </div>
    </section>
  )
}
