import { cn } from "cn"
import { AlertTriangleIcon, HelpCircleIcon } from "lucide-react"
import type { MeetingKind, ScheduleMeeting } from "@/lib/api/types"
import { type ClassFlag, KIND_LABEL, dayName, formatTimeRange, isOffGrid, meetingLabel } from "@/lib/schedule"

/* Kind is always shown as text; color only reinforces it. */
const KIND_STYLE: Record<MeetingKind, string> = {
  lecture: "bg-brand-blue/10",
  discussion: "bg-brand-blue/5",
  lab: "bg-event-lab/10",
  exam: "bg-brand-orange/15",
}

/**
 * One meeting. The visible text is short; screen readers get the full
 * sentence from meetingLabel() instead.
 */
export function CalendarEvent({
  meeting,
  compact = false,
  fixedHeight = false,
  flag,
  className,
}: {
  meeting: ScheduleMeeting
  /** Grid cells: course, kind, and time only. */
  compact?: boolean
  /** Set by the grid, where blocks have a fixed height: short blocks switch to one line. */
  fixedHeight?: boolean
  /** A registration-check problem: ringed, with an icon and a word in place of the kind tag. */
  flag?: ClassFlag
  className?: string
}) {
  const { time } = meeting
  const label = flag ? `${meetingLabel(meeting)}. ${flag.messages.join(" ")}` : meetingLabel(meeting)
  const FlagIcon = flag?.severity === "error" ? AlertTriangleIcon : HelpCircleIcon
  return (
    <article
      aria-label={label}
      title={label}
      className={cn(
        "min-w-0 overflow-hidden rounded-md text-xs",
        fixedHeight ? "px-1.5" : "px-2",
        compact ? "py-1" : "py-3",
        /* Size containment needs a set height, so only fixed-height grid blocks get it. */
        fixedHeight ? "[container-type:size]" : "@container",
        KIND_STYLE[meeting.kind],
        flag && "ring-2 ring-inset",
        flag && (flag.severity === "error" ? "ring-destructive" : "ring-brand-orange"),
        className
      )}
    >
      {/* Container queries style children, not the container, hence this wrapper.
          Grid blocks with under 2.95rem of space inside the padding (too little for two lines) put course and time on one line. Classes must be literal for Tailwind. */}
      <div
        aria-hidden="true"
        className={cn(
          /* 12px fills a one-period grid block exactly, so the time sits at its bottom; larger blocks and the lists use the same spacing. */
          "flex min-w-0 flex-col gap-3",
          fixedHeight &&
            "[@container(max-height:2.95rem)]:flex-row [@container(max-height:2.95rem)]:items-baseline [@container(max-height:2.95rem)]:gap-7"
        )}
      >
        <p className="flex shrink-0 items-baseline gap-1.5">
          <span className="shrink-0 font-semibold text-foreground">{meeting.courseCode}</span>
          {/* A problem replaces the kind tag. Narrow or short blocks drop the tag (screen readers still get it); exams always keep theirs. */}
          {flag ? (
            <span className={cn("ml-auto flex min-w-0 items-center gap-1 font-semibold", flag.severity === "error" ? "text-destructive" : "text-brand-orange-text")}>
              <FlagIcon className="size-3.5 shrink-0 self-center" />
              <span className="hidden truncate @min-[7rem]:inline">{flag.label}</span>
            </span>
          ) : (
            <span
              className={cn(
                "ml-auto hidden shrink-0 rounded px-1 text-[0.85em] font-medium @min-[8.5rem]:inline",
                meeting.kind === "exam"
                  ? "bg-brand-orange text-primary-foreground"
                  : "text-muted-foreground [@container(max-height:2.95rem)]:hidden"
              )}
            >
              {KIND_LABEL[meeting.kind]}
            </span>
          )}
        </p>
        {/* Time at the left, room at the right, in every view; the time never truncates, the room does. */}
        <p className="flex min-w-0 items-baseline gap-1 text-muted-foreground">
          <span className="shrink-0">
            {time
              ? `${isOffGrid(meeting) ? `${dayName(time.day)} ` : ""}${formatTimeRange(time.start, time.end, fixedHeight)}`
              : meeting.online
                ? "Online · no set time"
                : "Time TBA"}
          </span>
          {!(meeting.online && !meeting.location) && (
            /* A narrow grid column would cut the room to a letter or two: it stays in the title, the label and the list. */
            <span className={cn("ml-auto min-w-0 truncate text-[0.8em]", fixedHeight && "hidden @min-[8.5rem]:inline")}>
              {meeting.location ?? "Room TBA"}
            </span>
          )}
        </p>
      </div>
    </article>
  )
}

/** A button over a calendar block, so the block itself keeps its own label. */
export function OpenClass({ meeting, onSelect }: { meeting: ScheduleMeeting; onSelect: (m: ScheduleMeeting) => void }) {
  return (
    <button type="button" onClick={() => onSelect(meeting)} className="absolute inset-0 cursor-pointer rounded-md outline-none hover:bg-foreground/5 focus-visible:ring-3 focus-visible:ring-ring">
      <span className="sr-only">Open {meetingLabel(meeting)}</span>
    </button>
  )
}
