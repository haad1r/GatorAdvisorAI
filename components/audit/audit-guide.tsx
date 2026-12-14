"use client"

import * as React from "react"
import { CheckIcon, CircleDashedIcon, CircleIcon, CircleQuestionMarkIcon, HelpCircleIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import type { DegreeAudit, TrackingProgram } from "@/lib/api/types"

/** The "?" walkthrough: the student's own numbers, a step at a time. */
export function AuditGuide({ audit, tracking }: { audit: DegreeAudit; tracking: TrackingProgram[] }) {
  const [step, setStep] = React.useState(0)
  const genEd = audit.requirements.filter((r) => r.category === "gen_ed")
  const done = genEd.filter((r) => r.status === "met")
  const open = genEd.filter((r) => r.status !== "met")
  const steps = [
    {
      title: "Your programs",
      text: "Each program is a list of requirements. A requirement is done once its courses are passed.",
      body: (
        <ul className="flex flex-col gap-2">
          {audit.programs.map((p) => (
            <li key={p.id} className="flex items-baseline justify-between gap-4">
              <span className="font-medium">{p.name}</span>
              <span className="text-muted-foreground tabular-nums">
                {p.requirementsDone} of {p.requirementsTotal} done
              </span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      title: "Gen Ed",
      text: `You've finished ${done.length} of ${genEd.length} Gen Ed requirements.`,
      body: (
        <div className="flex flex-col gap-3">
          {done.length > 0 && (
            <ul aria-label="Finished" className="flex flex-wrap gap-2">
              {done.map((r) => (
                <li key={r.id} className="flex items-center gap-1.5 rounded-full bg-event-lab/12 px-3 py-1">
                  <CheckIcon aria-hidden="true" className="size-3.5" />
                  {r.title}
                </li>
              ))}
            </ul>
          )}
          {open.length > 0 && (
            <p className="text-muted-foreground">Still open: {open.map((r) => r.title).join(", ")}.</p>
          )}
        </div>
      ),
    },
    {
      title: "Critical Tracking",
      text: "Each major lists courses and a GPA you must reach by certain semesters. Miss them and UF can ask you to change majors.",
      body: (
        <ul className="flex flex-col gap-3">
          {tracking.length === 0 && <li className="text-muted-foreground">Your program has no Critical Tracking.</li>}
          {tracking.map((t) => (
            <li key={t.programId} className="flex flex-col gap-0.5">
              <span className="font-medium">{t.programName}</span>
              <span className="text-muted-foreground">
                {t.nextDeadline ? `Next: ${t.nextDeadline.description}, by ${t.nextDeadline.deadlineTerm}.` : "All caught up."}
              </span>
            </li>
          ))}
        </ul>
      ),
    },
    {
      title: "Reading the page",
      text: "Things with a button you can fix. Notes can be dismissed, and Show brings them back.",
      body: (
        <ul className="flex flex-col gap-2">
          {(
            [
              [CheckIcon, "Done", "passed"],
              [CircleDashedIcon, "In progress", "you're taking it now"],
              [CircleIcon, "Not met", "still to take"],
              [HelpCircleIcon, "Unknown", "ask your advisor"],
            ] as const
          ).map(([Icon, label, meaning]) => (
            <li key={label} className="flex items-center gap-2">
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="font-medium">{label}</span>
              <span className="text-muted-foreground">{meaning}</span>
            </li>
          ))}
        </ul>
      ),
    },
  ]
  const at = steps[step]
  const last = step === steps.length - 1

  return (
    <Dialog onOpenChange={(isOpen) => isOpen && setStep(0)}>
      <DialogTrigger render={<Button variant="ghost" size="icon" className="size-10 rounded-full text-muted-foreground" aria-label="How your audit works" />}>
        <CircleQuestionMarkIcon aria-hidden="true" className="size-5" />
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] gap-4 overflow-y-auto p-6 sm:max-w-md">
        <DialogTitle className="px-0 pr-8 text-left text-lg leading-snug font-semibold">{at.title}</DialogTitle>
        <DialogDescription className="text-left text-[15px] text-foreground">{at.text}</DialogDescription>
        <div aria-live="polite" className="min-h-32">
          {at.body}
        </div>
        <div className="flex items-center gap-3">
          <ol aria-label={`Step ${step + 1} of ${steps.length}`} className="mr-auto flex gap-1.5">
            {steps.map((s, i) => (
              <li key={s.title} aria-hidden="true" className={cn("size-2 rounded-full", i === step ? "bg-primary" : "bg-track")} />
            ))}
          </ol>
          <Button variant="outline" className="h-10 px-4" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
          <Button className="h-10 px-4" onClick={() => (last ? setStep(0) : setStep((s) => s + 1))}>
            {last ? "Start over" : "Next"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
