"use client"

import * as React from "react"
import Link from "next/link"
import { CheckIcon, PlusIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { CourseSearchBox } from "@/components/courses/course-search-box"
import { SHOW_RMP } from "@/components/ratings/instructor-rating"
import { ClassCard } from "@/components/classes/class-card"
import { ClassDetailsDialog } from "@/components/classes/class-details-dialog"
import { SectionPicker } from "@/components/classes/section-picker"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ClassDetail, CourseDetail, SavedSection, ScheduleTerm } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"
import type { PlannedCourse } from "./schedule-builder"

/** Find a course, or take one from the plan for this term, then pick one of its sections. */
export function AddClass({
  term,
  taken,
  planned = [],
  details = [],
  inSchedule = [],
  onAdd,
  onDetails,
}: {
  term: ScheduleTerm
  taken: string[]
  planned?: PlannedCourse[]
  /** What's been entered about this term's classes. */
  details?: ClassDetail[]
  /** Course codes already in this schedule. */
  inSchedule?: string[]
  onAdd: (section: SavedSection) => void
  /** A class's details were saved or cleared from its card. */
  onDetails: () => void
}) {
  const api = useApi()
  const [course, setCourse] = React.useState<CourseDetail | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)

  async function open(id: string) {
    setPending(true)
    setError(null)
    const r = await api.getCourse(id)
    setPending(false)
    if (r.ok) setCourse(r.data)
    else setError(r.error)
  }

  const [editing, setEditing] = React.useState<PlannedCourse | null>(null)
  const detailOf = (code: string) => details.find((d) => d.courseCode === code) ?? null
  // The plan's classes, then any other class with something entered for this term.
  const classes = [
    ...planned,
    ...details.filter((d) => !planned.some((p) => p.courseCode === d.courseCode)).map((d) => ({ courseCode: d.courseCode, title: null, credits: d.credits?.max ?? 0 })),
  ]

  /** A class whose section is already chosen goes straight in with its times; otherwise choose one first. */
  function take(c: PlannedCourse) {
    const detail = detailOf(c.courseCode)
    if (!detail?.classNumber || !detail.section) return void open(c.courseCode.toLowerCase())
    onAdd({
      classNumber: detail.classNumber,
      courseCode: c.courseCode,
      section: detail.section,
      title: c.title ?? c.courseCode,
      credits: detail.credits,
      delivery: detail.delivery,
      instructors: detail.instructors,
      meetings: detail.meetings,
    })
  }

  return (
    <section aria-labelledby="add-class-heading" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <h3 id="add-class-heading" className="text-base font-semibold">
        Add a class
      </h3>
      {classes.length > 0 && !course && (
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">From your plan for {term.name}</span>
            <Link href="/plan" className="text-brand-orange-text underline-offset-4 hover:underline">
              Change your plan
            </Link>
          </p>
          <ul className="grid gap-2 md:grid-cols-2" aria-label={`Courses your plan has in ${term.name}`}>
            {classes.map((c) => {
              const added = inSchedule.includes(c.courseCode.toUpperCase())
              const code = formatCourseCode(c.courseCode)
              return (
                <li key={c.courseCode}>
                  <ClassCard
                    courseCode={c.courseCode}
                    title={c.title}
                    credits={c.credits || null}
                    detail={detailOf(c.courseCode)}
                    onOpen={() => setEditing(c)}
                    className="h-full"
                    actions={
                      added ? (
                        <span className="flex h-10 items-center gap-1 text-sm text-muted-foreground">
                          <CheckIcon aria-hidden="true" className="size-4" />
                          <span className="sr-only">{code} </span>in this schedule
                        </span>
                      ) : (
                        <Button variant="outline" className="h-10" disabled={pending} onClick={() => take(c)}>
                          <PlusIcon aria-hidden="true" />
                          Add<span className="sr-only"> {code}</span>
                        </Button>
                      )
                    }
                  />
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {editing && (
        <ClassDetailsDialog
          courseCode={editing.courseCode}
          title={editing.title}
          term={term}
          detail={detailOf(editing.courseCode)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            onDetails()
          }}
        />
      )}
      <CourseSearchBox id="add-class-query" hidden={!!course} disabled={pending} onPick={(c) => open(c.id)} />
      {error && <ErrorPanel {...toErrorPanel(error)} />}

      <div role="status" className="flex flex-col gap-2">
        {course && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="font-semibold">
                {course.code} <span className="font-normal">{course.name}</span>
              </p>
              <Button variant="link" className="h-10 px-0" onClick={() => setCourse(null)}>
                Back to results
              </Button>
            </div>
            {SHOW_RMP && <p className="text-sm text-muted-foreground">Ratings are from RateMyProfessors, about the professor.</p>}
            <SectionPicker
              course={course}
              term={term}
              taken={taken}
              onPick={(picked) =>
                onAdd({
                  classNumber: picked.classNumber,
                  courseCode: course.id.toUpperCase(),
                  section: picked.section,
                  title: course.name,
                  credits: course.credits,
                  delivery: picked.delivery,
                  instructors: picked.instructors,
                  meetings: detailOf(course.id.toUpperCase())?.meetings ?? [],
                })
              }
            />
          </div>
        )}
      </div>
    </section>
  )
}
