"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { FormField } from "@/components/forms/form-field"
import type { MeetingEntry, MeetingKind, Weekday } from "@/lib/api/types"
import { KIND_LABEL, formatTime } from "@/lib/schedule"
import { DAY_LETTERS, PERIODS, addPeriodMeetings, periodTableFor } from "@/lib/uf-periods"

const KINDS: MeetingKind[] = ["lecture", "discussion", "lab"]

/**
 * Fills meeting times from UF's class periods: pick the days (M T W R F S) and
 * a period, or a run of periods like 4 to 5, and one meeting per day is added
 * with the chart's start and end. The rows stay editable, so a time that
 * isn't on the chart can still be typed by hand.
 */
export function PeriodFill({
  id,
  code,
  termCode,
  meetings,
  online: startOnline = false,
  onChange,
}: {
  id: string
  code: string
  termCode: string
  meetings: MeetingEntry[]
  /** The class is listed as online, so its times start out marked online. */
  online?: boolean
  onChange: (meetings: MeetingEntry[]) => void
}) {
  const table = periodTableFor(termCode)
  const [days, setDays] = React.useState<Weekday[]>([])
  const [kind, setKind] = React.useState<MeetingKind>("lecture")
  const [from, setFrom] = React.useState("")
  const [through, setThrough] = React.useState("")
  const [room, setRoom] = React.useState("")
  const [online, setOnline] = React.useState(startOnline)
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState("")
  const periods = PERIODS[table]
  const fromIndex = periods.findIndex((p) => p.period === from)
  // Each period with the time it starts, or for End the time it ends, as the chart gives them.
  const choice = (x: (typeof periods)[number]) => ({ value: x.period, label: `${x.period} · ${formatTime(x.start)}` })
  const ending = (x: (typeof periods)[number]) => ({ value: x.period, label: `${x.period} · ${formatTime(x.end)}` })
  const first = periods[fromIndex]

  function apply() {
    const r = addPeriodMeetings(meetings, { table, kind, days, from, through, location: room, online })
    if (!r.ok) {
      setDone("")
      return setError(r.error)
    }
    setError(null)
    const added = r.meetings.length - meetings.filter((m) => m.kind === "exam" || m.day || m.start || m.end || m.location || m.online).length
    setDone(added === 0 ? (room.trim() || online ? "Updated." : "Those meeting times are already listed.") : `Added ${added} meeting ${added === 1 ? "time" : "times"} to ${code}.`)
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
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[8rem_9rem_9rem_minmax(8rem,12rem)]">
        <FormField id={`${id}.kind`} label="Type" className="col-span-2 sm:col-span-1">
          {(p) => (
            <Select {...p} value={kind} onValueChange={(v) => setKind(v as MeetingKind)} options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
          )}
        </FormField>
        <FormField id={`${id}.from`} label="Period" className="col-span-2 sm:col-span-1">
          {(p) => (
            <Select
              {...p}
              aria-describedby={error ? errorId : undefined}
              value={from}
              onValueChange={(v) => {
                setFrom(v)
                if (through && periods.findIndex((x) => x.period === through) < periods.findIndex((x) => x.period === v)) setThrough("")
              }}
              options={[{ value: "", label: "Choose" }, ...periods.map(choice)]}
            />
          )}
        </FormField>
        <FormField id={`${id}.through`} label="End" className="col-span-2 sm:col-span-1">
          {(p) => (
            <Select
              {...p}
              value={through}
              onValueChange={setThrough}
              // The start period itself means a single period ("" keeps that as the default).
              options={[{ value: "", label: first ? ending(first).label : "Same as start" }, ...periods.slice(fromIndex + 1).map(ending)]}
            />
          )}
        </FormField>
        <FormField id={`${id}.room`} label="Room" className="col-span-2 sm:col-span-1">
          {(p) => <Input {...p} maxLength={60} placeholder="CSE E119" value={room} onChange={(e) => setRoom(e.target.value)} />}
        </FormField>
      </div>
      <div className="flex flex-wrap items-center gap-x-6">
        <fieldset className="grid w-full max-w-sm grid-cols-6 gap-x-2 sm:w-auto">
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
        <label className="flex h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={online} onChange={(e) => setOnline(e.target.checked)} />
          Online<span className="sr-only"> for these times</span>
        </label>
      </div>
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
