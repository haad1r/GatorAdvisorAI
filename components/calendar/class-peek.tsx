"use client"

import * as React from "react"
import { ClassDetailsDialog } from "@/components/classes/class-details-dialog"
import type { ClassDetail, MeetingEntry, SavedSchedule, ScheduleExam, ScheduleMeeting } from "@/lib/api/types"
import { useApi } from "@/lib/api/use-api"
import { toSave } from "@/lib/schedules"

/** The schedule's meetings for the same class as the one tapped. */
export const sameClass = (a: ScheduleMeeting, b: ScheduleMeeting) => a.courseCode === b.courseCode && a.section === b.section

/**
 * The enlarged class card for a meeting or exam tapped on the Schedule page. Editing
 * saves its times to the term's primary schedule, which updates the class too.
 * A term with no schedule shows the class as entered from the plan, and saves there.
 */
export function ClassPeek({
  meeting,
  meetings,
  term,
  onClose,
  onSaved,
}: {
  meeting: ScheduleMeeting
  meetings: (ScheduleMeeting | ScheduleExam)[]
  term: { code: string; name: string }
  onClose: () => void
  onSaved: () => void
}) {
  const api = useApi()
  const [schedule, setSchedule] = React.useState<SavedSchedule | null>(null)
  const [published, setPublished] = React.useState(true)
  const [stored, setStored] = React.useState<ClassDetail | null>(null)
  React.useEffect(() => {
    let live = true
    void api.getSchedules(term.code).then((r) => {
      if (!live || !r.ok) return
      setPublished(r.data.terms.some((t) => t.code === term.code))
      if (r.data.term.code === term.code) setSchedule(r.data.schedules.find((s) => s.isPrimary) ?? null)
    })
    void api.getClassDetails(term.code).then((r) => {
      if (live && r.ok) setStored(r.data.details.find((d) => d.courseCode === meeting.courseCode) ?? null)
    })
    return () => {
      live = false
    }
  }, [api, term.code, meeting.courseCode])

  const section = schedule?.sections.find((s) => (meeting.classNumber ? s.classNumber === meeting.classNumber : s.courseCode === meeting.courseCode))
  const shown: MeetingEntry[] = meetings
    .filter((m) => sameClass(m, meeting))
    .map((m) => ({
      kind: m.kind,
      // An exam's day comes from its date.
      day: "date" in m ? null : (m.time?.day ?? null),
      start: m.time?.start ?? null,
      end: m.time?.end ?? null,
      examDate: "date" in m ? m.date : null,
      location: m.location,
      online: m.online,
    }))

  return (
    <ClassDetailsDialog
      // The saved schedule and the class's details arrive after the dialog opens.
      key={section ? "saved" : stored ? "stored" : "shown"}
      courseCode={meeting.courseCode}
      title={meeting.title}
      term={term}
      published={published}
      detail={
        !section && stored
          ? stored
          : {
              classNumber: section?.classNumber ?? meeting.classNumber ?? null,
              delivery: section?.delivery ?? (meeting.online && !meeting.time ? "AD" : null),
              instructors: section?.instructors ?? meeting.instructors,
              meetings: section?.meetings ?? shown,
            }
      }
      onClose={onClose}
      color={{ value: meeting.color ?? null, onSaved }}
      onSaved={
        section
          ? undefined
          : () => {
              onSaved()
              onClose()
            }
      }
      save={
        schedule && section
          ? async (next) => {
              const body = toSave({ ...schedule, sections: schedule.sections.map((s) => (s.classNumber === section.classNumber ? { ...s, meetings: next } : s)) })
              const result = await api.saveSchedule(schedule.id, body)
              if (result.ok) onSaved()
              return result
            }
          : undefined
      }
    />
  )
}
