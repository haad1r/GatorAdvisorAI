"use client"

import * as React from "react"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import type { ScheduleTerm } from "@/lib/api/types"

/** Semesters as one row of pills. On a narrow screen the row scrolls, and the arrows step one semester. */
export function TermSwitcher({
  terms,
  value,
  onChange,
  disabled = false,
  label = "Semester",
  className,
}: {
  terms: ScheduleTerm[]
  value: string
  onChange: (code: string) => void
  disabled?: boolean
  label?: string
  className?: string
}) {
  const row = React.useRef<HTMLDivElement>(null)
  const index = terms.findIndex((t) => t.code === value)

  React.useEffect(() => {
    const selected = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    selected?.scrollIntoView({ block: "nearest", inline: "center" })
  }, [value])

  const step = (by: number) => {
    const next = terms[index + by]
    if (next) onChange(next.code)
  }

  return (
    <div className={cn("flex min-w-0 items-center gap-1", className)}>
      <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-full sm:hidden" aria-label="Previous semester" disabled={disabled || index <= 0} onClick={() => step(-1)}>
        <ChevronLeftIcon aria-hidden="true" />
      </Button>
      <div
        ref={row}
        role="group"
        aria-label={label}
        className="flex min-w-0 snap-x gap-0.5 overflow-x-auto rounded-full bg-muted p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {terms.map((t) => {
          const on = t.code === value
          return (
            <Button
              key={t.code}
              variant="ghost"
              aria-pressed={on}
              disabled={disabled && !on}
              onClick={() => !on && onChange(t.code)}
              className={cn(
                "h-9 shrink-0 snap-center rounded-full px-4 text-[15px] whitespace-nowrap text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent",
                on && "bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(14,21,37,0.08)] hover:bg-background disabled:opacity-100 dark:hover:bg-background"
              )}
            >
              {t.name}
            </Button>
          )
        })}
      </div>
      <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-full sm:hidden" aria-label="Next semester" disabled={disabled || index < 0 || index >= terms.length - 1} onClick={() => step(1)}>
        <ChevronRightIcon aria-hidden="true" />
      </Button>
    </div>
  )
}
