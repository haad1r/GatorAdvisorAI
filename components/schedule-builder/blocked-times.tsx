"use client"

import { PlusIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { FormField } from "@/components/forms/form-field"
import type { BlockedTime, Weekday } from "@/lib/api/types"
import { fieldError, type FormState } from "@/lib/forms"
import { dayName } from "@/lib/schedule"
import { DAYS, MAX_BLOCKS } from "@/lib/schedules"

/** Times the student keeps free. Listed for reference; nothing checks classes against them yet. */
export function BlockedTimes({ blocks, form, onChange }: { blocks: BlockedTime[]; form: FormState; onChange: (blocks: BlockedTime[]) => void }) {
  const update = (i: number, patch: Partial<BlockedTime>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)))
  return (
    <section aria-labelledby="blocked-heading" className="flex flex-col gap-3">
      <div>
        <h3 id="blocked-heading" className="text-base font-semibold">
          Blocked times
        </h3>
        <p className="text-sm text-muted-foreground">Work, practice or anything else you keep free. They&apos;re saved with this schedule.</p>
      </div>
      {blocks.length > 0 && (
        <ul className="flex flex-col gap-3">
          {blocks.map((b, i) => {
            const key = (f: string) => `blocks.${i}.${f}`
            const err = (f: string) => fieldError(form, key(f))
            return (
              <li key={i} className="grid grid-cols-2 items-start gap-3 rounded-xl border border-dashed border-border p-3 sm:grid-cols-[minmax(8rem,1fr)_9rem_7rem_7rem_auto]">
                <FormField id={key("label")} label="What" error={err("label")} className="col-span-2 sm:col-span-1">
                  {(p) => <Input {...p} placeholder="e.g. Work" maxLength={40} value={b.label} onChange={(e) => update(i, { label: e.target.value })} />}
                </FormField>
                <FormField id={key("day")} label="Day" error={err("day")}>
                  {(p) => (
                    <NativeSelect {...p} value={b.day} onChange={(e) => update(i, { day: e.target.value as Weekday })}>
                      {DAYS.map((d) => (
                        <option key={d} value={d}>
                          {dayName(d)}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </FormField>
                <FormField id={key("start")} label="From" error={err("start")}>
                  {(p) => <Input {...p} type="time" value={b.start} onChange={(e) => update(i, { start: e.target.value })} />}
                </FormField>
                <FormField id={key("end")} label="Until" error={err("end")}>
                  {(p) => <Input {...p} type="time" value={b.end} onChange={(e) => update(i, { end: e.target.value })} />}
                </FormField>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-10 self-end"
                  aria-label={`Remove blocked time ${i + 1}${b.label ? ` (${b.label})` : ""}`}
                  onClick={() => onChange(blocks.filter((_, j) => j !== i))}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {blocks.length < MAX_BLOCKS && (
        <Button variant="outline" className="h-10 self-start" onClick={() => onChange([...blocks, { label: "", day: "MON", start: "", end: "" }])}>
          <PlusIcon aria-hidden="true" />
          Add blocked time
        </Button>
      )}
    </section>
  )
}
