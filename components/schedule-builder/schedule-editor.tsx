"use client"

import * as React from "react"
import { CopyIcon, StarIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { FormField } from "@/components/forms/form-field"
import { FormErrorSummary } from "@/components/forms/form-error-summary"
import { AgendaList } from "@/components/calendar/agenda-list"
import { OnlineTiles } from "@/components/calendar/online-tiles"
import { ClassDetailsDialog } from "@/components/classes/class-details-dialog"
import { WeekGrid } from "@/components/calendar/week-grid"
import { formatCredits } from "@/components/courses/labels"
import { toErrorPanel, toFormState } from "@/lib/api/errors"
import type { ApiError, ClassDetail, MeetingEntry, SavedSchedule, SavedSection, ScheduleCheck, ScheduleMeeting, ScheduleTerm } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { formatCourseCode } from "@/lib/format"
import { errorState, fieldError, hasErrors, initialFormState, type FormState } from "@/lib/forms"
import { KIND_LABEL, WEEK, checkMarks, dayName, formatTimeRange, unscheduled } from "@/lib/schedule"
import { withColors, type CourseColor } from "@/lib/course-colors"
import { MAX_SECTIONS, toSave, validateScheduleSave, weeklyMeetings } from "@/lib/schedules"
import { AddClass } from "./add-class"
import type { PlannedCourse } from "./schedule-builder"
import { BlockedTimes } from "./blocked-times"
import { RegistrationCheck } from "./registration-check"
import { SectionEditor } from "./section-editor"

type SaveState = { kind: "idle" } | { kind: "saved" } | { kind: "stale"; error: ApiError } | { kind: "failed"; error: ApiError }

export function ScheduleEditor({
  schedule,
  term,
  planned,
  details,
  onDetails,
  busy,
  onSaved,
  onDirty,
  onDuplicate,
  onDelete,
  onMakePrimary,
  onReload,
  colors,
  onColors,
}: {
  schedule: SavedSchedule
  term: ScheduleTerm
  /** Courses the student's main plan has in this term. */
  planned: PlannedCourse[]
  /** What's been entered about this term's classes. */
  details: ClassDetail[]
  onDetails: () => void
  /** Course colours by course code; a pick saves at once, apart from the schedule. */
  colors: Record<string, CourseColor>
  onColors: (colors: Record<string, CourseColor>) => void
  /** Another action (create, delete, primary) is running. */
  busy: boolean
  onSaved: (s: SavedSchedule) => void
  onDirty: (dirty: boolean) => void
  onDuplicate: () => void
  onDelete: () => Promise<ApiError | null>
  onMakePrimary: () => void
  onReload: () => void
}) {
  const api = useApi()
  const [draft, setDraft] = React.useState(schedule)
  const [form, setForm] = React.useState<FormState>(initialFormState)
  const [save, setSave] = React.useState<SaveState>({ kind: "idle" })
  const [pending, setPending] = React.useState(false)
  const [announce, setAnnounce] = React.useState("")
  const [peek, setPeek] = React.useState<string | null>(null)
  /** The class whose fields the calendar's Edit asked to open. */
  const [opened, setOpened] = React.useState<{ classNumber: string; at: number } | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [deleteError, setDeleteError] = React.useState<ApiError | null>(null)
  const [check, setCheck] = React.useState<ScheduleCheck | null>(null)
  const [checking, setChecking] = React.useState(false)

  const dirty = JSON.stringify(toSave(draft)) !== JSON.stringify(toSave(schedule))
  React.useEffect(() => onDirty(dirty), [dirty, onDirty])

  function change(next: Partial<SavedSchedule>, message?: string) {
    setDraft((d) => ({ ...d, ...next }))
    if (save.kind === "saved") setSave({ kind: "idle" })
    if (form.status === "error") setForm(initialFormState)
    if (message) setAnnounce(message)
  }

  const setSection = (i: number, meetings: MeetingEntry[]) =>
    change({ sections: draft.sections.map((s, j) => (j === i ? { ...s, meetings } : s)) })

  function add(section: SavedSection) {
    change({ sections: [...draft.sections, section] }, `Added ${formatCourseCode(section.courseCode)} class ${section.classNumber}. Not saved yet.`)
  }

  function remove(i: number) {
    const s = draft.sections[i]
    change({ sections: draft.sections.filter((_, j) => j !== i) }, `Removed ${formatCourseCode(s.courseCode)}. Not saved yet.`)
  }

  async function submit() {
    const body = toSave(draft)
    const errors = validateScheduleSave(body)
    if (hasErrors(errors)) return setForm(errorState(errors, "Fix these before saving."))
    setPending(true)
    const result = await api.saveSchedule(schedule.id, body)
    setPending(false)
    if (result.ok) {
      setDraft(result.data)
      setSave({ kind: "saved" })
      setAnnounce("Schedule saved.")
      return onSaved(result.data)
    }
    if (result.error.code === "STALE_WRITE") return setSave({ kind: "stale", error: result.error })
    setSave({ kind: "failed", error: result.error })
    if (result.error.code === "VALIDATION_ERROR") setForm(toFormState(result.error))
  }

  const labels: Record<string, string> = { name: "Schedule name" }
  draft.sections.forEach((s, i) =>
    s.meetings.forEach((m, j) => {
      for (const [f, l] of [["kind", "type"], ["day", "day"], ["examDate", "date"], ["start", "start"], ["end", "end"], ["location", "room"]])
        labels[`sections.${i}.meetings.${j}.${f}`] = `${formatCourseCode(s.courseCode)} ${KIND_LABEL[m.kind].toLowerCase()} ${j + 1} ${l}`
    })
  )
  draft.blocks.forEach((b, i) => {
    for (const [f, l] of [["label", "label"], ["day", "day"], ["start", "start"], ["end", "end"]]) labels[`blocks.${i}.${f}`] = `Blocked time ${i + 1} ${l}`
  })

  const meetings = withColors(weeklyMeetings(draft), colors)
  /* Only while the check is of what's on screen: an edit or a newer save clears the marks. */
  const marks = checkMarks(meetings, check?.version === schedule.version && !dirty ? check : null, draft.blocks)
  const peeked = draft.sections.find((s) => s.classNumber === peek)
  const select = (m: ScheduleMeeting) => setPeek(m.classNumber ?? null)
  const exams = draft.sections.flatMap((s) => s.meetings.filter((m) => m.kind === "exam").map((m) => ({ s, m })))
  const credits = draft.sections.reduce((t, s) => ({ min: t.min + (s.credits?.min ?? 0), max: t.max + (s.credits?.max ?? 0) }), { min: 0, max: 0 })

  return (
    <section className="flex flex-col gap-5" aria-labelledby="editor-heading">
      <h2 id="editor-heading" className="sr-only">
        Edit {schedule.name}
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <FormField id="name" label="Schedule name" error={fieldError(form, "name")} className="min-w-0 flex-1 basis-full sm:basis-0 sm:max-w-sm">
          {(p) => <Input {...p} maxLength={60} value={draft.name} onChange={(e) => change({ name: e.target.value })} />}
        </FormField>
        {schedule.isPrimary ? (
          <p className="flex h-10 items-center gap-1.5 text-sm font-medium">
            <StarIcon aria-hidden="true" className="size-4 fill-current text-brand-orange" />
            Primary
          </p>
        ) : (
          <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={onMakePrimary}>
            <StarIcon aria-hidden="true" />
            Make primary
          </Button>
        )}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button type="button" variant="outline" className="h-10" disabled={busy || dirty} onClick={onDuplicate}>
            <CopyIcon aria-hidden="true" />
            Duplicate
          </Button>
          <Dialog
            open={deleting}
            onOpenChange={(open) => {
              setDeleting(open)
              setDeleteError(null)
            }}
          >
            <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={() => setDeleting(true)}>
              <Trash2Icon aria-hidden="true" />
              Delete
            </Button>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete “{schedule.name}”?</DialogTitle>
                <DialogDescription>
                  Its classes, meeting times and blocked times are removed. Your other schedules stay.
                  {schedule.isPrimary ? " Another schedule in this term becomes primary." : ""}
                </DialogDescription>
              </DialogHeader>
              {deleteError && <ErrorPanel {...toErrorPanel(deleteError)} />}
              <DialogFooter>
                <DialogClose render={<Button variant="outline" disabled={busy} />}>Cancel</DialogClose>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={async () => {
                    const error = await onDelete()
                    if (error) setDeleteError(error)
                  }}
                >
                  {busy ? "Deleting…" : "Delete schedule"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {save.kind === "stale" && (
        <Alert variant="destructive">
          <AlertTitle>{toErrorPanel(save.error).title}</AlertTitle>
          <AlertDescription>
            <p>This schedule changed somewhere else since you opened it. Your edits are still here, but saving them would overwrite those changes.</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onReload}>
              Discard my edits and load the latest
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {save.kind === "failed" && save.error.code !== "VALIDATION_ERROR" && (
        <div className="flex flex-col gap-1">
          <ErrorPanel {...toErrorPanel(save.error)} />
          <p className="text-sm text-muted-foreground">Nothing was saved. Your edits are still here.</p>
        </div>
      )}
      <FormErrorSummary state={form} labels={labels} />

      <section aria-labelledby="classes-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="classes-heading" className="text-base font-semibold">
            Classes
          </h3>
          <p className="text-sm text-muted-foreground">
            {draft.sections.length} {draft.sections.length === 1 ? "class" : "classes"} · {formatCredits(credits)}
          </p>
        </div>
        {draft.sections.length === 0 ? (
          <EmptyState
            title="No classes yet"
            description={planned.length ? "Pick a course from your plan below, or search for one, then choose a section." : "Search for a course below and pick a section."}
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {draft.sections.map((s, i) => (
              <li key={s.classNumber}>
                <SectionEditor
                  section={s}
                  index={i}
                  termCode={term.code}
                  form={form}
                  openedAt={opened?.classNumber === s.classNumber ? opened.at : 0}
                  onChange={(m) => setSection(i, m)}
                  onRemove={() => remove(i)}
                  color={colors[s.courseCode] ?? null}
                  onColors={onColors}
                />
              </li>
            ))}
          </ul>
        )}
        {draft.sections.length < MAX_SECTIONS ? (
          <AddClass term={term} taken={draft.sections.map((s) => s.classNumber)} planned={planned} details={details} inSchedule={draft.sections.map((s) => s.courseCode.toUpperCase())} onAdd={add} onDetails={onDetails} />
        ) : (
          <p className="text-sm text-muted-foreground">A schedule can have up to {MAX_SECTIONS} classes.</p>
        )}
      </section>

      <BlockedTimes blocks={draft.blocks} form={form} onChange={(blocks) => change({ blocks })} />

      <section aria-labelledby="preview-heading" className="flex flex-col gap-3">
        <div>
          <h3 id="preview-heading" className="text-base font-semibold">
            Your week
          </h3>
          <p className="text-sm text-muted-foreground">
            The registration check below marks problems on your classes.
          </p>
        </div>
        <OnlineTiles meetings={unscheduled(meetings)} onSelect={select} marks={marks} />
        {meetings.some((m) => m.time) ? (
          <>
            <div className="lg:hidden">
              <AgendaList days={WEEK} meetings={meetings} onSelect={select} marks={marks} />
            </div>
            <WeekGrid days={WEEK} meetings={meetings} onSelect={select} marks={marks} className="hidden lg:block" />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Add meeting times to see your week.</p>
        )}
        {draft.blocks.length > 0 && (
          <p className="text-sm">
            <span className="font-medium">Blocked: </span>
            {draft.blocks.map((b) => `${b.label || "Blocked"}, ${dayName(b.day)} ${b.start && b.end ? formatTimeRange(b.start, b.end) : ""}`).join("; ")}
          </p>
        )}
        {exams.length > 0 && (
          <p className="text-sm">
            <span className="font-medium">Exams: </span>
            {exams.map(({ s, m }) => `${formatCourseCode(s.courseCode)} ${m.examDate ?? "date not set"}${m.start && m.end ? ` ${formatTimeRange(m.start, m.end)}` : ""}`).join("; ")}
          </p>
        )}
      </section>

      <RegistrationCheck
        scheduleId={schedule.id}
        version={schedule.version}
        dirty={dirty}
        on={checking}
        onToggle={(on) => {
          setChecking(on)
          if (!on) setCheck(null)
        }}
        result={check}
        onResult={setCheck}
      />

      {peeked && (
        <ClassDetailsDialog
          courseCode={peeked.courseCode}
          title={peeked.title}
          term={term}
          detail={peeked}
          onClose={() => setPeek(null)}
          onEdit={() => {
            setPeek(null)
            setOpened((o) => ({ classNumber: peeked.classNumber, at: (o?.at ?? 0) + 1 }))
          }}
        />
      )}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 lg:bottom-0 -mx-1 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
        <p className="mr-auto text-sm text-muted-foreground" role="status">
          {save.kind === "saved" && !dirty ? "Saved." : dirty ? "Unsaved changes" : "No changes"}
        </p>
        <Button type="button" variant="outline" className="h-10" disabled={!dirty || pending} onClick={() => { setDraft(schedule); setForm(initialFormState); setSave({ kind: "idle" }); setAnnounce("Changes discarded.") }}>
          Discard changes
        </Button>
        <Button type="button" className="h-10" disabled={!dirty || pending} onClick={submit}>
          {pending ? "Saving…" : "Save schedule"}
        </Button>
      </div>
    </section>
  )
}
