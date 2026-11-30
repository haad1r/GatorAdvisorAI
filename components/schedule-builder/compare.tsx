"use client"

import * as React from "react"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { formatCredits } from "@/components/courses/labels"
import { SHOW_RMP } from "@/components/ratings/instructor-rating"
import type { Instructor, SavedSchedule } from "@/lib/api/types"
import { formatCourseCode } from "@/lib/format"
import { dayName, formatTime } from "@/lib/schedule"
import { scheduleFacts } from "@/lib/schedules"

/** Saved schedules side by side. Plain facts only; nothing here says which is better or checks conflicts. */
export function CompareSchedules({ schedules }: { schedules: SavedSchedule[] }) {
  const [ids, setIds] = React.useState<[string, string]>([schedules[0].id, schedules[1].id])
  const pair = ids.map((id, i) => schedules.find((s) => s.id === id) ?? schedules[i])
  const facts = pair.map(scheduleFacts)
  const codes = pair.map((s) => new Set(s.sections.map((x) => x.courseCode)))
  const only = (i: number) => [...codes[i]].filter((c) => !codes[1 - i].has(c)).map(formatCourseCode)
  const hours = (m: number) => `${Math.floor(m / 60)} h ${m % 60} min`
  const rated = (t: Instructor) =>
    !t.rating || t.rating.quality == null
      ? `${t.name} (no rating)`
      : `${t.name} ${t.rating.quality.toFixed(1)}/5 from ${t.rating.numRatings}${t.rating.numRatings < 5 ? ", too few to rely on" : ""}`
  const instructors = (i: number) =>
    pair[i].sections.map((s) => `${formatCourseCode(s.courseCode)}: ${s.instructors.length ? s.instructors.map(rated).join(", ") : "not announced"}`)

  const rows: [string, (i: number) => string][] = [
    ["Classes", (i) => String(facts[i].classes)],
    ["Credits", (i) => formatCredits(pair[i].credits)],
    ["Days with class", (i) => (facts[i].days.length ? facts[i].days.map((d) => dayName(d).slice(0, 3)).join(", ") : "None")],
    ["Earliest start", (i) => (facts[i].earliest ? formatTime(facts[i].earliest!) : "None")],
    ["Latest end", (i) => (facts[i].latest ? formatTime(facts[i].latest!) : "None")],
    ["Time in class each week", (i) => hours(facts[i].minutes)],
    ["Meetings with no set time", (i) => String(facts[i].untimed)],
    ["Blocked times", (i) => String(facts[i].blocks)],
    ["Classes only in this one", (i) => only(i).join(", ") || "None"],
  ]
  if (SHOW_RMP) rows.push(["Instructors (RateMyProfessors quality)", (i) => instructors(i).join("; ") || "None"])

  return (
    <section aria-labelledby="compare-heading" className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-4 lg:px-6 lg:py-5">
      <h2 id="compare-heading" className="text-base font-semibold lg:text-lg">
        Compare schedules
      </h2>
      <p className="text-sm text-muted-foreground">
        Saved versions only. Times are the ones you entered.
        {SHOW_RMP ? " Ratings come from RateMyProfessors and describe the professor, not this exact class." : ""}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Label htmlFor={`compare-${i}`}>{i === 0 ? "First schedule" : "Second schedule"}</Label>
            <NativeSelect
              id={`compare-${i}`}
              value={pair[i].id}
              onChange={(e) => setIds((cur) => (i === 0 ? [e.target.value, cur[1]] : [cur[0], e.target.value]))}
            >
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-left text-sm">
          <caption className="sr-only">
            {pair[0].name} compared with {pair[1].name}
          </caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-2 pr-3 font-medium text-muted-foreground">
                <span className="sr-only">Fact</span>
              </th>
              {pair.map((s, i) => (
                <th key={i} scope="col" className="py-2 pr-3 font-semibold">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, value]) => (
              <tr key={label} className="border-b border-border last:border-0">
                <th scope="row" className="py-2 pr-3 font-medium">
                  {label}
                </th>
                <td className="py-2 pr-3">{value(0)}</td>
                <td className="py-2 pr-3">{value(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
