"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { CheckIcon, ChevronDownIcon, CopyIcon, PencilIcon, PlusIcon, SlidersHorizontalIcon, StarIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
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
 * The open plan's name with one chevron menu: the other plans, a new plan,
 * editing, and changes to this plan. Small enough for a phone. The main plan
 * (used by the dashboard and "Add to plan") is starred.
 */
export function PlanTabs({
  plans,
  active,
  busy,
  actions,
  editing,
  onEditing,
}: {
  plans: PlanTab[]
  active: string | null
  busy: boolean
  actions: TabActions
  editing: boolean
  onEditing: (editing: boolean) => void
}) {
  const router = useRouter()
  const [renaming, setRenaming] = React.useState<PlanTab | null>(null)
  const current = plans.find((p) => p.id === active) ?? null
  const canAdd = plans.length < MAX_PLANS && !busy

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Menu>
        <MenuTrigger
          render={<Button variant="ghost" className="-ml-2 h-10 max-w-full gap-2 px-2 text-base font-semibold" disabled={busy} />}
        >
          {current?.primary && <StarIcon aria-hidden="true" className="size-4 fill-current text-primary" />}
          {/* Named by its visible text, so speech control can say what's on screen. */}
          <span className="sr-only">Plans and options, open plan: </span>
          <span className="truncate">{current?.name ?? "My plan"}</span>
          {current?.credits != null && (
            <span className="rounded-full bg-muted px-1.5 text-xs font-medium tabular-nums text-muted-foreground">
              {current.credits}
              <span className="sr-only"> credits</span>
            </span>
          )}
          <ChevronDownIcon aria-hidden="true" className="size-4 text-muted-foreground" />
        </MenuTrigger>
        <MenuContent align="start" className="w-72">
          {plans.length > 1 && (
            <>
              <MenuGroup>
                <MenuGroupLabel>Your plans</MenuGroupLabel>
                {plans.map((p) => (
                  <MenuItem key={p.id} onClick={() => p.id !== active && actions.onOpen(p.id)} aria-current={p.id === active ? "true" : undefined}>
                    {p.id === active ? <CheckIcon aria-hidden="true" /> : <span aria-hidden="true" className="size-4" />}
                    <span className="min-w-0 flex-1 truncate">
                      {p.name}
                      {p.primary && <span className="sr-only"> (main plan)</span>}
                    </span>
                    {p.primary && <StarIcon aria-hidden="true" className="fill-current !text-primary" />}
                    {p.credits != null && <span className="text-xs tabular-nums text-muted-foreground">{p.credits}</span>}
                  </MenuItem>
                ))}
              </MenuGroup>
              <MenuSeparator />
            </>
          )}
          <MenuItem onClick={() => onEditing(!editing)}>
            {editing ? <CheckIcon aria-hidden="true" /> : <SlidersHorizontalIcon aria-hidden="true" />}
            {editing ? "Done editing" : "Edit plan"}
          </MenuItem>
          <MenuItem disabled={!canAdd} onClick={() => router.push("/plan/new")}>
            <PlusIcon aria-hidden="true" />
            New plan
          </MenuItem>
          {current && (
            <>
              <MenuSeparator />
              <MenuItem onClick={() => setRenaming(current)}>
                <PencilIcon aria-hidden="true" />
                Rename…
              </MenuItem>
              {plans.length < MAX_PLANS && (
                <MenuItem onClick={actions.onDuplicate}>
                  <CopyIcon aria-hidden="true" />
                  Duplicate this plan
                </MenuItem>
              )}
              {!current.primary && (
                <MenuItem onClick={() => actions.onMakeMain(current.id)}>
                  <StarIcon aria-hidden="true" />
                  Make this my main plan
                </MenuItem>
              )}
              {plans.length > 1 && (
                <MenuItem className="text-destructive" onClick={() => actions.onDelete(current.id)}>
                  <Trash2Icon aria-hidden="true" className="!text-destructive" />
                  Delete this plan
                </MenuItem>
              )}
            </>
          )}
        </MenuContent>
      </Menu>
      {editing && (
        <Button variant="outline" className="ml-auto h-10" onClick={() => onEditing(false)}>
          <CheckIcon aria-hidden="true" />
          Done editing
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
