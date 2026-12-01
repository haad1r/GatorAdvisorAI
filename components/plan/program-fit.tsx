"use client"

import * as React from "react"
import { CheckIcon, XIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, PlanRequest, WhatIfMode, WhatIfRequest, WhatIfView } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"

type Choice = "minor" | "major" | "switch"
const CHOICES: { id: Choice; label: string; mode: WhatIfMode; kind: "minor" | "major" }[] = [
  { id: "minor", label: "Add a minor", mode: "add", kind: "minor" },
  { id: "major", label: "Add a second major", mode: "add", kind: "major" },
  { id: "switch", label: "Switch my major", mode: "switch", kind: "major" },
]

/** "Can I fit a minor?" answered against this plan: same load, same graduation term. Nothing is saved. */
export function ProgramFit({
  request,
  onChange,
  onNewPlan,
}: {
  request: PlanRequest
  onChange: (next: PlanRequest, message: string) => void
  /** Starts a new plan (a tab) from this one with the program added. */
  onNewPlan: (programId: string) => void
}) {
  const api = useApi()
  const [choice, setChoice] = React.useState<Choice>("minor")
  const [programId, setProgramId] = React.useState("")
  const [result, setResult] = React.useState<WhatIfView | null>(null)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<ApiError | null>(null)
  const def = CHOICES.find((c) => c.id === choice)!
  const programs = useLoad(React.useCallback(() => api.getPrograms(def.kind), [api, def.kind]))

  const check = React.useCallback(
    async (id: string, req: PlanRequest, mode: WhatIfMode) => {
      if (!id) return
      setPending(true)
      setError(null)
      const r = await api.whatIf({ ...req, programId: id, mode } as WhatIfRequest)
      setPending(false)
      if (r.ok) setResult(r.data)
      else setError(r.error)
    },
    [api]
  )

  // A shown answer follows the plan: change the load or graduation and it's checked again.
  const asked = React.useRef<{ id: string; mode: WhatIfMode } | null>(null)
  React.useEffect(() => {
    if (asked.current) void check(asked.current.id, request, asked.current.mode)
  }, [request, check])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    asked.current = { id: programId, mode: def.mode }
    void check(programId, request, def.mode)
  }

  return (
    <section aria-labelledby="program-fit" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="program-fit" className="text-lg font-semibold">
          Room for a minor or another major?
        </h2>
        <p className="max-w-[62ch] text-sm text-muted-foreground">Checked against this plan: the same credits per term and the same graduation term.</p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">What to try</legend>
          <div className="flex flex-wrap gap-2">
            {CHOICES.map((c) => (
              <label
                key={c.id}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center rounded-full border px-4 text-sm has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                  choice === c.id ? "border-brand-blue bg-brand-blue/10 font-medium" : "border-input"
                )}
              >
                <input
                  type="radio"
                  name="program-fit-choice"
                  className="sr-only"
                  checked={choice === c.id}
                  onChange={() => {
                    setChoice(c.id)
                    setProgramId("")
                    setResult(null)
                    asked.current = null
                  }}
                />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-col gap-1.5 sm:w-80">
            <Label htmlFor="program-fit-program">{def.kind === "minor" ? "Minor" : "Major"}</Label>
            {programs.state.kind === "error" ? (
              <LoadFailed error={programs.state.error} onRetry={programs.retry} />
            ) : (
              <NativeSelect id="program-fit-program" value={programId} onChange={(e) => setProgramId(e.target.value)} disabled={programs.state.kind !== "ok"}>
                <option value="">{programs.state.kind === "ok" ? `Choose a ${def.kind}` : "Loading…"}</option>
                {programs.state.kind === "ok" &&
                  programs.state.data.programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.degree ? ` (${p.degree})` : ""}
                      {p.online ? ", UF Online" : ""}
                    </option>
                  ))}
              </NativeSelect>
            )}
          </div>
          <Button type="submit" variant="outline" className="h-10" disabled={!programId || pending}>
            {pending ? "Checking…" : "Check"}
          </Button>
        </div>
      </form>

      {error && <ErrorPanel {...toErrorPanel(error)} />}
      {result && <FitResult result={result} request={request} onChange={onChange} onNewPlan={onNewPlan} />}
    </section>
  )
}

function FitResult({
  result,
  request,
  onChange,
  onNewPlan,
}: {
  result: WhatIfView
  request: PlanRequest
  onChange: (next: PlanRequest, message: string) => void
  onNewPlan: (programId: string) => void
}) {
  const f = result.fit
  const name = result.mode === "add" ? `A ${f.programName} ${f.kind}` : `Switching to ${f.programName}`
  const credits = Math.abs(f.extraCredits)
  const adds =
    result.mode === "add"
      ? `It adds ${credits} credits to your plan, and you have room for ${f.room} at ${request.creditCap} a term.`
      : f.extraCredits >= 0
        ? `Your plan would need ${credits} more credits.`
        : `Your plan would need ${credits} fewer credits.`
  const s = f.suggestions
  const Icon = f.fits ? CheckIcon : XIcon
  const shared = result.scenarioPlan.shared

  return (
    <div role="status" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-4">
      <p className="flex items-start gap-2 text-base font-semibold">
        <Icon aria-hidden="true" className={cn("mt-1 size-4 shrink-0", f.fits ? "text-event-lab" : "text-destructive")} />
        {f.fits ? `${name} fits by ${f.by}.` : `${name} doesn't fit by ${f.by}.`}
      </p>
      {shared && (
        <p className="max-w-[62ch] text-sm">
          {shared.credits} of its credits also count as your {shared.requirement.toLowerCase()}
          {shared.needsApproval ? ", if your advisor approves it as your concentration outside the major" : ""}, so they aren&apos;t planned twice.
        </p>
      )}
      <p className="max-w-[62ch] text-sm text-muted-foreground">
        {adds}
        {!f.fits && result.mode === "add" && credits <= f.room && " There's room overall, but its prerequisites or the terms it's offered don't line up by then."}
      </p>
      {!f.fits && s && (s.earliestTerm || s.loadForTarget || s.summer) && (
        <div className="flex flex-col gap-2">
          <p className="text-sm">To make it fit:</p>
          <div className="flex flex-wrap gap-2">
            {s.loadForTarget && (
              <Button variant="outline" onClick={() => onChange({ ...request, creditCap: s.loadForTarget! }, `Up to ${s.loadForTarget} credits a term.`)}>
                Take up to {s.loadForTarget} credits a term
              </Button>
            )}
            {s.earliestTerm && (
              <Button variant="outline" onClick={() => onChange({ ...request, targetMode: "chosen", targetTerm: s.earliestTerm! }, `Graduation moved to ${s.earliestTerm}.`)}>
                Graduate in {s.earliestTerm}
              </Button>
            )}
            {s.summer && (
              <Button variant="outline" onClick={() => onChange({ ...request, summer: true }, "Summer classes added.")}>
                Add summer classes
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">These change your plan; the {f.kind} itself isn&apos;t added until you declare it.</p>
        </div>
      )}
      {result.mode === "add" && (
        <div className="flex flex-col items-start gap-1">
          <Button onClick={() => onNewPlan(result.scenario.find((p) => !result.baseline.some((b) => b.programId === p.programId))?.programId ?? "")}>
            Make a plan with {f.programName}
          </Button>
          <p className="text-xs text-muted-foreground">It opens as a new tab, so this plan stays as it is.</p>
        </div>
      )}
      {(result.coursesAdded.length > 0 || result.coursesDropped.length > 0) && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">
            Courses it {result.coursesDropped.length ? "changes" : "adds"} ({result.coursesAdded.length + result.coursesDropped.length})
          </summary>
          <div className="flex flex-col gap-2 pt-2">
            {result.coursesAdded.length > 0 && <p>Adds: {result.coursesAdded.join(", ")}</p>}
            {result.coursesDropped.length > 0 && <p>No longer needed: {result.coursesDropped.join(", ")}</p>}
          </div>
        </details>
      )}
      {result.caveats.length > 0 && <p className="text-xs text-muted-foreground">{result.caveats.join(" ")}</p>}
    </div>
  )
}
