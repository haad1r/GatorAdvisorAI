"use client"

import * as React from "react"
import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { DELIVERY_LABEL, formatCredits } from "@/components/courses/labels"
import { InstructorRating, SHOW_RMP } from "@/components/ratings/instructor-rating"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, CourseDetail, CourseSummary, SavedSection, ScheduleTerm } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"

/** Find a course, then pick one of its sections in this schedule's term. */
export function AddClass({ term, taken, onAdd }: { term: ScheduleTerm; taken: string[]; onAdd: (section: SavedSection) => void }) {
  const api = useApi()
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<CourseSummary[] | null>(null)
  const [course, setCourse] = React.useState<CourseDetail | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)

  async function search(e: React.FormEvent) {
    e.preventDefault()
    if (!query.trim()) return
    setPending(true)
    setError(null)
    setCourse(null)
    const r = await api.getCourses({ q: query.trim() })
    setPending(false)
    if (r.ok) setResults(r.data.results.slice(0, 8))
    else setError(r.error)
  }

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
      <form role="search" onSubmit={search} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-col gap-1.5 sm:flex-1">
          <Label htmlFor="add-class-query">Course code or title</Label>
          <Input id="add-class-query" placeholder="e.g. COP 3502 or Calculus" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" className="h-10" disabled={pending || !query.trim()}>
          <SearchIcon aria-hidden="true" />
          Search
        </Button>
      </form>
      {error && <ErrorPanel {...toErrorPanel(error)} />}

      <div role="status" className="flex flex-col gap-2">
        {results && !course && (
          results.length === 0 ? (
            <p className="text-sm text-muted-foreground">No courses match “{query}”.</p>
          ) : (
            <ul className="flex flex-col gap-1" aria-label="Matching courses">
              {results.map((c) => (
                <li key={c.id}>
                  <Button variant="ghost" className="h-auto min-h-10 w-full justify-start whitespace-normal text-left" onClick={() => open(c.id)}>
                    <span className="font-semibold">{c.code}</span> {c.name}
                    <span className="text-muted-foreground"> · {formatCredits(c.credits)}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )
        )}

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
