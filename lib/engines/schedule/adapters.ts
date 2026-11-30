import type { ScheduleMeeting } from "../../api/types";
import { Meeting, weekdayOf, type Weekday } from "./schemas";

/**
 * The stored and API meeting shapes -> the engine's Meeting. Neither parses
 * as it is: both carry other keys, and a database row is flat.
 */

/** The columns read from public.schedule_meetings. Others are ignored. */
export type ScheduleMeetingRow = {
  kind: Meeting["kind"];
  day: Weekday | null;
  start_time: string | null;
  end_time: string | null;
  exam_date: string | null;
  location: string | null;
  online: boolean;
};

export function meetingFromScheduleMeeting({ kind, time, location, online }: ScheduleMeeting): Meeting {
  return Meeting.parse({ kind, time, location, online });
}

export function meetingFromRow(row: ScheduleMeetingRow): Meeting {
  const { kind, day, start_time: start, end_time: end, exam_date: examDate, location, online } = row;
  const time = day && start && end ? { day, start, end } : null;
  if (examDate === null) return Meeting.parse({ kind, time, location, online });
  // The table doesn't check exam_date against the kind or the day. A date
  // that contradicts the row makes its time unknown; it doesn't fail the
  // whole schedule, and neither value is picked over the other.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(examDate) && !Number.isNaN(Date.parse(examDate));
  const dated = Meeting.safeParse({ kind, time, location, online, examDate });
  if (date && dated.success && (!day || weekdayOf(examDate) === day)) return dated.data;
  return Meeting.parse({ kind, time: null, location, online });
}
