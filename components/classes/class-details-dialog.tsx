"use client"

import * as React from "react"
import { PencilIcon } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Autocomplete } from "@/components/ui/autocomplete"
import { Select } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { InstructorRating, QualityStar } from "@/components/ratings/instructor-rating"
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
import { ColorPicker } from "./color-picker"
import type { CourseColor } from "@/lib/course-colors"
import { SectionLookup } from "./section-lookup"

/* The meeting fields and their errors are named "class.meetings.0.start"; the API names them "meetings.0.start". */
const prefixed = (errors: FieldErrors): FieldErrors => Object.fromEntries(Object.entries(errors).map(([k, v]) => [`class.${k}`, v]))

/** A class taken or under way: its grade, and how to change it (none for transfer credit). */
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
  /** The course's colour as the caller knows it, and what to do once a pick saves. Without it the picker loads the colour itself. */
  color?: { value: CourseColor | null; onSaved: (colors: Record<string, CourseColor>) => void }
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
  color,
}: Props & {
  /** The saved details, or null once cleared. */
  onSaved?: (detail: ClassDetail | null) => void
  /** Edit somewhere else (the builder's own fields) instead of here. */
  onEdit?: () => void
  /** Save the times somewhere else (a schedule); the class itself can't change then. */
  save?: (meetings: MeetingEntry[]) => Promise<ApiResult<unknown>>
}) {
  const empty = !detail || (!detail.classNumber && detail.meetings.length === 0 && detail.instructors.length === 0)
  // A class with a grade row opens on it, so the grade is one click away.
  const [editing, setEditing] = React.useState(empty && !onEdit && !grade)
  const code = formatCourseCode(courseCode)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={editing ? "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl" : "max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"}>
        <DialogHeader>
          {/* While editing, the course's colour sits right after its name. */}
          <div className="flex items-center gap-1 pr-8">
            <DialogTitle className="pl-0 text-left text-lg leading-snug">
              <span className="font-mono">{code}</span> {title}
            </DialogTitle>
            {editing && <ColorPicker courseCode={courseCode} value={color?.value} onSaved={color?.onSaved} labelled={false} />}
          </div>
          <p className="text-sm text-muted-foreground">{term.name}</p>
        </DialogHeader>
        {editing ? (
          <ClassForm courseCode={courseCode} title={title} term={term} detail={detail} onClose={onClose} onSaved={onSaved} save={save} published={published} />
        ) : (
          <>
            <div className="flex flex-col gap-3 text-sm">
              {detail?.instructors.map((i) => <InstructorRating key={i.name} instructor={i} />)}
              {/* A typed name is looked up as written, so the rating could be a namesake's. */}
              {detail && !detail.classNumber && detail.instructors.some((i) => i.rating) && <p className="text-xs text-muted-foreground">Rating matched by name.</p>}
              {detail?.classNumber && (
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-muted-foreground">Class number</span>
                  <span className="font-mono text-base font-semibold">{detail.classNumber}</span>
                </p>
              )}
              <ClassFacts detail={detail} timesOnly />
              {grade && <GradeRow grade={grade} divided={!empty} />}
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
}: Props & { onSaved?: (detail: ClassDetail | null) => void; save?: (meetings: MeetingEntry[]) => Promise<ApiResult<unknown>> }) {
  const api = useApi()
  const [classNumber, setClassNumber] = React.useState(detail?.classNumber ?? null)
  const [teacher, setTeacher] = React.useState(detail?.instructor ?? "")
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
    // Nothing entered on a class with no details yet: nothing to keep.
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
            <label id="class-section-label" htmlFor="class-section-pick">
              Class
            </label>
          </h3>
          <Sections
            courseCode={courseCode}
            term={term}
            selected={classNumber}
            onPick={(s) => {
              setClassNumber(s?.classNumber ?? null)
              setDelivery(s?.delivery ?? null)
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

/** The grade alone; picking another saves it at once. */
function GradeRow({ grade, divided }: { grade: GradeField; divided: boolean }) {
  const [value, setValue] = React.useState(grade.value ?? "")
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<ApiError | null>(null)
  /** What the grade was before the last change, to put back. */
  const [previous, setPrevious] = React.useState<string | null>(null)
  const save = grade.save

  async function pick(next: string, undoing = false) {
    if (!save || next === value) return
    const before = value
    setValue(next)
    setPending(true)
    setError(null)
    const result = await save(next || null)
    setPending(false)
    if (!result.ok) {
      setValue(before)
      setError(result.error)
    } else setPrevious(undoing ? null : before)
  }

  return (
    <div className={cn("flex flex-col gap-2", divided && "border-t border-border pt-3")}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">Grade</span>
        {save ? (
          <Select
            aria-label="Grade"
            className={cn(
              "-mr-2 h-9 w-auto gap-1.5 border-transparent px-2 hover:bg-muted dark:bg-transparent dark:hover:bg-track",
              value ? "text-base font-semibold tabular-nums md:text-base" : "text-muted-foreground"
            )}
            value={value}
            disabled={pending}
            onValueChange={(next) => pick(next)}
            options={GRADE_CHOICES}
          />
        ) : (
          <span className={value ? "text-base font-semibold tabular-nums" : "text-muted-foreground"}>{value || "No grade yet"}</span>
        )}
      </div>
      {save && (
        <div className="flex min-h-9 items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Changes your GPA, degree audit and plan.</p>
          {previous !== null && (
            <Button type="button" variant="ghost" className="h-9" disabled={pending} onClick={() => pick(previous, true)}>
              Undo
            </Button>
          )}
        </div>
      )}
      {error && <ErrorPanel {...toErrorPanel(error)} />}
    </div>
  )
}

/** A typed teacher, with the names UF listed for this course to pick from, so the rating can be found. */
function TeacherField({ term, courseCode, value, onChange, invalid }: { term: ScheduleTerm; courseCode: string; value: string; onChange: (v: string) => void; invalid: boolean }) {
  const api = useApi()
  const { state } = useLoad<TeacherSuggestions>(React.useCallback(() => api.getTeacherSuggestions(term.code, courseCode), [api, term.code, courseCode]))
  const groups = React.useMemo(() => {
    if (state.kind !== "ok") return []
    const item = (i: Instructor) => ({ value: i.name, detail: <QualityStar instructor={i} /> })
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

function Sections({ courseCode, term, selected, onPick }: { courseCode: string; term: ScheduleTerm; selected: string | null; onPick: React.ComponentProps<typeof SectionLookup>["onPick"] }) {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getCourse(courseCode.toLowerCase()), [api, courseCode])
  const { state, retry } = useLoad<CourseDetail>(fetcher)
  if (state.kind === "loading") return <LoadingBlock />
  if (state.kind === "error") return <LoadFailed error={state.error} onRetry={retry} />
  return <SectionLookup id="class-section-pick" labelledBy="class-section-label" course={state.data} term={term} selected={selected} onPick={onPick} />
}
