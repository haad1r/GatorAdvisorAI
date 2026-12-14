"use client"

import * as React from "react"
import Link from "next/link"
import { PencilIcon, StarIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Autocomplete } from "@/components/ui/autocomplete"
import { Select } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { InstructorRating, SHOW_RMP } from "@/components/ratings/instructor-rating"
import { toErrorPanel } from "@/lib/api/errors"
import type {
  ApiError,
  ApiResult,
  ClassDetail,
  ClassDetailSave,
  CourseDetail,
  Delivery,
  Instructor,
  MeetingEntry,
  ScheduleTerm,
  TeacherSuggestions,
} from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLoad } from "@/lib/api/use-load"
import { GRADES } from "@/lib/coursework"
import { errorState, fieldError, hasErrors, initialFormState, type FieldErrors, type FormState } from "@/lib/forms"
import { formatCourseCode } from "@/lib/format"
import { isOnline } from "@/lib/schedule"
import { MAX_INSTRUCTOR, validateClassDetail } from "@/lib/schedules"
import { ClassFacts, type ClassInfo } from "./class-card"
import { MeetingFields } from "./meeting-fields"
import { SectionPicker } from "./section-picker"

/* The meeting fields and their errors are named "class.meetings.0.start"; the API names them "meetings.0.start". */
const prefixed = (errors: FieldErrors): FieldErrors => Object.fromEntries(Object.entries(errors).map(([k, v]) => [`class.${k}`, v]))

/** A class taken or under way: its grade, and whether it can be picked here (this term's classes only). */
export type GradeField = { value: string | null; save?: (grade: string | null) => Promise<ApiResult<unknown>> }

type Props = {
  courseCode: string
  title: string | null
  term: ScheduleTerm
  detail: (ClassInfo & { instructor?: string | null }) | null
  onClose: () => void
  /** Terms already over have no sections to pick from: the teacher is typed instead. */
  published?: boolean
  grade?: GradeField
}

const GRADE_CHOICES = [{ value: "", label: "No grade yet" }, ...GRADES.map((g) => ({ value: g, label: g }))]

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
  published = true,
  grade,
}: Props & {
  /** The saved details, or null once cleared. */
  onSaved?: (detail: ClassDetail | null) => void
  /** Edit somewhere else (the builder's own fields) instead of here. */
  onEdit?: () => void
  /** Save the times somewhere else (a schedule); the class itself can't change then. */
  save?: (meetings: MeetingEntry[]) => Promise<ApiResult<unknown>>
}) {
  const empty = (!detail || (!detail.classNumber && detail.meetings.length === 0 && detail.instructors.length === 0)) && !grade?.value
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
          <ClassForm courseCode={courseCode} title={title} term={term} detail={detail} onClose={onClose} onSaved={onSaved} save={save} published={published} grade={grade} />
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
              {grade && (
                <p className={cn("flex items-baseline justify-between gap-3", detail && (detail.instructors.length > 0 || detail.classNumber || detail.meetings.length > 0) && "border-t border-border pt-3")}>
                  <span className="text-muted-foreground">Grade</span>
                  <span className={grade.value ? "text-base font-semibold tabular-nums" : "text-muted-foreground"}>{grade.value ?? "No grade yet"}</span>
                </p>
              )}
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
  published = true,
  grade,
}: Props & { onSaved?: (detail: ClassDetail | null) => void; save?: (meetings: MeetingEntry[]) => Promise<ApiResult<unknown>> }) {
  const api = useApi()
  const [classNumber, setClassNumber] = React.useState(detail?.classNumber ?? null)
  const [teacher, setTeacher] = React.useState(detail?.instructor ?? "")
  const [picked, setPicked] = React.useState(grade?.value ?? "")
  const [delivery, setDelivery] = React.useState<Delivery | null>(detail?.delivery ?? null)
  const [meetings, setMeetings] = React.useState<MeetingEntry[]>(detail?.meetings ?? [])
  const [form, setForm] = React.useState<FormState>(initialFormState)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [pending, setPending] = React.useState(false)
  const code = formatCourseCode(courseCode)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const body: ClassDetailSave = { term: term.code, courseCode, classNumber, meetings, ...(!published && { instructor: teacher.trim() || null }) }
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
    // Only the grade changed on a class with nothing else entered: no class details to keep.
    const nothing = !detail && !classNumber && meetings.length === 0 && !teacher.trim()
    let saved: ClassDetail | null = null
    if (!nothing) {
      const result = await api.saveClassDetail(body)
      if (!result.ok) {
        setPending(false)
        if (result.error.fieldErrors) setForm(errorState(prefixed(result.error.fieldErrors)))
        return setError(result.error)
      }
      saved = result.data
    }
    if (grade?.save && (picked || null) !== grade.value) {
      const graded = await grade.save(picked || null)
      if (!graded.ok) {
        setPending(false)
        return setError(graded.error)
      }
    }
    setPending(false)
    onSaved?.(saved)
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
      {!save && !published && (
        <section className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">
            <label id="class-instructor-label" htmlFor="class-instructor">
              Teacher
            </label>
          </h3>
          <div className="flex flex-col gap-1.5 sm:max-w-sm">
            <TeacherField term={term} courseCode={courseCode} value={teacher} onChange={setTeacher} invalid={!!fieldError(form, "class.instructor")} />
            {fieldError(form, "class.instructor") && (
              <p id="class-instructor-error" className="text-xs font-medium text-destructive">
                {fieldError(form, "class.instructor")}
              </p>
            )}
          </div>
        </section>
      )}
      {!save && published && (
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
      {grade &&
        (grade.save ? (
          <section aria-labelledby="class-grade" className="flex flex-col gap-3">
            <h3 id="class-grade" className="text-base font-semibold">
              Grade
            </h3>
            <div className="flex flex-col gap-1.5">
              <Select id="class-grade-pick" aria-label="Grade" aria-describedby="class-grade-note" className="sm:max-w-48" value={picked} onValueChange={setPicked} options={GRADE_CHOICES} />
              <p id="class-grade-note" className="text-xs text-muted-foreground">
                Counts toward your GPA once the rest of this term has grades.
              </p>
            </div>
          </section>
        ) : (
          <section aria-labelledby="class-grade" className="flex flex-col gap-1.5">
            <h3 id="class-grade" className="text-base font-semibold">
              Grade
            </h3>
            <p className="text-sm">
              {grade.value ?? "No grade yet"}
              <span className="text-muted-foreground">, from your record. </span>
              <Link href="/import" className="font-medium text-brand-blue underline-offset-4 hover:underline">
                Change it on Import
              </Link>
            </p>
          </section>
        ))}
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

/** A typed teacher, with the names UF listed for this course to pick from, so the rating can be found. */
function TeacherField({ term, courseCode, value, onChange, invalid }: { term: ScheduleTerm; courseCode: string; value: string; onChange: (v: string) => void; invalid: boolean }) {
  const api = useApi()
  const { state } = useLoad<TeacherSuggestions>(React.useCallback(() => api.getTeacherSuggestions(term.code, courseCode), [api, term.code, courseCode]))
  const groups = React.useMemo(() => {
    if (state.kind !== "ok") return []
    const item = (i: Instructor) => ({ value: i.name, detail: <Quality instructor={i} /> })
    return [
      { label: `Taught it in ${term.name}`, items: state.data.inTerm.map(item) },
      { label: "Taught it in other terms", items: state.data.otherTerms.map(item) },
    ]
  }, [state, term.name])
  return (
    <Autocomplete
      id="class-instructor"
      aria-labelledby="class-instructor-label"
      value={value}
      onValueChange={onChange}
      groups={groups}
      maxLength={MAX_INSTRUCTOR}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? "class-instructor-error" : undefined}
    />
  )
}

function Quality({ instructor }: { instructor: Instructor }) {
  const quality = instructor.rating?.quality
  if (!SHOW_RMP || quality == null) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <StarIcon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">rated </span>
      {quality.toFixed(1)}
    </span>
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
