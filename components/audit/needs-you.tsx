"use client"

import * as React from "react"
import Link from "next/link"
import { AlertTriangleIcon, CheckIcon, InfoIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import type { AuditItem } from "@/lib/api/types"

/** What to fix, then notes that can be dismissed. */
export function NeedsYou({
  items,
  dismissed,
  error,
  onDismiss,
  onRestore,
}: {
  items: AuditItem[]
  dismissed: AuditItem[]
  error: string | null
  onDismiss: (key: string) => void
  onRestore: (key: string) => void
}) {
  const [showing, setShowing] = React.useState(false)
  const fixes = items.filter((i) => i.kind === "fix").length
  return (
    <section aria-labelledby="audit-needs" className="flex flex-col gap-3">
      <h2 id="audit-needs" className="text-lg font-semibold tracking-tight">
        Needs you {fixes > 0 && <span className="font-normal text-muted-foreground tabular-nums">{fixes}</span>}
      </h2>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 border-y border-border py-4">
          <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-event-lab" />
          You&apos;re in good shape. Nothing needs you right now.
        </p>
      ) : (
        <ul className="border-t border-border">
          {items.map((item) => (
            <li key={item.key} className="flex items-start gap-3 border-b border-border py-2.5">
              {item.kind === "fix" ? (
                <AlertTriangleIcon aria-label="To fix" className="mt-3 size-4 shrink-0 text-brand-orange-text" />
              ) : (
                <InfoIcon aria-label="Note" className="mt-3 size-4 shrink-0 text-muted-foreground" />
              )}
              <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <Title item={item} />
                {item.action && (
                  <Link href={item.action.href} className={cn(buttonVariants({ variant: "outline" }), "h-10 rounded-full px-4")}>
                    {item.action.label}
                  </Link>
                )}
              </div>
              {item.kind === "warning" && !item.stays && (
                <Button variant="ghost" size="icon" className="size-10 rounded-full text-muted-foreground" aria-label={`Dismiss: ${item.title}`} onClick={() => onDismiss(item.key)}>
                  <XIcon aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {dismissed.length > 0 && (
        <div className="flex flex-col gap-2 text-sm text-muted-foreground">
          <button
            type="button"
            aria-expanded={showing}
            onClick={() => setShowing((v) => !v)}
            className="min-h-10 self-start rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
          >
            {dismissed.length} dismissed · <span className="font-semibold text-brand-orange-text">{showing ? "Hide" : "Show"}</span>
          </button>
          {showing && (
            <ul>
              {dismissed.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-4 py-1">
                  <span className="min-w-0">{item.title}</span>
                  <Button variant="ghost" className="h-10" onClick={() => onRestore(item.key)}>
                    Undo
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function Title({ item }: { item: AuditItem }) {
  const title = <span className="font-medium">{item.title}</span>
  if (!item.detail) return <p className="min-w-0 flex-1 basis-56 py-2">{title}</p>
  return (
    <details className="min-w-0 flex-1 basis-56">
      <summary className="cursor-pointer list-none rounded-sm py-2 underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">{title}</summary>
      <p className="max-w-prose pb-2 text-sm text-muted-foreground">{item.detail}</p>
    </details>
  )
}
