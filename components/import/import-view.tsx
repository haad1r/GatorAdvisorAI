"use client"

import * as React from "react"
import { FileTextIcon, PlusIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { EmptyState } from "@/components/feedback/empty-state"
import { ErrorPanel } from "@/components/feedback/error-panel"
import { LoadFailed } from "@/components/feedback/load-failed"
import { LoadingBlock } from "@/components/feedback/loading-block"
import { FormErrorSummary } from "@/components/forms/form-error-summary"
import { FormField } from "@/components/forms/form-field"
import { SubmitButton } from "@/components/forms/submit-button"
import { toErrorPanel, toFormState } from "@/lib/api/errors"
import type { ApiError, Coursework, CourseworkRow, ElectiveCreditRow, ImportDocument, ImportPreview } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { useLeaveGuard } from "@/lib/use-leave-guard"
import { useLoad } from "@/lib/api/use-load"
import { errorState, fieldError, hasErrors, initialFormState, type FormState } from "@/lib/forms"
import { COURSE_CODE, GRADES, NOT_LISTED, confirmAll, hasSchool, isUpcomingTerm, mergeImport, withSchool, normalizeCourseCode, reviewCount, validateCoursework, type MergeSummary } from "@/lib/coursework"
import { formatCourseCode } from "@/lib/format"
import { todayInGainesville } from "@/lib/schedule"
import { MAX_BYTES, TOO_BIG } from "@/lib/pdf-limit"

export const IMPORT_COPY = {
  uploadTitle: "Import your degree audit or transcript",
  uploadBody:
    "Upload the PDF and we'll read your courses into the list below for you to check. Nothing is saved until you press Save, and the file isn't kept.",
  merge: "Importing adds the courses we find. Courses already listed stay as you have them, except that a final grade replaces “in progress”.",
  manualFallback: "Scanned or unsupported file? Add your courses by hand with “Add course” below.",
}

const DOCUMENTS: { value: ImportDocument; label: string; hint: string }[] = [
  { value: "degree_audit", label: "Degree audit", hint: "From ONE.UF, saved as a PDF. Includes transfer credit." },
  { value: "transcript", label: "Transcript", hint: "From FloridaShines. Lists UF courses, but not transfer or exam credit." },
]

const FIELDS = ["courseCode", "source", "institution", "term", "grade", "credits"] as const
type Field = (typeof FIELDS)[number]

const FIELD_LABEL: Record<Field, string> = {
  courseCode: "Course",
  source: "Taken at",
  institution: "School",
  term: "Term",
  grade: "Grade",
  credits: "Credits",
}

const key = (i: number, field: string) => `rows.${i}.${field}`

const SOURCE_LABEL: Record<CourseworkRow["source"], string> = {
  uf: "UF",
  transfer: "Another school (transfer)",
  dual_enrollment: "Dual enrollment",
}

const ELECTIVE_SOURCE_LABEL: Record<ElectiveCreditRow["source"], string> = {
  transfer: "Transfer",
  dual_enrollment: "Dual enrollment",
  exam: "Exam",
}

const CREDIT_CHOICES = Array.from({ length: 13 }, (_, n) => n)

/** Rows that need review first, otherwise the saved order (#19 step 6). */
function reviewFirst<T extends { reviewStatus: string }>(rows: T[]) {
  return [...rows].sort((a, b) => Number(b.reviewStatus === "needs-review") - Number(a.reviewStatus === "needs-review"))
}

function sorted(c: Coursework): Coursework {
  return { ...c, rows: reviewFirst(c.rows), examCredits: reviewFirst(c.examCredits), electiveCredits: reviewFirst(c.electiveCredits) }
}

/* Import (#19, part B): review, edit, and save the courses you've taken. */
export function ImportView() {
  const api = useApi()
  const fetcher = React.useCallback(() => api.getCoursework(), [api])
  const { state, retry } = useLoad(fetcher)

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      {state.kind === "loading" && <LoadingBlock />}
      {state.kind === "error" && <LoadFailed error={state.error} onRetry={retry} />}
      {state.kind === "ok" && <CourseEditor key={state.data.version} saved={state.data} onReload={retry} />}
    </div>
  )
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function UploadSection({ onImported }: { onImported: (preview: ImportPreview) => MergeSummary }) {
  const api = useApi()
  const [kind, setKind] = React.useState<ImportDocument>("degree_audit")
  const [file, setFile] = React.useState<File | null>(null)
  const [pending, setPending] = React.useState(false)
  const [error, setError] = React.useState<ApiError | null>(null)
  const [result, setResult] = React.useState<{ summary: MergeSummary; warnings: string[] } | null>(null)
  const fileError = error?.fieldErrors?.file?.[0]
  const inputRef = React.useRef<HTMLInputElement>(null)

  function pick(next: File | null) {
    setFile(next)
    setError(null)
    // Clearing the input lets the same file be picked again after Remove.
    if (!next && inputRef.current) inputRef.current.value = ""
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault()
    setResult(null)
    if (!file) return setError({ code: "VALIDATION_ERROR", message: "Choose a PDF to upload.", fieldErrors: { file: ["Choose a PDF to upload."] } })
    // Checked here too: the host refuses a much bigger request before the app can explain.
    if (file.size > MAX_BYTES) return setError({ code: "VALIDATION_ERROR", message: TOO_BIG, fieldErrors: { file: [TOO_BIG] } })
    setError(null)
    setPending(true)
    const response = await api.parseImport(file, kind)
    setPending(false)
    if (!response.ok) return setError(response.error)
    setResult({ summary: onImported(response.data), warnings: response.data.warnings })
    pick(null)
  }

  return (
    <section aria-labelledby="import-upload" className="flex flex-col gap-3 rounded-xl bg-muted px-5 py-5 lg:px-6">
      <h2 id="import-upload" className="text-lg font-semibold tracking-tight">
        {IMPORT_COPY.uploadTitle}
      </h2>
      <p className="max-w-[65ch] text-[15px]">{IMPORT_COPY.uploadBody}</p>
      <p className="max-w-[65ch] text-sm text-muted-foreground">{IMPORT_COPY.merge}</p>
      <form noValidate onSubmit={upload} className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Which document is it?</legend>
          {DOCUMENTS.map((d) => (
            <label key={d.value} className="flex min-h-10 items-center gap-2 text-sm">
              <input type="radio" name="document" className="size-4 accent-primary" checked={kind === d.value} onChange={() => setKind(d.value)} />
              <span>
                {d.label}
                <span className="block text-xs text-muted-foreground">{d.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <FormField id="import-file" label="PDF file" description="Up to 4 MB" error={fileError}>
          {(p) => (
            /* The browser's own "Choose File" control stays hidden; these buttons open it. */
            <div className="flex flex-wrap items-center gap-2">
              <input
                {...p}
                ref={inputRef}
                type="file"
                tabIndex={-1}
                className="sr-only"
                accept="application/pdf,.pdf"
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
              {file ? (
                <>
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <FileTextIcon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate font-medium">{file.name}</span>
                    <span className="shrink-0 text-muted-foreground">{formatSize(file.size)}</span>
                  </span>
                  <Button type="button" variant="outline" className="h-10" aria-describedby={p["aria-describedby"]} onClick={() => inputRef.current?.click()}>
                    Change file
                  </Button>
                  <Button type="button" variant="ghost" className="h-10" onClick={() => pick(null)}>
                    Remove<span className="sr-only"> {file.name}</span>
                  </Button>
                </>
              ) : (
                <Button type="button" variant="outline" className="h-10" aria-describedby={p["aria-describedby"]} onClick={() => inputRef.current?.click()}>
                  Choose PDF
                </Button>
              )}
            </div>
          )}
        </FormField>
        <SubmitButton pending={pending} pendingLabel="Reading…" className="h-10 self-start px-4">
          <UploadIcon aria-hidden="true" />
          Read courses
        </SubmitButton>
      </form>
      {error && !fileError && <ErrorPanel {...toErrorPanel(error)} />}
      {fileError && (
        <p role="alert" className="sr-only">
          {fileError}
        </p>
      )}
      <div role="status">
        {result && (
          <Alert>
            <AlertTitle>
              {result.summary.added} added, {result.summary.updated} updated, {result.summary.skipped} already listed
              {result.summary.missing > 0 && `, ${result.summary.missing} in progress but not on this document`}. Check them, then save.
            </AlertTitle>
            <AlertDescription>
              <ul className="list-disc pl-5">
                {result.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
      </div>
      <p className="text-sm">{IMPORT_COPY.manualFallback}</p>
    </section>
  )
}

type SaveState =
  | { kind: "idle" }
  | { kind: "saved" }
  | { kind: "stale"; error: ApiError }
  | { kind: "failed"; error: ApiError }

function CourseEditor({ saved, onReload }: { saved: Coursework; onReload: () => void }) {
  const api = useApi()
  const [draft, setDraft] = React.useState(() => sorted(saved))
  const [baseline, setBaseline] = React.useState(() => sorted(saved))
  const [form, setForm] = React.useState<FormState>(initialFormState)
  const [save, setSave] = React.useState<SaveState>({ kind: "idle" })
  const [pending, setPending] = React.useState(false)
  const [confirming, setConfirming] = React.useState(false)
  const [announce, setAnnounce] = React.useState("")
  const [filled, setFilled] = React.useState<{ school: string; count: number } | null>(null)
  const addRef = React.useRef<HTMLButtonElement>(null)
  const [lastSchool, setLastSchool] = React.useState<string | null>(null)

  const { rows } = draft
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline)
  useLeaveGuard(dirty)
  const changes = summarize(baseline, draft)
  const toReview = reviewCount(draft)

  function touch() {
    if (save.kind === "saved") setSave({ kind: "idle" })
  }

  function clearErrors(keys: string[]) {
    setForm((f) => {
      if (!f.fieldErrors) return f
      const next = { ...f.fieldErrors }
      for (const k of keys) delete next[k]
      return { ...f, fieldErrors: next }
    })
  }

  function update(i: number, patch: Partial<CourseworkRow>) {
    setDraft((d) => ({ ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))
    clearErrors(Object.keys(patch).map((f) => key(i, f)))
    touch()
  }

  /** Degree audits don't name the school, so the first one typed fills every other non-UF course still missing one. */
  function fillSchool(i: number) {
    const school = rows[i].institution?.trim()
    if (!school || school === NOT_LISTED) return
    setLastSchool(school)
    const blanks = rows.flatMap((r, j) => (j !== i && r.source !== "uf" && !hasSchool(r) ? [j] : []))
    setDraft((d) => ({ ...d, rows: d.rows.map((r, j) => (j === i ? withSchool(r, r.institution ?? school) : blanks.includes(j) ? withSchool(r, school) : r)) }))
    if (!blanks.length) return
    clearErrors(blanks.map((j) => key(j, "institution")))
    setFilled({ school, count: blanks.length })
    setAnnounce(`Filled in ${school} for ${blanks.length} other ${blanks.length === 1 ? "course" : "courses"}. Change any that came from a different school.`)
    touch()
  }

  const knownSchool = lastSchool ?? rows.find((r) => r.source !== "uf" && hasSchool(r))?.institution?.trim() ?? null

  function blurCode(i: number) {
    const code = normalizeCourseCode(rows[i].courseCode)
    if (code !== rows[i].courseCode) update(i, { courseCode: code })
    setForm((f) => ({
      ...f,
      fieldErrors: {
        ...f.fieldErrors,
        // An empty code keeps whatever error "Review and save" set; blurring must not clear it.
        [key(i, "courseCode")]: !code
          ? f.fieldErrors?.[key(i, "courseCode")]
          : !COURSE_CODE.test(code)
            ? ["Use a course code like COP3502C."]
            : undefined,
      },
    }))
  }

  function add() {
    const row: CourseworkRow = {
      id: `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      courseCode: "",
      grade: null,
      credits: 3,
      term: null,
      source: "uf",
      institution: null,
      status: "completed",
      reviewStatus: "confirmed",
      enteredVia: "manual",
      originalLabel: null,
    }
    setDraft((d) => ({ ...d, rows: [...d.rows, row] }))
    setForm(initialFormState)
    touch()
    requestAnimationFrame(() => document.getElementById(key(rows.length, "courseCode"))?.focus())
  }

  function remove(i: number) {
    const code = rows[i].courseCode || "the new course"
    setDraft((d) => ({ ...d, rows: d.rows.filter((_, j) => j !== i) }))
    setForm(initialFormState)
    setAnnounce(`Removed ${formatCourseCode(code)}. Not saved yet.`)
    touch()
    requestAnimationFrame(() => addRef.current?.focus())
  }

  function updateCredit<K extends "examCredits" | "electiveCredits">(list: K, i: number, patch: Partial<Coursework[K][number]>) {
    setDraft((d) => ({ ...d, [list]: d[list].map((r, j) => (j === i ? { ...r, ...patch } : r)) }))
    touch()
  }

  function removeCredit(list: "examCredits" | "electiveCredits", i: number, name: string) {
    setDraft((d) => ({ ...d, [list]: d[list].filter((_, j) => j !== i) }))
    setForm(initialFormState)
    setAnnounce(`Removed ${name}. Not saved yet.`)
    touch()
    requestAnimationFrame(() => addRef.current?.focus())
  }

  function setFact(fact: keyof Coursework["facts"], value: boolean | null) {
    setDraft((d) => ({ ...d, facts: { ...d.facts, [fact]: value } }))
    touch()
  }

  function imported(preview: ImportPreview) {
    const newId = () => `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const { coursework, summary } = mergeImport(draft, preview, newId)
    setDraft(sorted(coursework))
    setForm(initialFormState)
    touch()
    return summary
  }

  function review() {
    const errors = validateCoursework(draft)
    if (hasErrors(errors)) return setForm(errorState(errors, "Fix these before saving."))
    setForm(initialFormState)
    setConfirming(true)
  }

  async function confirmSave(e: React.FormEvent) {
    e.preventDefault()
    setPending(true)
    const result = await api.saveCoursework(draft)
    setPending(false)
    setConfirming(false)
    if (result.ok) {
      const next = sorted(result.data)
      setDraft(next)
      setBaseline(next)
      setSave({ kind: "saved" })
      setAnnounce("Courses saved.")
      return
    }
    // Every failure keeps the edits on screen (#19 step 8).
    if (result.error.code === "STALE_WRITE") setSave({ kind: "stale", error: result.error })
    else {
      setSave({ kind: "failed", error: result.error })
      if (result.error.code === "VALIDATION_ERROR") setForm(toFormState(result.error))
    }
  }

  const labels = Object.fromEntries(
    rows.flatMap((r, i) => FIELDS.map((f) => [key(i, f), `Row ${i + 1} (${r.courseCode || "new course"}) ${FIELD_LABEL[f].toLowerCase()}`]))
  )

  return (
    <>
    <UploadSection onImported={imported} />
    <section aria-labelledby="import-courses" className="flex flex-col gap-4">
      {/* Pinned under the top bar (h-16; it scrolls away at lg+) so saving is always in reach on a long list. */}
      <div className="sticky top-16 z-30 -mx-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-background/95 px-2 py-3 backdrop-blur lg:top-0">
        <div className="flex min-w-0 flex-col">
          <h2 id="import-courses" className="text-lg font-semibold tracking-tight">
            Courses you&apos;ve taken
          </h2>
          <p className="text-sm text-muted-foreground">
            {rows.length} {rows.length === 1 ? "course" : "courses"}
            {toReview > 0 ? ` · ${toReview} to review` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm" aria-live="polite">
            {save.kind === "saved" && !dirty ? "Saved." : dirty ? "Unsaved changes. Press Review and save to keep them." : ""}
          </p>
          {toReview > 1 && (
            <Button
              variant="outline"
              className="h-10 px-4"
              onClick={() => {
                setDraft((d) => confirmAll(d))
                setAnnounce(`Marked ${toReview} as correct. Not saved yet.`)
                touch()
              }}
            >
              Mark all {toReview} as correct
            </Button>
          )}
          <Button onClick={review} disabled={!dirty || pending} className="h-10 px-5">
            Review and save
          </Button>
        </div>
      </div>

      {save.kind === "stale" && (
        <Alert variant="destructive">
          <AlertTitle>{toErrorPanel(save.error).title}</AlertTitle>
          <AlertDescription>
            <p>Your courses changed somewhere else since you opened this page. Your edits are still here, but saving them would overwrite those changes.</p>
            <Button variant="outline" size="sm" className="mt-2" onClick={onReload}>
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
      {filled && (
        <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          Filled in <span className="font-medium">{filled.school}</span> as the school for {filled.count} other{" "}
          {filled.count === 1 ? "course" : "courses"} that had none. Change any that came from a different school.
        </p>
      )}

      {rows.length === 0 ? (
        <EmptyState title="No courses yet" description="Import your degree audit or transcript, or add courses by hand." />
      ) : (
        <ul className="flex flex-col gap-1">
          {rows.map((r, i) => (
            <li key={r.id}>
              <RowEditor
                row={r}
                index={i}
                form={form}
                knownSchool={knownSchool}
                onChange={(p) => update(i, p)}
                onBlurCode={() => blurCode(i)}
                onBlurSchool={() => fillSchool(i)}
                onRemove={() => remove(i)}
              />
            </li>
          ))}
        </ul>
      )}

      {draft.examCredits.length > 0 && (
        <CreditList title="Exam credit (AP, IB, AICE, CLEP)" headingId="import-exam">
          {draft.examCredits.map((e, i) => {
            const name = e.originalLabel ?? e.awardId
            return (
              <CreditItem
                key={e.id}
                name={name}
                detail={`Score ${e.score} · ${e.credits} credits${e.courseCodes.length ? ` · counts as ${e.courseCodes.map(formatCourseCode).join(", ")}` : ""}`}
                review={e.reviewStatus === "needs-review"}
                onConfirm={() => updateCredit("examCredits", i, { reviewStatus: "confirmed" })}
                onRemove={() => removeCredit("examCredits", i, name)}
              />
            )
          })}
        </CreditList>
      )}

      {draft.electiveCredits.length > 0 && (
        <CreditList title="Elective credit with no UF equivalent" headingId="import-elective" description="These count toward your total credits only.">
          {draft.electiveCredits.map((e, i) => (
            <CreditItem
              key={e.id}
              name={e.label}
              detail={`${e.credits} credits · ${ELECTIVE_SOURCE_LABEL[e.source]}${e.institution ? ` · ${e.institution}` : ""}`}
              review={e.reviewStatus === "needs-review"}
              onConfirm={() => updateCredit("electiveCredits", i, { reviewStatus: "confirmed" })}
              onRemove={() => removeCredit("electiveCredits", i, e.label)}
            />
          ))}
        </CreditList>
      )}

      <Facts facts={draft.facts} onChange={setFact} />

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>

      <div className="pt-2">
        <Button ref={addRef} variant="outline" onClick={add} className="h-10 px-4">
          <PlusIcon aria-hidden="true" />
          Add course
        </Button>
      </div>

      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        <DialogContent>
          <form onSubmit={confirmSave} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Save your courses?</DialogTitle>
              <DialogDescription>Your degree audit and recommendations will update to match.</DialogDescription>
            </DialogHeader>
            <ul className="list-disc pl-5 text-sm">
              {changes.added > 0 && <li>{changes.added} added</li>}
              {changes.edited > 0 && <li>{changes.edited} changed</li>}
              {changes.removed > 0 && <li>{changes.removed} removed</li>}
              {changes.facts && <li>Your record details changed</li>}
            </ul>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" disabled={pending} />}>Keep editing</DialogClose>
              <SubmitButton pending={pending} pendingLabel="Saving…">
                Save courses
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
    </>
  )
}

function summarize(before: Coursework, after: Coursework) {
  const all = (c: Coursework) => [...c.rows, ...c.examCredits, ...c.electiveCredits]
  const old = new Map(all(before).map((r) => [r.id, JSON.stringify(r)]))
  const now = new Set(all(after).map((r) => r.id))
  return {
    added: all(after).filter((r) => !old.has(r.id)).length,
    edited: all(after).filter((r) => old.has(r.id) && old.get(r.id) !== JSON.stringify(r)).length,
    removed: all(before).filter((r) => !now.has(r.id)).length,
    facts: JSON.stringify(before.facts) !== JSON.stringify(after.facts),
  }
}

function ReviewTag({ review }: { review: boolean }) {
  return review ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-background px-2.5 py-0.5 text-xs font-semibold text-attention-foreground">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
      Needs review
    </span>
  ) : (
    <span className="text-xs text-muted-foreground">Confirmed</span>
  )
}

function RowEditor({
  row,
  index: i,
  form,
  knownSchool,
  onChange,
  onBlurCode,
  onBlurSchool,
  onRemove,
}: {
  row: CourseworkRow
  index: number
  form: FormState
  /** The school already entered on another course, offered when this one becomes non-UF. */
  knownSchool: string | null
  onChange: (patch: Partial<CourseworkRow>) => void
  onBlurCode: () => void
  onBlurSchool: () => void
  onRemove: () => void
}) {
  const review = row.reviewStatus === "needs-review"
  const inProgress = row.status === "in_progress"
  const upcoming = inProgress && !!row.term && isUpcomingTerm(row.term, todayInGainesville())
  const name = row.courseCode ? formatCourseCode(row.courseCode) : "new course"
  return (
    /* Rows that need review get a soft amber fill; confirmed rows are plain lines. */
    <fieldset className={review ? "rounded-xl bg-attention px-4 py-4" : "border-b border-border px-4 py-4"}>
      <legend className="sr-only">
        Row {i + 1}: {name}
        {review ? ", needs review" : ""}
      </legend>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <ReviewTag review={review} />
        <span className="text-xs text-muted-foreground">· {row.enteredVia === "import" ? "Imported" : "Added by hand"}</span>
        {row.originalLabel && <span className="text-xs text-muted-foreground">· listed as “{row.originalLabel}”</span>}
        <div className="ml-auto flex items-center gap-1">
          {review && (
            <Button variant="ghost" size="sm" onClick={() => onChange({ reviewStatus: "confirmed", reviewNotes: undefined })}>
              Mark as correct<span className="sr-only"> for {name}</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onRemove}>
            <Trash2Icon aria-hidden="true" />
            Remove<span className="sr-only"> {name}</span>
          </Button>
        </div>
      </div>
      {review && row.reviewNotes && row.reviewNotes.length > 0 && (
        <ul className="-mt-1 mb-3 list-disc pl-5 text-sm">
          {row.reviewNotes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <FormField id={key(i, "courseCode")} label={FIELD_LABEL.courseCode} error={fieldError(form, key(i, "courseCode"))} required>
          {(p) => (
            <Input {...p} className="font-mono" value={row.courseCode} placeholder="e.g. COP3502C" autoCapitalize="characters" onChange={(e) => onChange({ courseCode: e.target.value })} onBlur={onBlurCode} />
          )}
        </FormField>
        <FormField id={key(i, "source")} label={FIELD_LABEL.source} error={fieldError(form, key(i, "source"))} required>
          {(p) => (
            <NativeSelect
              {...p}
              value={row.source}
              onChange={(e) => {
                const source = e.target.value as CourseworkRow["source"]
                onChange({ source, institution: source === "uf" ? null : row.institution || knownSchool })
              }}>
              {(Object.keys(SOURCE_LABEL) as CourseworkRow["source"][]).map((s) => (
                <option key={s} value={s}>
                  {SOURCE_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        {row.source !== "uf" && (
          <FormField id={key(i, "institution")} label={FIELD_LABEL.institution} error={fieldError(form, key(i, "institution"))} required>
            {(p) => (
              /* "Not listed" is only a hint, so typing doesn't mean deleting it first; an empty field keeps it. */
              <Input
                {...p}
                value={row.institution === NOT_LISTED ? "" : (row.institution ?? "")}
                placeholder={row.institution === NOT_LISTED ? NOT_LISTED : "e.g. Santa Fe College"}
                onChange={(e) => onChange({ institution: e.target.value || (row.institution === NOT_LISTED || row.enteredVia === "import" ? NOT_LISTED : "") })}
                onBlur={onBlurSchool}
              />
            )}
          </FormField>
        )}
        <FormField
          id={key(i, "term")}
          label={FIELD_LABEL.term}
          description={row.source === "uf" ? undefined : "Optional for transfer credit"}
          error={fieldError(form, key(i, "term"))}
          required={row.source === "uf"}>
          {(p) => <Input {...p} value={row.term ?? ""} placeholder="e.g. Fall 2025" onChange={(e) => onChange({ term: e.target.value.trim() ? e.target.value : null })} />}
        </FormField>
        <FormField id={key(i, "grade")} label={FIELD_LABEL.grade} description={inProgress ? "No grade until the term ends" : undefined} error={fieldError(form, key(i, "grade"))}>
          {(p) => (
            <NativeSelect {...p} value={row.grade ?? ""} disabled={inProgress} onChange={(e) => onChange({ grade: e.target.value || null })}>
              <option value="">{inProgress ? "In progress" : "No grade shown"}</option>
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id={key(i, "credits")} label={FIELD_LABEL.credits} error={fieldError(form, key(i, "credits"))} required>
          {(p) => (
            <NativeSelect {...p} value={String(row.credits)} onChange={(e) => onChange({ credits: Number(e.target.value) })}>
              {(CREDIT_CHOICES.includes(row.credits) ? CREDIT_CHOICES : [...CREDIT_CHOICES, row.credits]).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </div>
      <label className="mt-3 flex min-h-10 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={inProgress}
          onChange={(e) => onChange(e.target.checked ? { status: "in_progress", grade: null } : { status: "completed" })}
        />
        {upcoming ? `Registered for ${row.term} (not finished yet)` : "I'm taking this now (in progress)"}
        <span className="sr-only">: {name}</span>
      </label>
      {upcoming && <p className="pl-6 text-sm text-muted-foreground">Counts toward your audit once {row.term} starts.</p>}
    </fieldset>
  )
}

function CreditList({ title, headingId, description, children }: { title: string; headingId: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-semibold">
        {title}
      </h3>
      {description && <p className="text-sm text-muted-foreground">{description}</p>}
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  )
}

function CreditItem({ name, detail, review, onConfirm, onRemove }: { name: string; detail: string; review: boolean; onConfirm: () => void; onRemove: () => void }) {
  return (
    <li className={review ? "flex flex-wrap items-center gap-2 rounded-xl bg-attention px-4 py-3" : "flex flex-wrap items-center gap-2 border-b border-border px-4 py-3"}>
      <div className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </div>
      <ReviewTag review={review} />
      <div className="ml-auto flex items-center gap-1">
        {review && (
          <Button variant="ghost" size="sm" onClick={onConfirm}>
            Mark as correct<span className="sr-only"> for {name}</span>
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onRemove}>
          <Trash2Icon aria-hidden="true" />
          Remove<span className="sr-only"> {name}</span>
        </Button>
      </div>
    </li>
  )
}

const FACT_CHOICES = [
  { value: "unknown", label: "Not sure" },
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
]

function Facts({ facts, onChange }: { facts: Coursework["facts"]; onChange: (fact: keyof Coursework["facts"], value: boolean | null) => void }) {
  const toValue = (v: boolean | null) => (v === null ? "unknown" : v ? "yes" : "no")
  const fromValue = (v: string) => (v === "unknown" ? null : v === "yes")
  return (
    <section aria-labelledby="import-facts" className="flex flex-col gap-3 rounded-xl bg-muted px-5 py-5 lg:px-6">
      <h3 id="import-facts" className="text-sm font-semibold">
        About your record
      </h3>
      <p className="text-sm text-muted-foreground">These change which requirements apply. &ldquo;Not sure&rdquo; is never treated as no.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="facts.hasFloridaAA" label="Florida Associate of Arts (AA) degree?" description="A Florida AA covers UF's general education.">
          {(p) => (
            <NativeSelect {...p} value={toValue(facts.hasFloridaAA)} onChange={(e) => onChange("hasFloridaAA", fromValue(e.target.value))}>
              {FACT_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="facts.languageProficiency" label="Foreign language requirement met?" description="For example, two years of one language in high school.">
          {(p) => (
            <NativeSelect {...p} value={toValue(facts.languageProficiency)} onChange={(e) => onChange("languageProficiency", fromValue(e.target.value))}>
              {FACT_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </div>
    </section>
  )
}
