"use client"

import * as React from "react"
import { PencilIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { InstructorRating } from "@/components/ratings/instructor-rating"
import { toErrorPanel } from "@/lib/api/errors"
import type { ApiError, ApiResult, ClassDetail, CourseDetail, Delivery, MeetingEntry, ScheduleTerm } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { errorState, hasErrors, initialFormState, type FieldErrors, type FormState } from "@/lib/forms"
import { formatCourseCode } from "@/lib/format"
import { isOnline } from "@/lib/schedule"
import { validateClassDetail } from "@/lib/schedules"
import { ClassFacts, type ClassInfo } from "./class-card"
import { MeetingFields } from "./meeting-fields"
import { SectionPicker } from "./section-picker"

/* The meeting fields and their errors are named "class.meetings.0.start"; the API names them "meetings.0.start". */
const prefixed = (errors: FieldErrors): FieldErrors => Object.fromEntries(Object.entries(errors).map(([k, v]) => [`class.${k}`, v]))

type Props = {
  courseCode: string
  title: string | null
  term: ScheduleTerm
  detail: ClassInfo | null
  onClose: () => void
}

/**
 * One class, enlarged. With something entered it opens as a card to read, with
 * Edit; with nothing entered it opens straight into the fields.
 */
export function ClassDetailsDialog({
  courseCode,
  title,
  term,
  detail,
  onClose,
  onSaved,
  onEdit,
  save,
}: Props & {
  /** The saved details, or null once cleared. */
  onSaved?: (detail: ClassDetail | null) => void
  /** Edit somewhere else (the builder's own fields) instead of here. */
  onEdit?: () => void
  /** Save the times somewhere else (a schedule); the class itself can't change then. */
  save?: (meetings: MeetingEntry[]) => Promise<ApiResult<unknown>>
}) {
  const empty = !detail || (!detail.classNumber && detail.meetings.length === 0)
  const [editing, setEditing] = React.useState(empty && !onEdit)
  const code = formatCourseCode(courseCode)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={editing ? "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl" : "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"}>
        <DialogHeader>
          <DialogTitle className="pr-8 pl-0 text-left text-lg leading-snug">
            <span className="font-mono">{code}</span> {title}
          </DialogTitle>
          <p className="text-sm text-muted-foreground">{term.name}</p>
        </DialogHeader>
        {editing ? (
          <ClassForm courseCode={courseCode} title={title} term={term} detail={detail} onClose={onClose} onSaved={onSaved} save={save} />
        ) : (
          <>
            <div className="flex flex-col gap-3 text-sm">
              {detail?.instructors.map((i) => <InstructorRating key={i.name} instructor={i} />)}
              {detail?.classNumber && (
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground">Class number</span>
                  <span className="font-mono text-base font-semibold">{detail.classNumber}</span>
                </p>
              )}
              <ClassFacts detail={detail} timesOnly />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" className="h-10" onClick={onClose}>
                Close
              </Button>
              {(onEdit || onSaved || save) && (
                <Button type="button" className="h-10 px-5" onClick={onEdit ?? (() => setEditing(true))}>
                  <PencilIcon aria-hidden="true" />
                  Edit
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ClassForm({
  courseCode,
  term,
  detail,
  onClose,
  onSaved,
  save,
}: Props & { onSaved?: (detail: ClassDetail | null) => void; save?: (meetings: MeetingEntry[]) => Promise<ApiResult<unknown>> }) {
  const api = useApi()
  const [classNumber, setClassNumber] = React.useState(detail?.classNumber ?? null)
  const [delivery, setDelivery] = React.useState<Delivery | null>(detail?.delivery ?? null)
  const [meetings, setMeetings] = React.useState<MeetingEntry[]>(detail?.meetings ?? [])
  const [form, setForm] = React.useState<FormState>(initialFormState)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)
  const code = formatCourseCode(courseCode)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const body = { term: term.code, courseCode, classNumber, meetings }
    const errors = validateClassDetail(body)
    if (hasErrors(errors)) return setForm(errorState(prefixed(errors), "Fix these before saving."))
    setPending(true)
    setError(null)
    setForm(initialFormState)
    if (save) {
      const result = await save(meetings)
      setPending(false)
      return result.ok ? onClose() : setError(result.error)
    }
    const result = await api.saveClassDetail(body)
    setPending(false)
    if (!result.ok) {
      if (result.error.fieldErrors) setForm(errorState(prefixed(result.error.fieldErrors)))
      return setError(result.error)
    }
    onSaved?.(result.data)
  }

  async function clear() {
    setPending(true)
    setError(null)
    const result = await api.clearClassDetail(term.code, courseCode)
    setPending(false)
    if (!result.ok) return setError(result.error)
    onSaved?.(null)
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-6">
      {!save && (
        <section aria-labelledby="class-section" className="flex flex-col gap-3">
          <h3 id="class-section" className="text-base font-semibold">
            Class
          </h3>
          <Sections
            courseCode={courseCode}
            term={term}
            selected={classNumber}
            onPick={(s) => {
              setClassNumber(s.classNumber === classNumber ? null : s.classNumber)
              setDelivery(s.classNumber === classNumber ? null : s.delivery)
            }}
          />
        </section>
      )}
      <section aria-labelledby="class-times" className="flex flex-col gap-3">
        <h3 id="class-times" className="text-base font-semibold">
          Times
        </h3>
        <MeetingFields idPrefix="class" code={code} termCode={term.code} meetings={meetings} form={form} online={isOnline(delivery)} onChange={setMeetings} />
      </section>
      {error && <ErrorPanel {...toErrorPanel(error)} />}
      {form.status === "error" && <p role="alert" className="text-sm text-destructive">Fix the highlighted fields.</p>}
      <div className="sticky -bottom-4 -mx-4 flex flex-wrap justify-end gap-2 border-t border-border bg-popover px-4 py-3">
        {detail && !save && (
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
  )
}

function Sections({ courseCode, term, selected, onPick }: { courseCode: string; term: ScheduleTerm; selected: string | null; onPick: React.ComponentProps<typeof SectionPicker>["onPick"] }) {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getCourse(courseCode.toLowerCase()), [api, courseCode])
  const { state, retry } = useLoad<CourseDetail>(fetcher)
  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") return <LoadFailed error={state.error} onRetry={retry} />
  return <SectionPicker course={state.data} term={term} selected={selected} onPick={onPick} />
}
