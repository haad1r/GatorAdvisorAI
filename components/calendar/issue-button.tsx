"use client"

import { Popover } from "@base-ui/react/popover"
import { AlertTriangleIcon, HelpCircleIcon, InfoIcon } from "lucide-react"
import { cn } from "cn"
import type { IssueItem, Severity } from "@/lib/schedule"

export const SEVERITY_ICON = { error: AlertTriangleIcon, unknown: HelpCircleIcon, warning: InfoIcon } as const
export const SEVERITY_TEXT = { error: "text-destructive", unknown: "text-brand-orange-text", warning: "text-muted-foreground" } as const

/** An icon that opens a focus card with what the registration check found. */
export function IssueButton({ severity, items, about, className }: { severity: Severity; items: IssueItem[]; about: string; className?: string }) {
  const Icon = SEVERITY_ICON[severity]
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`${about}: ${items.map((i) => i.title).join(", ")}`}
        className={cn(
          "flex size-7 cursor-pointer items-center justify-center rounded-full bg-card shadow-sm ring-1 ring-foreground/10 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring",
          SEVERITY_TEXT[severity],
          className
        )}
      >
        <Icon aria-hidden="true" className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={12} className="z-50 outline-none">
          <Popover.Popup className="w-72 max-w-[calc(100vw-1.5rem)] rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none">
            <Popover.Title className="mb-2 font-semibold">{about}</Popover.Title>
            <ul className="flex flex-col gap-2.5">
              {items.map((i, n) => {
                const ItemIcon = SEVERITY_ICON[i.severity]
                return (
                  <li key={n} className="flex gap-2">
                    <ItemIcon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", SEVERITY_TEXT[i.severity])} />
                    <div>
                      <p className="font-medium">{i.title}</p>
                      <p className="text-muted-foreground">{i.message}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
