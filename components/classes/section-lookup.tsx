"use client"

import * as React from "react"
import { Combobox } from "@base-ui/react/combobox"
import { CheckIcon, XIcon } from "lucide-react"
import { LIST_ITEM, LIST_POPUP } from "@/components/ui/autocomplete"
import { Input } from "@/components/ui/input"
import { DELIVERY_LABEL } from "@/components/courses/labels"
import { InstructorRating, QualityStar } from "@/components/ratings/instructor-rating"
import type { CourseDetail, ScheduleTerm } from "@/lib/api/types"
import type { PickedSection } from "./section-picker"

type Group = { label: string; instructors: PickedSection["instructors"]; items: PickedSection[] }

const names = (s: PickedSection) => s.instructors.map((i) => i.name).join(", ")
const label = (s: PickedSection) => (s.instructors.length ? `${s.classNumber} · ${names(s)}` : s.classNumber)
const same = (a: PickedSection, b: PickedSection) => a.classNumber === b.classNumber

function matches(s: PickedSection, query: string) {
  const q = query.trim().toLowerCase()
  return !q || s.classNumber.includes(q) || s.section.toLowerCase().includes(q) || s.instructors.some((i) => i.name.toLowerCase().includes(q))
}

/**
 * One field to find a section by teacher or class number, grouped by teacher.
 * The chosen section's teachers show under it with their full rating.
 */
export function SectionLookup({
  id,
  labelledBy,
  course,
  term,
  selected,
  onPick,
}: {
  id: string
  /** The visible label's id: while the list is open, everything else (the label too) is hidden from screen readers. */
  labelledBy: string
  course: CourseDetail
  term: ScheduleTerm
  selected: string | null
  onPick: (section: PickedSection | null) => void
}) {
  const groups = React.useMemo<Group[]>(
    () =>
      (course.terms.find((t) => t.code === term.code)?.groups ?? []).map((g) => ({
        label: g.instructors.map((i) => i.name).join(", ") || "Instructor not announced yet",
        instructors: g.instructors,
        items: g.sections.map((s) => ({ classNumber: s.classNumber, section: s.section, delivery: s.delivery, instructors: g.instructors })),
      })),
    [course, term.code]
  )
  const chosen = groups.flatMap((g) => g.items).find((s) => s.classNumber === selected) ?? null
  if (groups.length === 0) return <p className="text-sm text-muted-foreground">Not in the {term.name} schedule.</p>

  return (
    <div className="flex flex-col gap-3">
      <Combobox.Root
        items={groups}
        value={chosen}
        onValueChange={(s) => onPick(s)}
        itemToStringLabel={label}
        isItemEqualToValue={same}
        filter={matches}
        openOnInputClick
      >
        <div className="relative sm:max-w-sm">
          <Combobox.Input id={id} aria-labelledby={labelledBy} placeholder="Teacher or class number" render={<Input className="pr-10" />} />
          {chosen && (
            <Combobox.Clear
              aria-label="Clear the class"
              className="absolute top-1/2 right-1 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring dark:hover:bg-track"
            >
              <XIcon aria-hidden="true" className="size-4" />
            </Combobox.Clear>
          )}
        </div>
        <Combobox.Portal>
          <Combobox.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50 outline-none">
            <Combobox.Popup data-slot="section-lookup-content" className={LIST_POPUP}>
              <Combobox.Empty className="px-2 py-2.5 text-muted-foreground empty:hidden">No teacher or class number matches.</Combobox.Empty>
              <Combobox.List>
                {(g: Group) => (
                  <Combobox.Group key={g.label} items={g.items} className="not-first:mt-1">
                    <Combobox.GroupLabel className="flex items-center justify-between gap-3 px-2 pt-2 pb-1 font-medium">
                      <span className="min-w-0 truncate">{g.label}</span>
                      {g.instructors.length === 1 && <QualityStar instructor={g.instructors[0]} />}
                    </Combobox.GroupLabel>
                    <Combobox.Collection>
                      {(s: PickedSection) => (
                        <Combobox.Item key={s.classNumber} value={s} className={LIST_ITEM}>
                          <span className="flex items-center gap-2">
                            <span className="sr-only">Class </span>
                            <span className="font-mono">{s.classNumber}</span>
                            {s.delivery && <span className="text-muted-foreground">{DELIVERY_LABEL[s.delivery]}</span>}
                          </span>
                          <Combobox.ItemIndicator>
                            <CheckIcon aria-hidden="true" className="size-4 text-brand-blue" />
                          </Combobox.ItemIndicator>
                        </Combobox.Item>
                      )}
                    </Combobox.Collection>
                  </Combobox.Group>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
      {chosen && chosen.instructors.length > 0 && (
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          {chosen.instructors.map((i) => (
            <InstructorRating key={i.name} instructor={i} />
          ))}
        </div>
      )}
    </div>
  )
}
