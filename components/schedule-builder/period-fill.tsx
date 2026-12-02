"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { FormField } from "@/components/forms/form-field"
import type { MeetingEntry, MeetingKind, Weekday } from "@/lib/api/types"
import { KIND_LABEL } from "@/lib/schedule"
import { DAY_LETTERS, PERIODS, addPeriodMeetings, periodTableFor } from "@/lib/uf-periods"

const KINDS: MeetingKind[] = ["lecture", "discussion", "lab"]

/**
 * Fills meeting times from UF's class periods: pick the days (M T W R F S) and
 * a period, or a run of periods like 4 to 5, and one meeting per day is added
 * with the chart's start and end. The rows stay editable, so a time that
 * isn't on the chart can still be typed by hand.
 */
export function PeriodFill({ id, code, termCode, meetings, onChange }: { id: string; code: string; termCode: string; meetings: MeetingEntry[]; onChange: (meetings: MeetingEntry[]) => void }) {
  const table = periodTableFor(termCode)
  const [days, setDays] = React.useState<Weekday[]>([])
  const [kind, setKind] = React.useState<MeetingKind>("lecture")
  const [from, setFrom] = React.useState("")
  const [through, setThrough] = React.useState("")
  const [room, setRoom] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState("")
  const periods = PERIODS[table]
  const fromIndex = periods.findIndex((p) => p.period === from)

  function apply() {
    const r = addPeriodMeetings(meetings, { table, kind, days, from, through, location: room })
    if (!r.ok) {
      setDone("")
      return setError(r.error)
    }
    setError(null)
    const added = r.meetings.length - meetings.filter((m) => m.kind === "exam" || m.day || m.start || m.end || m.location || m.online).length
    setDone(added === 0 ? (room.trim() ? "Room updated." : "Those meeting times are already listed.") : `Added ${added} meeting ${added === 1 ? "time" : "times"} to ${code}.`)
    onChange(r.meetings)
  }

  const errorId = `${id}.error`
  return (
    <div role="group" aria-labelledby={`${id}.title`} className="flex flex-col gap-3 rounded-xl border border-dashed border-border p-3">
      <div>
        <p id={`${id}.title`} className="text-sm font-semibold">
          Add times by class period
        </p>
        <p className="text-sm text-muted-foreground">
          {table === "summer" ? "Summer periods, 75 minutes each." : "Fall and spring periods, 50 minutes each."}
        </p>
      </div>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[8rem_7rem_7rem_minmax(8rem,12rem)]">
        <FormField id={`${id}.kind`} label="Type" className="col-span-2 sm:col-span-1">
          {(p) => (
            <NativeSelect {...p} value={kind} onChange={(e) => setKind(e.target.value as MeetingKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id={`${id}.from`} label="Period">
          {(p) => (
            <NativeSelect
              {...p}
              aria-describedby={error ? errorId : undefined}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value)
                if (through && periods.findIndex((x) => x.period === through) < periods.findIndex((x) => x.period === e.target.value)) setThrough("")
              }}
            >
              <option value="">Choose</option>
              {periods.map((x) => (
                <option key={x.period} value={x.period}>
                  {x.period}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id={`${id}.through`} label="Through">
          {(p) => (
            <NativeSelect {...p} value={through} onChange={(e) => setThrough(e.target.value)}>
              <option value="">Same</option>
              {periods.slice(Math.max(fromIndex + 1, 0)).map((x) => (
                <option key={x.period} value={x.period}>
                  {x.period}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id={`${id}.room`} label="Room" className="col-span-2 sm:col-span-1">
          {(p) => <Input {...p} maxLength={60} placeholder="CSE E119" value={room} onChange={(e) => setRoom(e.target.value)} />}
        </FormField>
      </div>
      <fieldset className="grid max-w-sm grid-cols-6 gap-x-2">
        <legend className="sr-only">Days for {code}</legend>
        {DAY_LETTERS.map((d) => (
          <label key={d.day} className="flex h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={days.includes(d.day)}
              onChange={(e) => setDays(e.target.checked ? [...days, d.day] : days.filter((x) => x !== d.day))}
            />
            <span aria-hidden="true">{d.letter}</span>
            <span className="sr-only">{d.name}</span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="h-10" onClick={apply}>
          Add meeting times<span className="sr-only"> for {code}</span>
        </Button>
        {error && (
          <p id={errorId} role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <p role="status" className="text-sm text-muted-foreground">
          {done}
        </p>
      </div>
    </div>
  )
}
