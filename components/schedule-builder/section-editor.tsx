"use client"

import { Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DELIVERY_LABEL, formatCredits } from "@/components/courses/labels"
import { InstructorRating } from "@/components/ratings/instructor-rating"
import type { MeetingEntry, SavedSection } from "@/lib/api/types"
import { MeetingFields } from "@/components/classes/meeting-fields"
import { formatCourseCode } from "@/lib/format"
import type { FormState } from "@/lib/forms"

/** One class in the schedule and the meeting times the student entered for it. */
export function SectionEditor({
  section,
  index: i,
  termCode,
  form,
  onChange,
  onRemove,
}: {
  section: SavedSection
  index: number
  /** The schedule's term, e.g. "2271"; picks the class period chart. */
  termCode: string
  form: FormState
  onChange: (meetings: MeetingEntry[]) => void
  onRemove: () => void
}) {
  const code = formatCourseCode(section.courseCode)

  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <legend className="sr-only">
        {code} section {section.section}
      </legend>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {code} <span className="font-normal">{section.title}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            Section {section.section} · class #{section.classNumber}
            {section.credits ? ` · ${formatCredits(section.credits)}` : ""}
            {section.delivery ? ` · ${DELIVERY_LABEL[section.delivery]}` : ""}
          </p>
          {section.instructors.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Instructor not announced yet.</p>
          ) : (
            <div className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
              {section.instructors.map((t) => (
                <InstructorRating key={t.name} instructor={t} />
              ))}
            </div>
          )}
        </div>
        <Button variant="ghost" className="h-10" onClick={onRemove}>
          <Trash2Icon aria-hidden="true" />
          Remove<span className="sr-only"> {code}</span>
        </Button>
      </div>

      <MeetingFields idPrefix={`sections.${i}`} code={code} termCode={termCode} meetings={section.meetings} form={form} onChange={onChange} />
    </fieldset>
  )
}
