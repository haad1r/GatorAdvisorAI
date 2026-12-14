"use client"

import * as React from "react"
import { Autocomplete as AutocompletePrimitive } from "@base-ui/react/autocomplete"
import { cn } from "cn"
import { Input } from "@/components/ui/input"

export type Suggestion = { value: string; detail?: React.ReactNode }
export type SuggestionGroup = { label: string; items: readonly Suggestion[] }

const toText = (s: Suggestion) => s.value

/**
 * A text field that suggests values, styled like Select. Any text can still be
 * typed; picking a suggestion fills it in. With no suggestions it's a plain Input.
 * While the list is open everything else is hidden from screen readers, so name
 * the field with aria-labelledby: a <label htmlFor> alone is hidden with the rest.
 */
function Autocomplete({
  value,
  onValueChange,
  groups,
  ...input
}: {
  value: string
  onValueChange: (value: string) => void
  groups: readonly SuggestionGroup[]
} & Pick<
  React.ComponentProps<"input">,
  "id" | "maxLength" | "placeholder" | "disabled" | "className" | "aria-invalid" | "aria-describedby" | "aria-labelledby"
>) {
  const items = React.useMemo(() => groups.filter((g) => g.items.length > 0), [groups])
  return (
    <AutocompletePrimitive.Root items={items} value={value} onValueChange={onValueChange} itemToStringValue={toText} openOnInputClick>
      <AutocompletePrimitive.Input render={<Input />} autoComplete="off" {...input} />
      {items.length > 0 && (
        <AutocompletePrimitive.Portal>
          <AutocompletePrimitive.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50 outline-none">
            <AutocompletePrimitive.Popup
              data-slot="autocomplete-content"
              className="max-h-[min(var(--available-height),20rem)] w-[var(--anchor-width)] max-w-[var(--available-width)] overflow-y-auto rounded-lg bg-popover p-1 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none transition-opacity duration-100 data-empty:hidden data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
            >
              <AutocompletePrimitive.List>
                {(group: SuggestionGroup) => (
                  <AutocompletePrimitive.Group key={group.label} items={group.items} className="not-first:mt-1">
                    <AutocompletePrimitive.GroupLabel className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{group.label}</AutocompletePrimitive.GroupLabel>
                    <AutocompletePrimitive.Collection>
                      {(s: Suggestion) => (
                        <AutocompletePrimitive.Item
                          key={s.value}
                          value={s}
                          className={cn(
                            "flex min-h-10 cursor-default items-center justify-between gap-3 rounded-md px-2 outline-none select-none",
                            "data-highlighted:bg-muted dark:data-highlighted:bg-track"
                          )}
                        >
                          <span className="min-w-0 truncate">{s.value}</span>
                          {s.detail}
                        </AutocompletePrimitive.Item>
                      )}
                    </AutocompletePrimitive.Collection>
                  </AutocompletePrimitive.Group>
                )}
              </AutocompletePrimitive.List>
            </AutocompletePrimitive.Popup>
          </AutocompletePrimitive.Positioner>
        </AutocompletePrimitive.Portal>
      )}
    </AutocompletePrimitive.Root>
  )
}

export { Autocomplete }
