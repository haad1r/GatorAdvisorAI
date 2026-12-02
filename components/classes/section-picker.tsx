"use client"

import { CheckIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { DELIVERY_LABEL } from "@/components/courses/labels"
import { InstructorRating } from "@/components/ratings/instructor-rating"
import type { CourseDetail, Delivery, Instructor, ScheduleTerm } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"

export type PickedSection = { classNumber: string; section: string; delivery: Delivery | null; instructors: Instructor[] }

/** A course's sections in one term, grouped by who teaches them, with their ratings. */
export function SectionPicker({
  course,
  term,
  selected,
  taken = [],
  onPick,
}: {
  course: CourseDetail
  term: ScheduleTerm
  /** The class number chosen. */
  selected?: string | null
  /** Class numbers already in the schedule, shown as added. */
  taken?: string[]
  onPick: (section: PickedSection) => void
}) {
  const groups = course.terms.find((t) => t.code === term.code)?.groups ?? []
  const code = formatCourseCode(course.id.toUpperCase())
  if (groups.length === 0) return <p className="text-sm text-muted-foreground">Not in the {term.name} schedule.</p>
  return (
    <ul className="flex flex-col gap-3" aria-label={`${course.code} sections in ${term.name}`}>
      {groups.map((g, gi) => (
        <li key={gi} className="flex flex-col gap-2 rounded-lg border border-border p-3">
          {g.instructors.length === 0 ? (
            <p className="text-sm font-medium">Instructor not announced yet</p>
          ) : (
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              {g.instructors.map((t) => (
                <InstructorRating key={t.name} instructor={t} />
              ))}
            </div>
          )}
          <ul className="flex flex-wrap gap-2">
            {g.sections.map((s) => {
              const added = taken.includes(s.classNumber)
              const chosen = selected === s.classNumber
              return (
                <li key={s.classNumber}>
                  <Button
                    variant="outline"
                    className={cn("h-10", chosen && "border-primary bg-primary/10 font-semibold")}
                    disabled={added}
                    aria-pressed={selected === undefined ? undefined : chosen}
                    onClick={() => onPick({ classNumber: s.classNumber, section: s.section, delivery: s.delivery, instructors: g.instructors })}
                  >
                    {chosen && <CheckIcon aria-hidden="true" />}
                    {added ? "Added: " : selected === undefined ? "Add " : ""}
                    <span className="sr-only">class </span>
                    <span className="font-mono">{s.classNumber}</span>
                    {s.delivery && <span className="text-muted-foreground"> {DELIVERY_LABEL[s.delivery]}</span>}
                    <span className="sr-only"> of {code}</span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ul>
  )
}
