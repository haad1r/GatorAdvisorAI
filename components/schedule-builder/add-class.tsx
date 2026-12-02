"use client"

import * as React from "react"
import Link from "next/link"
import { CheckIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { DELIVERY_LABEL } from "@/components/courses/labels"
import { CourseSearchBox } from "@/components/courses/course-search-box"
import { InstructorRating, SHOW_RMP } from "@/components/ratings/instructor-rating"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, CourseDetail, SavedSection, ScheduleTerm } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"
import type { PlannedCourse } from "./schedule-builder"

/** Find a course, or take one from the plan for this term, then pick one of its sections. */
export function AddClass({
  term,
  taken,
  planned = [],
  inSchedule = [],
  onAdd,
}: {
  term: ScheduleTerm
  taken: string[]
  planned?: PlannedCourse[]
  /** Course codes already in this schedule. */
  inSchedule?: string[]
  onAdd: (section: SavedSection) => void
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

  const groups = course?.terms.find((t) => t.code === term.code)?.groups ?? []

  return (
    <section aria-labelledby="add-class-heading" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <h3 id="add-class-heading" className="text-base font-semibold">
        Add a class
      </h3>
      {planned.length > 0 && !course && (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            <span className="font-medium">From your plan for {term.name}</span>{" "}
            <Link href="/plan" className="text-brand-orange-text underline-offset-4 hover:underline">
              Change your plan
            </Link>
          </p>
          <ul className="flex flex-wrap gap-2" aria-label={`Courses your plan has in ${term.name}`}>
            {planned.map((p) => {
              const added = inSchedule.includes(p.courseCode.toUpperCase())
              return (
                <li key={p.courseCode}>
                  <Button variant="outline" className="h-10" disabled={pending} onClick={() => open(p.courseCode.toLowerCase())}>
                    {added && <CheckIcon aria-hidden="true" />}
                    <span className="font-code font-semibold">{formatCourseCode(p.courseCode)}</span>
                    {added && <span className="text-muted-foreground">in this schedule</span>}
                    {!added && p.title && <span className="sr-only"> {p.title}</span>}
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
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
            {groups.length === 0 ? (
              <p className="text-sm text-muted-foreground">Not in the published {term.name} schedule.</p>
            ) : (
              <>
              {SHOW_RMP && (
                <p className="text-sm text-muted-foreground">
                  Best-rated first. Ratings come from RateMyProfessors and describe the professor, not this exact class.
                </p>
              )}
              <ul className="flex flex-col gap-3" aria-label={`${course.code} sections in ${term.name}`}>
                {groups.map((g, gi) => {
                  return (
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
                          return (
                            <li key={s.classNumber}>
                              <Button
                                variant="outline"
                                className="h-10"
                                disabled={added}
                                onClick={() =>
                                  onAdd({
                                    classNumber: s.classNumber,
                                    courseCode: course.id.toUpperCase(),
                                    section: s.section,
                                    title: course.name,
                                    credits: course.credits,
                                    delivery: s.delivery,
                                    instructors: g.instructors,
                                    meetings: [],
                                  })
                                }
                              >
                                {added ? "Added: " : "Add "}section {s.section}
                                <span className="text-muted-foreground"> · {DELIVERY_LABEL[s.delivery]}</span>
                              </Button>
                            </li>
                          )
                        })}
                      </ul>
                    </li>
                  )
                })}
              </ul>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
