"use client"

import { CheckIcon } from "lucide-react"
import { cn } from "cn"
import { termIndex } from "@/lib/plan"

/** Summers from the start term up to (not including) graduation: the ones a plan could use. */
export function summersBetween(start: string, graduation: string): string[] {
  const first = Number(start.split(" ")[1])
  const last = Number(graduation.split(" ")[1])
  const out: string[] = []
  for (let y = first; y <= last; y++) {
    const summer = `Summer ${y}`
    if (termIndex(summer) >= termIndex(start) && termIndex(summer) < termIndex(graduation)) out.push(summer)
  }
  return out
}

/** One toggle per summer. On means the plan may put about 6 credits there. */
export function SummerChips({
  summers,
  chosen,
  onToggle,
  labelledBy,
  describedBy,
}: {
  summers: string[]
  chosen: string[]
  onToggle: (summer: string, on: boolean) => void
  labelledBy: string
  describedBy?: string
}) {
  if (summers.length === 0) return <p className="text-sm text-muted-foreground">No summers before graduation.</p>
  return (
    <div role="group" aria-labelledby={labelledBy} aria-describedby={describedBy} className="flex flex-wrap gap-2">
      {summers.map((s) => {
        const on = chosen.includes(s)
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(s, !on)}
            className={cn(
              "flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm tabular-nums outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
              on ? "border-primary bg-primary/10 font-semibold text-foreground" : "border-input text-muted-foreground hover:border-foreground/40 hover:text-foreground"
            )}
          >
            {on && <CheckIcon aria-hidden="true" className="size-4 text-brand-orange-text" />}
            {s}
          </button>
        )
      })}
    </div>
  )
}
