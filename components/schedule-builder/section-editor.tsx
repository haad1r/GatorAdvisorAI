"use client"

import * as React from "react"
import { ChevronDownIcon, Trash2Icon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { formatCredits } from "@/components/courses/labels"
import { InstructorRating } from "@/components/ratings/instructor-rating"
import { ClassCard } from "@/components/classes/class-card"
import { MeetingFields } from "@/components/classes/meeting-fields"
import { ColorPicker } from "@/components/classes/color-picker"
import type { CourseColor } from "@/lib/course-colors"
import type { MeetingEntry, SavedSection } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import type { FormState } from "@/lib/forms"
import { isOnline } from "@/lib/schedule"

/** One class in the schedule: folded to its card once it has times, open to edit them. */
export function SectionEditor({
  section,
  index: i,
  termCode,
  form,
  openedAt = 0,
  onChange,
  onRemove,
  color,
  onColors,
}: {
  section: SavedSection
  index: number
  /** The schedule's term, e.g. "2271"; picks the class period chart. */
  termCode: string
  form: FormState
  /** Goes up each time something else asks for this class to open. */
  openedAt?: number
  onChange: (meetings: MeetingEntry[]) => void
  onRemove: () => void
  color: CourseColor | null
  onColors: (colors: Record<string, CourseColor>) => void
}) {
  const code = formatCourseCode(section.courseCode)
  const [open, setOpen] = React.useState(() => section.meetings.length === 0 && !isOnline(section.delivery))
  const [seen, setSeen] = React.useState(openedAt)
  if (openedAt !== seen) {
    setSeen(openedAt)
    if (openedAt) setOpen(true)
  }
  // A class with an error to fix opens itself.
  const broken = Object.keys(form.fieldErrors ?? {}).some((k) => k.startsWith(`sections.${i}.`))
  const shown = open || broken
  const fields = `class-${section.classNumber}-fields`
  const ref = React.useRef<HTMLFieldSetElement>(null)
  React.useEffect(() => {
    if (openedAt) ref.current?.scrollIntoView({ block: "start" })
  }, [openedAt])

  return (
    <fieldset ref={ref} className="flex scroll-mt-20 flex-col gap-3">
      <legend className="sr-only">
        {code} class {section.classNumber}
      </legend>
      <ClassCard
        courseCode={section.courseCode}
        title={section.title}
        credits={section.credits?.max ?? null}
        detail={section}
        onOpen={() => setOpen(!shown)}
        openLabel={`${shown ? "Hide" : "Edit"} ${code} times`}
        actions={
          <>
            <Button type="button" variant="ghost" size="icon" className="size-10 text-muted-foreground" aria-expanded={shown} aria-controls={fields} aria-label={`${code} details`} onClick={() => setOpen(!shown)}>
              <ChevronDownIcon aria-hidden="true" className={cn("transition-transform motion-reduce:transition-none", shown && "rotate-180")} />
            </Button>
            <Button type="button" variant="ghost" size="icon" className="-mr-2 size-10 text-muted-foreground" aria-label={`Remove ${code}`} onClick={onRemove}>
              <Trash2Icon aria-hidden="true" />
            </Button>
          </>
        }
      />
      <div id={fields} className={cn("flex flex-col gap-3 rounded-lg border border-border bg-card p-4", !shown && "hidden")}>
        <ColorPicker courseCode={section.courseCode} value={color} onSaved={onColors} />
        {section.instructors.length > 0 && (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            {section.instructors.map((t) => (
              <InstructorRating key={t.name} instructor={t} />
            ))}
          </div>
        )}
        {section.credits && section.credits.min !== section.credits.max && <p className="text-sm text-muted-foreground">{formatCredits(section.credits)}</p>}
        <MeetingFields idPrefix={`sections.${i}`} code={code} termCode={termCode} meetings={section.meetings} form={form} online={isOnline(section.delivery)} onChange={onChange} />
      </div>
    </fieldset>
  )
}
