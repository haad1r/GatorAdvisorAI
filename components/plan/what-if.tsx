"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { Label } from "@/components/ui/label"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { ResultStatusBadge } from "@/components/feedback/result-status-badge"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, PlanRequest, ProgramList, ProgramOutlook, WhatIfView } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { programLabel } from "@/lib/programs"

/** Another major, tried on a copy of the record. The saved plan and record never change. */
export function WhatIf({ request }: { request: PlanRequest }) {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getPrograms(), [api])
  const { state } = useLoad<ProgramList>(fetcher)
  const [programId, setProgramId] = React.useState("")
  const [result, setResult] = React.useState<WhatIfView | null>(null)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)

  async function compare(e: React.FormEvent) {
    e.preventDefault()
    if (!programId) return
    setPending(true)
    setError(null)
    setResult(null)
    const { targetTerm, creditCap, summer } = request
    const response = await api.whatIf({ programId, targetTerm, creditCap, summer })
    setPending(false)
    if (response.ok) setResult(response.data)
    else setError(response.error)
  }

  return (
    <section aria-labelledby="what-if" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-4 lg:px-6 lg:py-5">
      <h2 id="what-if" className="text-base font-semibold lg:text-lg">
        What if you changed your major?
      </h2>
      <p className="text-sm text-muted-foreground">Compare another major using the choices above. Nothing is saved or changed.</p>
      <form onSubmit={compare} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-1">
          <Label htmlFor="what-if-major">Major to compare</Label>
          <NativeSelect id="what-if-major" value={programId} disabled={state.kind !== "ok"} onChange={(e) => setProgramId(e.target.value)}>
            <option value="" disabled>
              {state.kind === "error" ? "The list of majors didn't load" : "Select…"}
            </option>
            {state.kind === "ok" &&
              state.data.programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {programLabel(p)}
                </option>
              ))}
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline" disabled={!programId || pending}>
          {pending ? "Comparing…" : "Compare"}
        </Button>
      </form>
      {error && <ErrorPanel {...toErrorPanel(error)} />}
      <div role="status">{result && <Comparison result={result} />}</div>
    </section>
  )
}

function Comparison({ result }: { result: WhatIfView }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Side title="Now" programs={result.baseline} planStatus={result.currentPlan.status} />
        <Side title="What if" programs={result.scenario} planStatus={result.scenarioPlan.status} />
      </div>
      {result.scenarioPlan.blockers.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <h3 className="font-semibold">What stands in the way of the new plan</h3>
          <ul className="list-disc pl-5">
            {result.scenarioPlan.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      <CourseList title="Courses the new plan adds" courses={result.coursesAdded} />
      <CourseList title="Courses it drops" courses={result.coursesDropped} />
      {result.caveats.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {result.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Side({ title, programs, planStatus }: { title: string; programs: ProgramOutlook[]; planStatus: "feasible" | "infeasible" }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {programs.map((p) => (
        <div key={p.programId} className="flex flex-col gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{p.name}</span>
            <ResultStatusBadge status={p.status} />
          </div>
          <p className="text-muted-foreground">
            {p.completedCredits} credits done, {p.inProgressCredits} in progress,{" "}
            {p.remainingCredits === null ? "credits still needed unknown" : `${p.remainingCredits} still needed`}
          </p>
          <p className="text-muted-foreground">
            Requirements: {p.requirements.met} met, {p.requirements.inProgress} in progress, {p.requirements.notMet} not met, {p.requirements.unknown} unknown
          </p>
        </div>
      ))}
      <p className="text-sm">{planStatus === "feasible" ? "A workable plan was found." : "No workable plan with these choices."}</p>
    </div>
  )
}

function CourseList({ title, courses }: { title: string; courses: string[] }) {
  return (
    <div className="text-sm">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-muted-foreground">{courses.length ? courses.join(", ") : "None."}</p>
    </div>
  )
}
