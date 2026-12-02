"use client"

import * as React from "react"
import Link from "next/link"
import { EllipsisIcon, PlusIcon, StarIcon } from "lucide-react"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import type { PlanTab } from "@/lib/api/types"

/** As lib/server/plan.ts allows. */
export const MAX_PLANS = 5

export type TabActions = {
  onOpen: (id: string) => void
  /** A copy of the open plan, as a new tab. */
  onDuplicate: () => void
  onRename: (id: string, name: string) => void
  onMakeMain: (id: string) => void
  onDelete: (id: string) => void
}

/**
 * The student's plans as tabs: the main one (used by the dashboard and "Add to
 * plan") is starred. Arrow keys move between tabs, as a tab list should.
 */
export function PlanTabs({ plans, active, busy, actions }: { plans: PlanTab[]; active: string | null; busy: boolean; actions: TabActions }) {
  const [renaming, setRenaming] = React.useState<PlanTab | null>(null)
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  if (plans.length === 0) return null
  const current = plans.find((p) => p.id === active)

  function onKey(e: React.KeyboardEvent, i: number) {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null
    if (next === null) return
    e.preventDefault()
    const j = (next + plans.length) % plans.length
    refs.current[j]?.focus()
    actions.onOpen(plans[j].id)
  }

  return (
    <div className="flex flex-wrap items-end gap-x-1 gap-y-2 border-b border-border">
      <div role="tablist" aria-label="Your plans" className="flex flex-wrap gap-x-1">
        {plans.map((p, i) => {
          const selected = p.id === active
          return (
            <button
              key={p.id}
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              disabled={busy && !selected}
              onKeyDown={(e) => onKey(e, i)}
              onClick={() => !selected && actions.onOpen(p.id)}
              className={cn(
                "-mb-px flex min-h-11 items-center gap-1.5 rounded-t-lg border-b-2 px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring",
                selected ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {p.primary && <StarIcon aria-label="Main plan" className="size-3.5 fill-current text-primary" />}
              {p.name}
              {p.credits !== null && (
                <span className="rounded-full bg-muted px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
                  {p.credits}
                  <span className="sr-only"> credits</span>
                </span>
              )}
            </button>
          )
        })}
      </div>
      {current && (
        <Menu>
          <MenuTrigger render={<Button variant="ghost" size="icon" className="mb-0.5 size-10 text-muted-foreground" aria-label={`Change the plan ${current.name}`} />}>
            <EllipsisIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="start">
            <MenuItem onClick={() => setRenaming(current)}>Rename…</MenuItem>
            {plans.length < MAX_PLANS && <MenuItem onClick={actions.onDuplicate}>Duplicate this plan</MenuItem>}
            {!current.primary && <MenuItem onClick={() => actions.onMakeMain(current.id)}>Make this my main plan</MenuItem>}
            {plans.length > 1 && (
              <MenuItem className="text-destructive" onClick={() => actions.onDelete(current.id)}>
                Delete this plan
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      )}
      {plans.length < MAX_PLANS && !busy ? (
        <Link href="/plan/new" className={cn(buttonVariants({ variant: "ghost" }), "mb-0.5 ml-auto h-10 text-muted-foreground")}>
          <PlusIcon aria-hidden="true" />
          New plan
        </Link>
      ) : (
        <Button variant="ghost" className="mb-0.5 ml-auto h-10 text-muted-foreground" disabled>
          <PlusIcon aria-hidden="true" />
          New plan
        </Button>
      )}
      {renaming && (
        <RenameDialog
          plan={renaming}
          onClose={() => setRenaming(null)}
          onSave={(name) => {
            setRenaming(null)
            actions.onRename(renaming.id, name)
          }}
        />
      )}
    </div>
  )
}

function RenameDialog({ plan, onClose, onSave }: { plan: PlanTab; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = React.useState(plan.name)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) onSave(name.trim())
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename plan</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="plan-name">Name</Label>
            <Input id="plan-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Save name
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
