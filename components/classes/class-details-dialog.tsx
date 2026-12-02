"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ClassDetail, CourseDetail, MeetingEntry, ScheduleTerm } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { errorState, hasErrors, initialFormState, type FieldErrors, type FormState } from "@/lib/forms"
import { formatCourseCode } from "@/lib/format"
import { validateClassDetail } from "@/lib/schedules"
import { MeetingFields } from "./meeting-fields"
import { SectionPicker } from "./section-picker"

/* The meeting fields and their errors are named "class.meetings.0.start"; the API names them "meetings.0.start". */
const prefixed = (errors: FieldErrors): FieldErrors => Object.fromEntries(Object.entries(errors).map(([k, v]) => [`class.${k}`, v]))

/** Pick a section and enter the times for one planned class. Saves to the class, not to a schedule. */
export function ClassDetailsDialog({
  courseCode,
  title,
  term,
  detail,
  onClose,
  onSaved,
}: {
  courseCode: string
  title: string | null
  term: ScheduleTerm
  detail: ClassDetail | null
  onClose: () => void
  /** The saved details, or null once cleared. */
  onSaved: (detail: ClassDetail | null) => void
}) {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getCourse(courseCode.toLowerCase()), [api, courseCode])
  const { state, retry } = useLoad<CourseDetail>(fetcher)
  const [classNumber, setClassNumber] = React.useState(detail?.classNumber ?? null)
  const [meetings, setMeetings] = React.useState<MeetingEntry[]>(detail?.meetings ?? [])
  const [form, setForm] = React.useState<FormState>(initialFormState)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)
  const code = formatCourseCode(courseCode)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const body = { term: term.code, courseCode, classNumber, meetings }
    const errors = validateClassDetail(body)
    if (hasErrors(errors)) return setForm(errorState(prefixed(errors), "Fix these before saving."))
    setPending(true)
    setError(null)
    setForm(initialFormState)
    const result = await api.saveClassDetail(body)
    setPending(false)
    if (!result.ok) {
      if (result.error.fieldErrors) setForm(errorState(prefixed(result.error.fieldErrors)))
      return setError(result.error)
    }
    onSaved(result.data)
  }

  async function clear() {
    setPending(true)
    setError(null)
    const result = await api.clearClassDetail(term.code, courseCode)
    setPending(false)
    if (!result.ok) return setError(result.error)
    onSaved(null)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="pr-8 pl-0 text-left text-lg leading-snug">
            <span className="font-mono">{code}</span> {title}
          </DialogTitle>
          <p className="text-sm text-muted-foreground">{term.name}</p>
        </DialogHeader>
        <form onSubmit={save} noValidate className="flex flex-col gap-6">
          <section aria-labelledby="class-section" className="flex flex-col gap-3">
            <h3 id="class-section" className="text-base font-semibold">
              Section
            </h3>
            {state.kind === "loading" && <LoadingBlock />}
            {state.kind === "error" && <LoadFailed error={state.error} onRetry={retry} />}
            {state.kind === "ok" && (
              <SectionPicker course={state.data} term={term} selected={classNumber} onPick={(s) => setClassNumber((n) => (n === s.classNumber ? null : s.classNumber))} />
            )}
          </section>
          <section aria-labelledby="class-times" className="flex flex-col gap-3">
            <h3 id="class-times" className="text-base font-semibold">
              Times and room
            </h3>
            <MeetingFields idPrefix="class" code={code} termCode={term.code} meetings={meetings} form={form} onChange={setMeetings} />
          </section>
          {error && <ErrorPanel {...toErrorPanel(error)} />}
          {form.status === "error" && <p role="alert" className="text-sm text-destructive">Fix the highlighted fields.</p>}
          <div className="sticky -bottom-4 -mx-4 flex flex-wrap justify-end gap-2 border-t border-border bg-popover px-4 py-3">
            {detail && (
              <Button type="button" variant="ghost" className="mr-auto h-10 text-muted-foreground" disabled={pending} onClick={clear}>
                Clear
              </Button>
            )}
            <Button type="button" variant="outline" className="h-10" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" className="h-10 px-5" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
