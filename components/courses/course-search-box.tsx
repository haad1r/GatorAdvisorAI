"use client"

import * as React from "react"
import { SearchIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { formatCredits } from "@/components/courses/labels"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, CourseSummary } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"

/** Search the catalog by code or title and pick one result. Used by the schedule builder and the plan. */
export function CourseSearchBox({
  id,
  onPick,
  disabled = false,
  hidden = false,
}: {
  id: string
  onPick: (course: CourseSummary) => void
  disabled?: boolean
  hidden?: boolean
}) {
  const api = useApi()
  const [query, setQuery] = React.useState("")
  const [searched, setSearched] = React.useState("")
  const [results, setResults] = React.useState<CourseSummary[] | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)

  async function search(e: React.FormEvent) {
    e.preventDefault()
    if (!query.trim()) return
    setPending(true)
    setError(null)
    const r = await api.getCourses({ q: query.trim() })
    setPending(false)
    setSearched(query.trim())
    if (r.ok) setResults(r.data.results.slice(0, 8))
    else setError(r.error)
  }

  return (
    <div hidden={hidden} className="flex flex-col gap-3">
      <form role="search" onSubmit={search} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-col gap-1.5 sm:flex-1">
          <Label htmlFor={id}>Course code or title</Label>
          <Input id={id} placeholder="e.g. COP 3502 or Calculus" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" className="h-10" disabled={pending || !query.trim()}>
          <SearchIcon aria-hidden="true" />
          Search
        </Button>
      </form>
      {error && <ErrorPanel {...toErrorPanel(error)} />}
      <div role="status">
        {results &&
          (results.length === 0 ? (
            <p className="text-sm text-muted-foreground">No courses match “{searched}”.</p>
          ) : (
            <ul className="flex flex-col gap-1" aria-label="Matching courses">
              {results.map((c) => (
                <li key={c.id}>
                  <Button
                    variant="ghost"
                    className="h-auto min-h-10 w-full justify-start whitespace-normal text-left"
                    disabled={disabled}
                    onClick={() => onPick(c)}
                  >
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-code font-semibold whitespace-nowrap">{c.code}</span>
                      <span>{c.name}</span>
                      <span className="text-muted-foreground">{formatCredits(c.credits)}</span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          ))}
      </div>
    </div>
  )
}
