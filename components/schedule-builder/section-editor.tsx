"use client"

import { PlusIcon, Trash2Icon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { FormField } from "@/components/forms/form-field"
import { DELIVERY_LABEL, formatCredits } from "@/components/courses/labels"
import { InstructorRating } from "@/components/ratings/instructor-rating"
import type { MeetingEntry, MeetingKind, SavedSection, Weekday } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { fieldError, type FormState } from "@/lib/forms"
import { KIND_LABEL, dayName } from "@/lib/schedule"
import { DAYS, MAX_MEETINGS, emptyMeeting } from "@/lib/schedules"
import { PeriodFill } from "./period-fill"

const KINDS: MeetingKind[] = ["lecture", "discussion", "lab", "exam"]

/** One class in the schedule and the meeting times the student entered for it. */
export function SectionEditor({
  section,
  index: i,
  termCode,
  form,
  onChange,
  onRemove,
}: {
  section: SavedSection
  index: number
  /** The schedule's term, e.g. "2271"; picks the class period chart. */
  termCode: string
  form: FormState
  onChange: (meetings: MeetingEntry[]) => void
  onRemove: () => void
}) {
  const code = formatCourseCode(section.courseCode)
  const update = (j: number, patch: Partial<MeetingEntry>) => onChange(section.meetings.map((m, k) => (k === j ? { ...m, ...patch } : m)))

  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <legend className="sr-only">
        {code} section {section.section}
      </legend>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {code} <span className="font-normal">{section.title}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            Section {section.section} · class #{section.classNumber}
            {section.credits ? ` · ${formatCredits(section.credits)}` : ""}
            {section.delivery ? ` · ${DELIVERY_LABEL[section.delivery]}` : ""}
          </p>
          {section.instructors.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Instructor not announced yet.</p>
          ) : (
            <div className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
              {section.instructors.map((t) => (
                <InstructorRating key={t.name} instructor={t} />
              ))}
            </div>
          )}
        </div>
        <Button variant="ghost" className="h-10" onClick={onRemove}>
          <Trash2Icon aria-hidden="true" />
          Remove<span className="sr-only"> {code}</span>
        </Button>
      </div>

      <PeriodFill id={`sections.${i}.periods`} code={code} termCode={termCode} meetings={section.meetings} onChange={onChange} />

      {section.meetings.length === 0 ? (
        <p className="text-sm text-muted-foreground">No meeting times yet. Add them from ONE.UF, or leave it empty while they&apos;re to be announced.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {section.meetings.map((m, j) => {
            const key = (f: string) => `sections.${i}.meetings.${j}.${f}`
            const err = (f: string) => fieldError(form, key(f))
            const exam = m.kind === "exam"
            const untimed = !exam && !m.day
            const label = `${KIND_LABEL[m.kind]} ${j + 1} of ${code}`
            return (
              <li key={j} className="grid grid-cols-2 items-start gap-3 border-t border-border pt-3 sm:grid-cols-3 lg:grid-cols-[8rem_9rem_7rem_7rem_minmax(8rem,1fr)_auto_auto]">
                <FormField id={key("kind")} label="Type" error={err("kind")}>
                  {(p) => (
                    <NativeSelect
                      {...p}
                      value={m.kind}
                      onChange={(e) => {
                        const kind = e.target.value as MeetingKind
                        update(j, kind === "exam" ? { kind, day: null } : { kind, examDate: null })
                      }}
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABEL[k]}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </FormField>
                {exam ? (
                  <FormField id={key("examDate")} label="Date" error={err("examDate")}>
                    {(p) => <Input {...p} type="date" value={m.examDate ?? ""} onChange={(e) => update(j, { examDate: e.target.value || null })} />}
                  </FormField>
                ) : (
                  <FormField id={key("day")} label="Day" error={err("day")}>
                    {(p) => (
                      <NativeSelect
                        {...p}
                        value={m.day ?? ""}
                        onChange={(e) => {
                          const day = (e.target.value || null) as Weekday | null
                          update(j, day ? { day } : { day, start: null, end: null })
                        }}
                      >
                        <option value="">No set time</option>
                        {DAYS.map((d) => (
                          <option key={d} value={d}>
                            {dayName(d)}
                          </option>
                        ))}
                      </NativeSelect>
                    )}
                  </FormField>
                )}
                <FormField id={key("start")} label="Starts" error={err("start")}>
                  {(p) => <Input {...p} type="time" disabled={untimed} value={m.start ?? ""} onChange={(e) => update(j, { start: e.target.value || null })} />}
                </FormField>
                <FormField id={key("end")} label="Ends" error={err("end")}>
                  {(p) => <Input {...p} type="time" disabled={untimed} value={m.end ?? ""} onChange={(e) => update(j, { end: e.target.value || null })} />}
                </FormField>
                <FormField id={key("location")} label="Room" error={err("location")}>
                  {(p) => <Input {...p} placeholder="e.g. CSE A101" value={m.location ?? ""} onChange={(e) => update(j, { location: e.target.value || null })} />}
                </FormField>
                <label className="flex h-10 items-center gap-2 self-end text-sm">
                  <input type="checkbox" className="size-5" checked={m.online} onChange={(e) => update(j, { online: e.target.checked })} />
                  Online
                </label>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-10 self-end"
                  aria-label={`Remove ${label}`}
                  onClick={() => onChange(section.meetings.filter((_, k) => k !== j))}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {fieldError(form, `sections.${i}.meetings`) && <p className="text-sm text-destructive">{fieldError(form, `sections.${i}.meetings`)}</p>}
      {section.meetings.length < MAX_MEETINGS && (
        <Button variant="outline" className="h-10 self-start" onClick={() => onChange([...section.meetings, emptyMeeting()])}>
          <PlusIcon aria-hidden="true" />
          Add meeting time<span className="sr-only"> for {code}</span>
        </Button>
      )}
    </fieldset>
  )
}
