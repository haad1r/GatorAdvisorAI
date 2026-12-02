"use client"

import * as React from "react"
import { PlusIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { FormField } from "@/components/forms/form-field"
import { PeriodFill } from "@/components/schedule-builder/period-fill"
import type { MeetingEntry, MeetingKind, Weekday } from "@/lib/api/types"
import { fieldError, type FormState } from "@/lib/forms"
import { KIND_LABEL, dayName } from "@/lib/schedule"
import { DAYS, MAX_MEETINGS, emptyMeeting } from "@/lib/schedules"

const KINDS: MeetingKind[] = ["lecture", "discussion", "lab", "exam"]

/**
 * A class's meeting times: the period filler, a row per meeting and "Add".
 * Field ids are `${idPrefix}.meetings.0.start`, as the API's errors name them.
 */
export function MeetingFields({
  idPrefix: pre,
  code,
  termCode,
  meetings,
  form,
  online = false,
  onChange,
}: {
  idPrefix: string
  /** "COP 3502C", for button names. */
  code: string
  termCode: string
  meetings: MeetingEntry[]
  form: FormState
  /** A fully online class: no fields unless the student asks for them. */
  online?: boolean
  onChange: (meetings: MeetingEntry[]) => void
}) {
  const update = (j: number, patch: Partial<MeetingEntry>) => onChange(meetings.map((m, k) => (k === j ? { ...m, ...patch } : m)))
  const [asked, setAsked] = React.useState(false)
  if (online && meetings.length === 0 && !asked)
    return (
      <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
        Online, no set times.
        <Button type="button" variant="link" className="h-10 px-0" onClick={() => setAsked(true)}>
          Add times<span className="sr-only"> for {code}</span>
        </Button>
      </p>
    )
  return (
    <>
      <PeriodFill id={`${pre}.periods`} code={code} termCode={termCode} meetings={meetings} onChange={onChange} />

      {meetings.length === 0 ? (
        <p className="text-sm text-muted-foreground">No times yet.</p>
      ) : (
        <ul className="@container flex flex-col gap-3">
          {meetings.map((m, j) => {
            const key = (f: string) => `${pre}.meetings.${j}.${f}`
            const err = (f: string) => fieldError(form, key(f))
            const exam = m.kind === "exam"
            const untimed = !exam && !m.day
            const label = `${KIND_LABEL[m.kind]} ${j + 1} of ${code}`
            return (
              <li key={j} className="grid grid-cols-2 items-start gap-3 border-t border-border pt-3 @md:grid-cols-3 @2xl:grid-cols-4 @3xl:grid-cols-[7rem_8rem_6.5rem_6.5rem_minmax(6rem,1fr)_auto_auto] @3xl:gap-2">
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
                  onClick={() => onChange(meetings.filter((_, k) => k !== j))}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {fieldError(form, `${pre}.meetings`) && <p className="text-sm text-destructive">{fieldError(form, `${pre}.meetings`)}</p>}
      {meetings.length < MAX_MEETINGS && (
        <Button variant="outline" className="h-10 self-start" onClick={() => onChange([...meetings, emptyMeeting()])}>
          <PlusIcon aria-hidden="true" />
          Add meeting time<span className="sr-only"> for {code}</span>
        </Button>
      )}
    </>
  )
}
