"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { CheckIcon, ChevronDownIcon } from "lucide-react"
import { cn } from "cn"

export type SelectOption = { value: string; label: string; disabled?: boolean }

/* Base UI reads "" as nothing chosen, but "" is a real option here ("Any", "No set time"). */
const BLANK = "\u0000blank"
const inner = (v: string) => (v === "" ? BLANK : v)
const outer = (v: string) => (v === BLANK ? "" : v)

/**
 * The app's dropdown. The trigger takes `id`, so `<label htmlFor>` and
 * FormField work as with a native select. A value with no matching option shows
 * the placeholder. It takes no `name`, so a native form post can't send BLANK;
 * `required` only tells assistive tech, since "" counts as a choice.
 */
function Select({
  id,
  value,
  onValueChange,
  options,
  placeholder = "Choose",
  disabled,
  required,
  className,
  "aria-invalid": invalid,
  "aria-describedby": describedBy,
  "aria-label": label,
}: {
  id?: string
  value: string
  onValueChange: (value: string) => void
  options: readonly SelectOption[]
  placeholder?: string
  disabled?: boolean
  required?: boolean
  className?: string
  "aria-invalid"?: boolean | "true" | "false"
  "aria-describedby"?: string
  "aria-label"?: string
}) {
  const items = React.useMemo(() => options.map((o) => ({ ...o, value: inner(o.value) })), [options])
  const chosen = options.some((o) => o.value === value) ? inner(value) : null
  return (
    <SelectPrimitive.Root
      id={id}
      value={chosen}
      onValueChange={(v) => v !== null && onValueChange(outer(v))}
      items={items}
      disabled={disabled}
      required={required}
    >
      <SelectPrimitive.Trigger
        data-slot="select"
        aria-invalid={invalid}
        aria-describedby={describedBy}
        aria-label={label}
        className={cn(
          "flex h-10 w-full min-w-0 cursor-default items-center justify-between gap-2 rounded-lg border border-input bg-transparent py-1 pr-2.5 pl-3 text-left text-base transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-popup-open:border-ring aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          className
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} className="min-w-0 truncate data-placeholder:text-muted-foreground" />
        <SelectPrimitive.Icon className="shrink-0 text-muted-foreground">
          <ChevronDownIcon aria-hidden="true" className="size-4" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner alignItemWithTrigger={false} align="start" sideOffset={4} collisionPadding={8} className="z-50 outline-none">
          <SelectPrimitive.Popup
            data-slot="select-content"
            className="max-h-[min(var(--available-height),20rem)] min-w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none transition-opacity duration-100 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
          >
            <SelectPrimitive.List>
              {items.map((o) => (
                <SelectPrimitive.Item
                  key={o.value}
                  value={o.value}
                  disabled={o.disabled}
                  className="grid min-h-10 cursor-default grid-cols-[1rem_1fr] items-center gap-2 rounded-md pr-3 pl-2 outline-none select-none data-disabled:opacity-50 data-highlighted:bg-muted dark:data-highlighted:bg-track"
                >
                  <SelectPrimitive.ItemIndicator className="col-start-1">
                    <CheckIcon aria-hidden="true" className="size-4 text-brand-blue" />
                  </SelectPrimitive.ItemIndicator>
                  <SelectPrimitive.ItemText className="col-start-2">{o.label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

export { Select }
